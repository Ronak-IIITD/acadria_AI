"""One grounded answer path across supported providers.

Retrieval scope is resolved server-side; generation receives only an
EvidencePack. Provider adapters are thin completion functions so no provider
can bypass citation validation or abstention.
"""

import asyncio
import re

from pydantic import BaseModel, ConfigDict, Field

from .contracts import AnswerStatus, EvidencePack, RetrievalPlan, Scope
from .generation import GenerationUnavailable, GroundedAnswer, ground_answer
from .retrieval import build_evidence_pack, hybrid_search


class GroundedResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    answer: GroundedAnswer
    scope: Scope
    filenames: dict[str, str] = Field(default_factory=dict)

    def citations(self):
        return self.answer.citations

    def pack_limitations(self):
        return self.answer.limitations


def _plan(query: str) -> RetrievalPlan:
    lower = query.lower()
    if re.search(r"\b(compare|contrast|difference|versus|vs\.?)\b", lower):
        intent = "compare"
    elif re.search(r"\b(derive|proof|prove|steps?|show that)\b", lower):
        intent = "derive"
    elif re.search(r"\b(summar|overview|whole source|entire (book|document)|study guide)\b", lower):
        intent = "source_wide"
    elif re.search(r"\b(page|figure|table|diagram|slide)\b", lower):
        intent = "visual"
    elif re.search(r"\b(why|how|explain)\b", lower):
        intent = "explain"
    else:
        intent = "lookup"
    return RetrievalPlan(original_query=query, intent=intent)


_NO_SOURCES = GroundedAnswer(status=AnswerStatus.INSUFFICIENT_EVIDENCE,
                             limitations=("no_selected_sources",))


async def answer_from_sources(storage, embeddings, tokenizer, *, query, owner_id,
                              document_ids, complete, level_up=False,
                              external_knowledge=False) -> GroundedResult:
    scope = await storage.resolve_scope(owner_id, None, document_ids)
    if not scope.sources:
        return GroundedResult(answer=_NO_SOURCES, scope=scope)

    filenames, first = {}, None
    for source in scope.sources:
        info = await storage.get_source(owner_id, source.document_id)
        if info is not None and info.active_version == source.source_version:
            filenames[source.document_id] = info.metadata.filename
            first = first or info
    if first is None:
        return GroundedResult(
            answer=GroundedAnswer(status=AnswerStatus.INSUFFICIENT_EVIDENCE,
                                  limitations=("selected_sources_unavailable",)),
            scope=scope,
        )
    query_embedding = await embeddings.embed_query(query, first.metadata)
    plan = _plan(query)
    hybrid = await hybrid_search(storage, scope, query, query_embedding)
    pack = await build_evidence_pack(
        storage, scope, plan, hybrid.candidates, tokenizer=tokenizer,
    )
    if hybrid.degraded_reasons:
        pack = pack.model_copy(update={
            "limitations": tuple(dict.fromkeys(pack.limitations + hybrid.degraded_reasons)),
        })
    answer = await ground_answer(
        pack, query, complete, level_up=level_up, external_knowledge=external_knowledge,
    )
    return GroundedResult(answer=answer, scope=scope, filenames=filenames)


def build_completion(model, gemini_service, grok_service, groq_service):
    from app.services.openrouter_service import OPENROUTER_MODELS, generate_openrouter_answer

    if model in OPENROUTER_MODELS:
        return lambda prompt: generate_openrouter_answer(model, prompt)

    if model == "grok":
        async def grok_complete(prompt):
            if grok_service.client is None:
                raise GenerationUnavailable("provider_unavailable")
            response = await asyncio.to_thread(
                grok_service.client.chat.completions.create,
                model="grok-beta", response_format={"type": "json_object"},
                messages=[{"role": "user", "content": prompt}],
                temperature=.7, max_tokens=3000,
            )
            return response.choices[0].message.content or ""
        return grok_complete

    if model.startswith(("llama3", "mixtral", "gemma")):
        async def groq_complete(prompt):
            if groq_service.client is None:
                raise GenerationUnavailable("provider_unavailable")
            response = await groq_service.client.chat.completions.create(
                model=model, response_format={"type": "json_object"},
                messages=[{"role": "user", "content": prompt}],
                temperature=.7, max_tokens=3000,
            )
            return response.choices[0].message.content or ""
        return groq_complete

    async def gemini_complete(prompt):
        target, _ = gemini_service._get_model(model)
        response = await asyncio.to_thread(target.generate_content, prompt)
        return response.text

    return gemini_complete
