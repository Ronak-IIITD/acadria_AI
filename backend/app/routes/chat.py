import json

from fastapi import APIRouter, HTTPException, Depends, Request
from fastapi.responses import StreamingResponse

from app import config
from app.models.schemas import ChatMessage, ChatResponse, CitedContentBlock, ContentBlock
from app.rag.errors import RuntimeUnavailable, StorageUnavailable
from app.rag.generation import GenerationUnavailable
from app.services.rag_service_improved import get_rag_service_improved, PreparedAnswer
from app.services.openrouter_service import (
    OpenRouterError, get_registry, require_configuration, validate_free_model_id,
)
from app.middleware.auth import get_current_user
from app.middleware.rate_limit import enforce_account_limit
from app.services.quota import UserDailyQuota

router = APIRouter(dependencies=[Depends(enforce_account_limit)])
# Use singleton RAG service (improved version) to share document store across modules
rag_service = get_rag_service_improved()

_STREAM_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


def _http_error(error: OpenRouterError) -> HTTPException:
    headers = None
    retry_after = error.detail.get("retry_after")
    if isinstance(retry_after, int) and retry_after > 0:
        headers = {"Retry-After": str(retry_after)}
    return HTTPException(status_code=error.status_code, detail=error.detail, headers=headers)


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def _validate_request(message: ChatMessage, request: Request, current_user: dict):
    """Validate model, transport flags, server credentials and per-user daily quota."""
    try:
        model_id = validate_free_model_id(message.model)
    except OpenRouterError as error:
        raise _http_error(error) from None
    if message.use_web_search:
        raise HTTPException(status_code=422, detail={
            "error": "external_search_unavailable",
            "message": "Chat answers use selected sources only.",
            "suggestion": "Disable web search and try again.",
        })
    try:
        settings = require_configuration()
        verified = await get_registry().validate_chat_model(model_id)
    except OpenRouterError as error:
        raise _http_error(error) from None
    quota = getattr(request.app.state, "ai_user_quota", None)
    if quota is None:
        quota = UserDailyQuota()
        request.app.state.ai_user_quota = quota
    try:
        quota.consume(current_user["uid"], settings.user_daily_message_limit)
    except OpenRouterError as error:
        raise _http_error(error) from None
    return verified.id


def _legacy_error(error: Exception) -> HTTPException:
    if isinstance(error, OpenRouterError):
        return _http_error(error)
    # Provider errors can contain source text, private URLs and credentials.
    reason = str(error).lower()
    if any(word in reason for word in ("api_key", "api key", "authentication")):
        return HTTPException(status_code=503, detail={
            "error": "provider_configuration",
            "message": "The AI service is unavailable.",
            "suggestion": "Please try again later or select another model.",
        })
    if any(word in reason for word in ("503", "429", "unavailable", "overloaded", "busy", "quota", "rate limit")):
        return HTTPException(status_code=503, detail={
            "error": "model_overload",
            "message": "The selected model is temporarily busy.",
            "retry_after": 30,
            "suggestion": "Please try again in a moment or switch models.",
        })
    return HTTPException(status_code=500, detail={
        "error": "internal_error",
        "message": "The study service could not complete this request.",
        "suggestion": "Try again in a moment.",
    })


