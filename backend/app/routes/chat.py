from fastapi import APIRouter, HTTPException, Depends
from app import config
from app.models.schemas import ChatMessage, ChatResponse, ContentBlock
from app.rag.errors import RuntimeUnavailable, StorageUnavailable
from app.rag.generation import GenerationUnavailable
from app.services.rag_service_improved import get_rag_service_improved
from app.services.grok_service import get_grok_service
from app.services.groq_service import get_groq_service
from app.services.openrouter_service import OPENROUTER_MODELS, OpenRouterError
from app.middleware.auth import get_current_user
from typing import List

router = APIRouter()
# Use singleton RAG service (improved version) to share document store across modules
rag_service = get_rag_service_improved()
grok_service = get_grok_service()
groq_service = get_groq_service()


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
    return ChatResponse(
        blocks=[ContentBlock(type=block.type, value=block.value,
                             language=block.language, filename=block.filename)
                for block in result.answer.blocks],
        suggestions=suggestions, sources=sources,
        status=result.answer.status.value,
        citations=citations,
        coverage={"mode": "targeted", "limitations": list(result.answer.limitations)},
        limitations=list(result.answer.limitations),
    )


@router.post("/chat", response_model=ChatResponse)
async def chat(message: ChatMessage, current_user: dict = Depends(get_current_user)):
    """
    Chat endpoint with RAG capabilities and model selection.
    Supports Gemini (default), Grok, Groq, and selected OpenRouter free models.
    Retrieves relevant document chunks using semantic search and generates AI response.
    """
    model = message.model or "gemini-flash"
    level_up_mode = message.level_up_mode

    if model == "perplexity/pplx-decider-v1.3:free":
        raise HTTPException(status_code=422, detail={
            "error": "model_not_for_chat",
            "message": "Perplexity Decider does not generate chat responses.",
            "suggestion": "This model uses the Decisions API. Select Nemotron or Gemma for chat.",
        })

    if model.endswith(":free") and model not in OPENROUTER_MODELS:
        raise HTTPException(status_code=422, detail={
            "error": "unsupported_model",
            "message": "This free model is not supported.",
            "suggestion": "Select an OpenRouter model from the chat picker.",
        })

    if config.RAG_V2_ENABLED and config.RAG_V2_CHAT_ENABLED:
        if message.use_web_search:
            raise HTTPException(status_code=422, detail={
                "error": "external_search_unavailable",
                "message": "The grounded source-only path does not include web search.",
                "suggestion": "Disable web search or use the legacy chat mode.",
            })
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
                complete=build_completion(model, rag_service, grok_service, groq_service),
                level_up=level_up_mode,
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

    if model in OPENROUTER_MODELS:
        try:
            return await rag_service.generate_response(
                query=message.text,
                document_ids=message.document_ids,
                user_id=current_user["uid"],
                level_up_mode=level_up_mode,
                model_name=model,
            )
        except OpenRouterError as error:
            raise HTTPException(status_code=error.status_code, detail=error.detail) from None
        except Exception as error:
            print(f"OpenRouter chat failed: {type(error).__name__}")
            raise HTTPException(status_code=500, detail={
                "error": "internal_error",
                "message": "The study service could not complete this request.",
                "suggestion": "Try again in a moment.",
            }) from None

    try:
        print(f"🤖 Using model: {model}")
        if level_up_mode:
            print(f"🚀 Level Up+ mode ENABLED - Enhanced response quality")

        # Route to appropriate service based on model
        if model == "grok":
            # Use Grok 4 service
            context, sources = await rag_service._retrieve_context(
                message.text,
                user_id=current_user["uid"],
                top_k=5 if level_up_mode else 3,
                document_ids=message.document_ids,
            )
            response = await grok_service.generate_response(
                query=message.text,
                context=context,
                sources=sources,
                user_id=current_user["uid"],
                use_web_search=message.use_web_search,
                level_up_mode=level_up_mode,
            )
        elif (
            model.startswith("llama3")
            or model.startswith("mixtral")
            or model.startswith("gemma")
        ):
            # Use Groq Service (Llama 3, Mixtral, Gemma)
            context, sources = await rag_service._retrieve_context(
                message.text,
                user_id=current_user["uid"],
                top_k=5 if level_up_mode else 3,
                document_ids=message.document_ids,
            )
            response = await groq_service.generate_response(
                query=message.text,
                context=context,
                sources=sources,
                use_web_search=message.use_web_search,
                level_up_mode=level_up_mode,
                model=model,
            )
        elif model == "gemini-pro":
            # Use Gemini 1.5 Pro
            response = await rag_service.generate_response(
                query=message.text,
                document_ids=message.document_ids,
                user_id=current_user["uid"],
                use_web_search=message.use_web_search,
                level_up_mode=level_up_mode,
                model_name="gemini-1.5-pro",
            )
        elif model == "gemini-2.0-flash-exp":
            # Use Gemini 2.0 Flash Experimental
            response = await rag_service.generate_response(
                query=message.text,
                document_ids=message.document_ids,
                user_id=current_user["uid"],
                use_web_search=message.use_web_search,
                level_up_mode=level_up_mode,
                model_name="gemini-2.0-flash-exp",
            )
        elif model in ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-3-pro"]:
            # Use Gemini 2.5/3.0 models
            response = await rag_service.generate_response(
                query=message.text,
                document_ids=message.document_ids,
                user_id=current_user["uid"],
                use_web_search=message.use_web_search,
                level_up_mode=level_up_mode,
                model_name=model,
            )
        else:
            # Use Gemini 1.5 Flash (default)
            response = await rag_service.generate_response(
                query=message.text,
                document_ids=message.document_ids,
                user_id=current_user["uid"],
                use_web_search=message.use_web_search,
                level_up_mode=level_up_mode,
                model_name="gemini-1.5-flash",
            )

        return response
    except Exception as e:
        error_str = str(e).lower()
        print(f"❌ Chat error: {str(e)}")

        # Determine appropriate status code and message based on error type
        if any(
            keyword in error_str
            for keyword in ["503", "unavailable", "overloaded", "busy", "quota", "rate"]
        ):
            # Model overload or rate limit errors
            status_code = 503
            detail = {
                "error": "model_overload",
                "message": str(e),
                "retry_after": 30,  # Suggest retry after 30 seconds
                "suggestion": "The AI model is temporarily busy. Please try again in a moment or switch to a different model.",
            }
        elif any(word in error_str for word in ("api_key", "api key", "authentication")):
            status_code = 503
            detail = {
                "error": "provider_configuration",
                "message": "The AI service is not configured correctly.",
                "suggestion": "The AI service is unavailable. Please try again later.",
            }
        else:
            status_code = 500
            detail = {
                "error": "internal_error",
                "message": str(e),
                "suggestion": "An unexpected error occurred. Please try again.",
            }

        raise HTTPException(status_code=status_code, detail=detail)


@router.delete("/chat/history")
async def clear_history(current_user: dict = Depends(get_current_user)):
    """Clear chat history for the current session"""
    try:
        print(f"🗑️ User {current_user['uid']} cleared chat history")
        await rag_service.clear_history(user_id=current_user["uid"])
        grok_service.clear_history(user_id=current_user["uid"])
        # groq_service doesn't have history yet, but good to keep consistent
        return {"message": "Chat history cleared successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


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
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
