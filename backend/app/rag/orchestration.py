"""One grounded answer path across supported providers.

Retrieval scope is resolved server-side; generation receives only an
EvidencePack. Provider adapters are thin completion functions so no provider
can bypass citation validation or abstention.
"""

import asyncio
import os

from pydantic import BaseModel, ConfigDict, Field

from .contracts import AnswerStatus, Scope
from .generation import GenerationUnavailable, GroundedAnswer, ground_answer
from .planning import comparison_subqueries, plan_query
from .retrieval import build_evidence_pack, hybrid_search

FOLLOW_UP_RETRIEVAL_TIMEOUT_SECONDS = 3.0


class GroundedResult(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    answer: GroundedAnswer
    scope: Scope
    filenames: dict[str, str] = Field(default_factory=dict)

    def citations(self):
        return self.answer.citations

    def pack_limitations(self):
        return self.answer.limitations


_NO_SOURCES = GroundedAnswer(status=AnswerStatus.INSUFFICIENT_EVIDENCE,
                             limitations=("no_selected_sources",))


def _candidate_key(item):
    return (item.source.document_id, item.source.source_version, item.chunk_id)


def _interleave_compare(rows, side_keys):
    """Give each comparison side an early slot while retaining fused order."""
    queues = [[row for row in rows if _candidate_key(row[0]) in keys] for keys in side_keys]
    ordered, seen = [], set()
    while any(queues):
        for queue in queues:
            while queue:
                row = queue.pop(0)
                key = _candidate_key(row[0])
                if key not in seen:
                    seen.add(key)
                    ordered.append(row)
                    break
    ordered.extend(row for row in rows if _candidate_key(row[0]) not in seen)
    return ordered


async def answer_from_sources(storage, embeddings, tokenizer, *, query, owner_id,
                              document_ids, complete, level_up=False,
                              external_knowledge=False, recent_questions=(),
                              comparison_enabled=False) -> GroundedResult:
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
    hybrid = await hybrid_search(storage, scope, query, query_embedding)
    plan, planning_limits = await plan_query(query, recent_questions, complete)
    if comparison_enabled and plan.intent == "compare":
        sides = comparison_subqueries(query)
        if sides:
            plan = plan.model_copy(update={"subqueries": sides})
    candidates, limitations = hybrid.candidates, hybrid.degraded_reasons + planning_limits
    if plan.subqueries:
        comparison = plan.intent == "compare"
        try:
            async with asyncio.timeout(FOLLOW_UP_RETRIEVAL_TIMEOUT_SECONDS):
                supplemental = []
                for subquery in plan.subqueries:
                    subquery_embedding = await embeddings.embed_query(subquery, first.metadata)
                    supplemental.append(
                        await hybrid_search(storage, scope, subquery, subquery_embedding)
                    )
        except asyncio.CancelledError:
            raise
        except TimeoutError:
            limitations += (
                "comparison_retrieval_timeout" if comparison else "follow_up_retrieval_timeout",
            )
        except Exception:
            limitations += (
                "comparison_retrieval_unavailable" if comparison
                else "follow_up_retrieval_unavailable",
            )
        else:
            for result in supplemental:
                limitations += result.degraded_reasons
            if comparison and any(not result.candidates for result in supplemental):
                limitations += ("comparison_side_uncovered",)
            fused, side_keys = {}, []
            for result in (hybrid, *supplemental):
                for rank, item in enumerate(result.candidates, 1):
                    key = _candidate_key(item)
                    existing, score = fused.get(key, (item, 0.0))
                    fused[key] = (existing, score + 1 / (60 + rank))
                if result is not hybrid:
                    side_keys.append({_candidate_key(item) for item in result.candidates})
            rows = sorted(fused.values(), key=lambda row: -row[1])
            if comparison and len(side_keys) == 2:
                rows = _interleave_compare(rows, side_keys)
            candidates = tuple(
                item.model_copy(update={"fused_score": score}) for item, score in rows
            )
    pack = await build_evidence_pack(
        storage, scope, plan, candidates, tokenizer=tokenizer,
    )
    if limitations:
        pack = pack.model_copy(update={
            "limitations": tuple(dict.fromkeys(pack.limitations + limitations)),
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
                model=os.environ["GROK_MODEL"].strip(), response_format={"type": "json_object"},
                messages=[{"role": "user", "content": prompt}],
                temperature=.7, max_tokens=3000,
            )
            return response.choices[0].message.content or ""
        return grok_complete

    if model == "groq":
        async def groq_complete(prompt):
            if groq_service.client is None:
                raise GenerationUnavailable("provider_unavailable")
            response = await groq_service.client.chat.completions.create(
                model=os.environ["GROQ_MODEL"].strip(), response_format={"type": "json_object"},
                messages=[{"role": "user", "content": prompt}],
                temperature=.7, max_tokens=3000,
            )
            return response.choices[0].message.content or ""
        return groq_complete

    if model not in ("gemini-flash", "gemini-pro"):
        raise GenerationUnavailable("provider_unavailable")

    async def gemini_complete(prompt):
        target, _ = gemini_service._get_model(model)
        response = await asyncio.to_thread(target.generate_content, prompt)
        return response.text

    return gemini_complete