def _v2_chat_response(result) -> ChatResponse:
    sources, citations = [], []
    for citation in result.answer.citations:
        document_id = citation.span.source.document_id
        entry = {
            "title": result.filenames.get(document_id, "Source"),
            "document_id": document_id,
            "source_version": citation.span.source.source_version,
            "page": citation.page_label or (
                citation.page_index + 1 if citation.page_index is not None else None
            ),
            "page_index": citation.page_index,
            "page_label": citation.page_label,
            "page_size": list(citation.page_size) if citation.page_size else None,
            "evidence_id": citation.evidence_id,
            "quote": citation.quote,
            "bbox": list(citation.bbox) if citation.bbox else None,
        }
        sources.append(entry)
        citations.append({"id": citation.evidence_id, **entry})
    suggestions = []
    for item in result.answer.suggestions:
        if "displayText" in item and "query" in item:
            suggestions.append(item)
        elif isinstance(item.get("text"), str) and item["text"].strip():
            suggestions.append({"displayText": item["text"], "query": item["text"]})
    blocks = [
        CitedContentBlock(type=block.type, value=block.value, citation_ids=list(block.citation_ids),
                          language=block.language, filename=block.filename)
        for block in result.answer.blocks
    ]
    if not blocks:
        message = (
            "Select a document to ask a question." if not result.scope.sources else
            "I couldn't verify an answer in the selected sources. "
            "Try a more specific question or select another source."
        )
        blocks.append(ContentBlock(type="text", value=message))
    return ChatResponse(
        blocks=blocks,
        suggestions=suggestions, sources=sources,
        status=result.answer.status.value,
        citations=citations,
        coverage={"mode": "targeted", "limitations": list(result.answer.limitations)},
        limitations=list(result.answer.limitations),
    )


async def _v2_result(message: ChatMessage, model: str, current_user: dict):
    from app.rag.orchestration import answer_from_sources, build_completion
    from app.rag.runtime import get_runtime
    runtime = get_runtime()
    if runtime is None:
        raise RuntimeUnavailable("RAG v2 runtime is not configured")
    return await answer_from_sources(
        runtime.storage, runtime.embeddings, runtime.tokenizer,
        query=message.text, owner_id=current_user["uid"],
        document_ids=message.document_ids,
        complete=build_completion(model),
        level_up=message.level_up_mode,
        study_mode=message.study_mode,
        answer_length=message.answer_length,
        custom_instructions=message.custom_instructions,
        recent_questions=message.recent_questions if config.RAG_V2_PLANNING_ENABLED else (),
        comparison_enabled=config.RAG_V2_COMPARISON_ENABLED,
    )


def _v2_error(error: Exception) -> HTTPException:
    if isinstance(error, OpenRouterError):
        return _http_error(error)
    if isinstance(error, LookupError):
        return HTTPException(status_code=422, detail={
            "error": "source_unavailable",
            "message": "A selected source is unavailable in this notebook.",
            "suggestion": "Select another uploaded source or refresh the document list.",
        })
    if isinstance(error, (GenerationUnavailable, RuntimeUnavailable, StorageUnavailable)):
        code = getattr(error, "code", "index_unavailable")
        return HTTPException(status_code=503, detail={
            "error": "grounded_service_unavailable",
            "reason": code,
            "message": "The grounded study service is temporarily unavailable.",
            "suggestion": "Please try again in a moment.",
        })
    return HTTPException(status_code=500, detail={
        "error": "internal_error",
        "message": "The study service could not complete this request.",
        "suggestion": "Try again in a moment.",
    })


async def _legacy_prepare(message: ChatMessage, model: str, current_user: dict):
    return await rag_service.prepare_response(
        query=message.text, document_ids=message.document_ids or [],
        user_id=current_user["uid"], level_up_mode=message.level_up_mode, model_name=model,
        study_mode=message.study_mode, answer_length=message.answer_length,
        custom_instructions=message.custom_instructions,
        recent_questions=message.recent_questions if config.RAG_V2_PLANNING_ENABLED else (),
    )


@router.post("/chat", response_model=ChatResponse)
async def chat(message: ChatMessage, request: Request, current_user: dict = Depends(get_current_user)):
    """Answer from the selected sources using a verified free chat model."""
    model = await _validate_request(message, request, current_user)

    if config.RAG_V2_ENABLED and config.RAG_V2_CHAT_ENABLED:
        try:
            result = await _v2_result(message, model, current_user)
            return _v2_chat_response(result)
        except HTTPException:
            raise
        except Exception as error:
            raise _v2_error(error) from None

    try:
        return await rag_service.generate_response(
            query=message.text, document_ids=message.document_ids or [],
            user_id=current_user["uid"], level_up_mode=message.level_up_mode, model_name=model,
            study_mode=message.study_mode, answer_length=message.answer_length,
            custom_instructions=message.custom_instructions,
            recent_questions=message.recent_questions if config.RAG_V2_PLANNING_ENABLED else (),
        )
    except Exception as error:
        raise _legacy_error(error) from None


