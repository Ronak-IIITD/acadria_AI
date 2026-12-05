"""Evidence-backed study material over one authorized source.

Every accepted flashcard, quiz item and takeaway cites at least one server
evidence ID. Summaries carry an explicit section coverage ledger; omitted or
failed sections are never presented as complete coverage.
"""

from pydantic import BaseModel, ConfigDict

from .contracts import EvidencePack, RetrievalPlan
from .generation import GenerationUnavailable, generate_study_items
from .retrieval import build_source_pack
from .synthesis import (
    CoverageLedger, ArtifactRejection, synthesize_coverage,
    validate_flashcards, validate_quiz, validate_takeaways,
)


class StudyArtifacts(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    items: tuple[dict, ...]
    limitations: tuple[str, ...] = ()
    rejected: tuple[ArtifactRejection, ...] = ()


class SourceSummary(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    text: str
    ledger: CoverageLedger


async def study_pack(storage, tokenizer, owner_id: str, document_id: str, *,
                     max_tokens: int = 6000) -> tuple[EvidencePack, object]:
    scope = await storage.resolve_scope(owner_id, None, [document_id])
    info = await storage.get_source(owner_id, document_id)
    if not scope.sources or info is None or info.active_version is None:
        raise LookupError("Source unavailable in this notebook")
    blocks = await storage.fetch_source_blocks(scope, document_id)
    if not blocks:
        raise LookupError("Source has no extractable text")
    plan = RetrievalPlan(original_query="Study material from the selected source",
                         intent="source_wide")
    return build_source_pack(scope, plan, blocks, tokenizer=tokenizer,
                             max_tokens=max_tokens), info


async def _artifacts(storage, tokenizer, owner_id, document_id, kind, count,
                     complete, *, difficulty=None) -> StudyArtifacts:
    pack, _ = await study_pack(storage, tokenizer, owner_id, document_id)
    items = await generate_study_items(pack, kind, count, complete, difficulty=difficulty)
    validator = {"flashcards": validate_flashcards, "quiz": validate_quiz,
                 "takeaways": validate_takeaways}[kind]
    result = validator(items, pack)
    return StudyArtifacts(items=result.accepted, limitations=pack.limitations,
                          rejected=result.rejected)


def flashcards_from_source(storage, tokenizer, owner_id, document_id, count, complete):
    return _artifacts(storage, tokenizer, owner_id, document_id, "flashcards", count, complete)


def quiz_from_source(storage, tokenizer, owner_id, document_id, count, complete,
                     *, difficulty="mixed"):
    return _artifacts(storage, tokenizer, owner_id, document_id, "quiz", count, complete,
                      difficulty=difficulty)


def takeaways_from_source(storage, tokenizer, owner_id, document_id, count, complete):
    return _artifacts(storage, tokenizer, owner_id, document_id, "takeaways", count, complete)


async def summary_from_source(storage, tokenizer, owner_id, document_id, mode, complete,
                              *, max_sections=6) -> SourceSummary:
    scope = await storage.resolve_scope(owner_id, None, [document_id])
    info = await storage.get_source(owner_id, document_id)
    if not scope.sources or info is None or info.active_version is None:
        raise LookupError("Source unavailable in this notebook")
    blocks = await storage.fetch_source_blocks(scope, document_id)
    if not blocks:
        raise LookupError("Source has no extractable text")
    instruction = {
        "brief": "Keep each section summary to one or two sentences.",
        "bullets": "Express each section summary as short dash bullets.",
        "detailed": "Cover definitions, relationships, examples and conclusions.",
    }[mode]

    async def summarize(prompt: str) -> str:
        return await complete(prompt + "\nSTYLE: " + instruction)

    # shortcut: fixed section cap; omitted sections are reported until merge planning lands.
    result = await synthesize_coverage(blocks, summarize, tokenizer=tokenizer,
                                       max_sections=max_sections)
    if not result.sections:
        raise GenerationUnavailable("insufficient_evidence")
    return SourceSummary(text="\n\n".join(section.summary for section in result.sections),
                         ledger=result.ledger)
