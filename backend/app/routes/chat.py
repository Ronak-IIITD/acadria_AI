from fastapi import APIRouter, HTTPException, Depends
from app import config
from app.models.schemas import ChatMessage, ChatResponse, CitedContentBlock, ContentBlock
from app.rag.errors import RuntimeUnavailable, StorageUnavailable
from app.rag.generation import GenerationUnavailable
from app.services.rag_service_improved import get_rag_service_improved
from app.services.openrouter_service import OpenRouterError
from app.middleware.auth import get_current_user
from app.services.chat_models import configured_models, SUPPORTED_IDS
from app.middleware.rate_limit import enforce_account_limit

router = APIRouter(dependencies=[Depends(enforce_account_limit)])
# Use singleton RAG service (improved version) to share document store across modules
rag_service = get_rag_service_improved()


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


@router.post("/chat", response_model=ChatResponse)
async def chat(message: ChatMessage, current_user: dict = Depends(get_current_user)):
    """Answer from the selected sources using an allowlisted OpenRouter model."""
    model = message.model
    level_up_mode = message.level_up_mode
    study_mode = message.study_mode
    answer_length = message.answer_length
    custom_instructions = message.custom_instructions

    if model == "perplexity/pplx-decider-v1.3:free":
        raise HTTPException(status_code=422, detail={
            "error": "model_not_for_chat",
            "message": "Perplexity Decider does not generate chat responses.",
            "suggestion": "This model uses the Decisions API. Select Nemotron or Gemma for chat.",
        })

    if model not in SUPPORTED_IDS:
        raise HTTPException(status_code=422, detail={
            "error": "unsupported_model",
            "message": "This chat model is not supported.",
            "suggestion": "Select a model from the chat picker.",
        })
    if message.use_web_search:
        raise HTTPException(status_code=422, detail={
            "error": "external_search_unavailable",
            "message": "Chat answers use selected sources only.",
            "suggestion": "Disable web search and try again.",
        })
    if model not in configured_models():
        raise HTTPException(status_code=503, detail={
            "error": "provider_configuration",
            "message": "This chat model is unavailable.",
            "suggestion": "Refresh the model list and select another model.",
        })

    if config.RAG_V2_ENABLED and config.RAG_V2_CHAT_ENABLED:
        try:
            from app.rag.orchestration import answer_from_sources, build_completion
            from app.rag.runtime import get_runtime
            runtime = get_runtime()
            if runtime is None:
                raise RuntimeUnavailable("RAG v2 runtime is not configured")
            result = await answer_from_sources(
                runtime.storage, runtime.embeddings, runtime.tokenizer,
                query=message.text, owner_id=current_user["uid"],
                document_ids=message.document_ids,
                complete=build_completion(model),
                level_up=level_up_mode,
                study_mode=study_mode,
                answer_length=answer_length,
                custom_instructions=custom_instructions,
                recent_questions=message.recent_questions if config.RAG_V2_PLANNING_ENABLED else (),
                comparison_enabled=config.RAG_V2_COMPARISON_ENABLED,
            )
            return _v2_chat_response(result)
        except HTTPException:
            raise
        except LookupError:
            raise HTTPException(status_code=422, detail={
                "error": "source_unavailable",
                "message": "A selected source is unavailable in this notebook.",
                "suggestion": "Select another uploaded source or refresh the document list.",
            }) from None
        except (GenerationUnavailable, RuntimeUnavailable, StorageUnavailable) as error:
            code = getattr(error, "code", "index_unavailable")
            raise HTTPException(status_code=503, detail={
                "error": "grounded_service_unavailable",
                "reason": code,
                "message": "The grounded study service is temporarily unavailable.",
                "suggestion": "Please try again in a moment.",
            }) from None

    try:
        return await rag_service.generate_response(
            query=message.text, document_ids=message.document_ids or [],
            user_id=current_user["uid"], level_up_mode=level_up_mode, model_name=model,
            study_mode=study_mode, answer_length=answer_length,
            custom_instructions=custom_instructions,
        )
    except OpenRouterError as error:
        raise HTTPException(status_code=error.status_code, detail=error.detail) from None
    except Exception as error:
        # Provider errors can contain source text, private URLs and credentials.
        reason = str(error).lower()
        if any(word in reason for word in ("api_key", "api key", "authentication")):
            raise HTTPException(status_code=503, detail={
                "error": "provider_configuration",
                "message": "The AI service is unavailable.",
                "suggestion": "Please try again later or select another model.",
            }) from None
        if any(word in reason for word in ("503", "429", "unavailable", "overloaded", "busy", "quota", "rate limit")):
            raise HTTPException(status_code=503, detail={
                "error": "model_overload",
                "message": "The selected model is temporarily busy.",
                "retry_after": 30,
                "suggestion": "Please try again in a moment or switch models.",
            }) from None
        raise HTTPException(status_code=500, detail={
            "error": "internal_error",
            "message": "The study service could not complete this request.",
            "suggestion": "Try again in a moment.",
        }) from None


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