@router.post("/chat/stream")
async def chat_stream(message: ChatMessage, request: Request, current_user: dict = Depends(get_current_user)):
    """Stream SSE deltas, then the validated final ChatResponse (grounded V2 emits only the final event)."""
    model = await _validate_request(message, request, current_user)

    if config.RAG_V2_ENABLED and config.RAG_V2_CHAT_ENABLED:
        try:
            result = await _v2_result(message, model, current_user)
            payload = _v2_chat_response(result).model_dump()
        except HTTPException:
            raise
        except Exception as error:
            raise _v2_error(error) from None

        async def v2_body():
            yield _sse("done", payload)

        return StreamingResponse(v2_body(), media_type="text/event-stream", headers=_STREAM_HEADERS)

    try:
        prepared = await _legacy_prepare(message, model, current_user)
    except Exception as error:
        raise _legacy_error(error) from None

    if isinstance(prepared, ChatResponse):
        async def single_body():
            yield _sse("done", prepared.model_dump())

        return StreamingResponse(single_body(), media_type="text/event-stream", headers=_STREAM_HEADERS)

    if not isinstance(prepared, PreparedAnswer):
        raise _legacy_error(RuntimeError("invalid prepared answer"))

    stream = rag_service.stream_prepared(prepared)
    try:
        first = await anext(stream)
    except StopAsyncIteration:
        first = None
    except Exception as error:
        raise _legacy_error(error) from None
    if not first:
        await stream.aclose()
        raise _legacy_error(OpenRouterError(
            502, "provider_error", "The AI service could not provide a valid text response.",
            "Please try again or select another model.",
        ))

    async def legacy_body():
        chunks = [first]
        yield _sse("meta", {"sources": prepared.sources, "status": "streaming"})
        yield _sse("delta", {"text": first})
        try:
            async for chunk in stream:
                if not chunk:
                    continue
                chunks.append(chunk)
                yield _sse("delta", {"text": chunk})
        except OpenRouterError as error:
            yield _sse("error", error.detail)
            return
        except Exception:
            yield _sse("error", {
                "error": "provider_error",
                "message": "The AI service could not finish the response.",
                "suggestion": "Please try again or select another model.",
            })
            return
        finally:
            await stream.aclose()
        final = ChatResponse(
            blocks=[ContentBlock(type="text", value="".join(chunks))],
            sources=prepared.sources,
        )
        yield _sse("done", final.model_dump())

    return StreamingResponse(legacy_body(), media_type="text/event-stream", headers=_STREAM_HEADERS)


@router.delete("/chat/history")
async def clear_history(current_user: dict = Depends(get_current_user)):
    """Clear chat history for the current session"""
    try:
        await rag_service.clear_history(user_id=current_user["uid"])
        return {"message": "Chat history cleared successfully"}
    except Exception:
        raise HTTPException(status_code=500, detail="The study service is unavailable.") from None


@router.get("/rag/debug")
async def rag_debug(current_user: dict = Depends(get_current_user)):
    """Debug endpoint to check RAG store status"""
    try:
        info = await rag_service.get_document_info(user_id=current_user["uid"])
        return {
            "document_count": await rag_service.get_document_count(
                user_id=current_user["uid"]
            ),
            "details": info,
            "embedding_service_available": rag_service.embedding_service.is_available(),
        }
    except Exception:
        raise HTTPException(status_code=500, detail="The study service is unavailable.") from None
