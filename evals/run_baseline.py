"""Isolated lexical component baseline using the unchanged active serving code.

Metrics use raw character spans, never chunk IDs or invented PDF pages.
Recall counts gold labels fully covered by the union of retrieved spans.
Raw coverage merges gold AND candidate intervals before counting characters.
Span discounted gain@10 credits each gold once, at the first prefix covering it:
sum((2**grade-1)/log2(first_rank+1)) / sum(2**grade-1).
Its ideal is an oracle first candidate covering every gold span, NOT nDCG.
Conventional nDCG is unmeasured. Whole-source retrieval is excluded from ranks.
Failures invalidate aggregate quality metrics rather than disappearing in means.
"""

import argparse
import asyncio
from contextlib import ExitStack
import hashlib
import inspect
import json
import math
import os
from pathlib import Path
import platform
import re
import socket
import subprocess
import time
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DATASET = ROOT / "evals/fixtures/academic_seed.json"
MISSING = {
    "ndcg_at_10": "Conventional candidate-projected nDCG not implemented; the separately named "
                  "span_discounted_gain_at_10 uses an oracle full-span rank-one ideal.",
    "claim_correctness": "No generation or human/LLM judging.",
    "claim_faithfulness": "No generated claims.",
    "citation_precision": "No generated citations or semantic citation verification.",
    "citation_completeness": "No generated citations.",
    "anchor_accuracy": "Text-only fixtures; no PDF/page anchors.",
    "llm_abstention_accuracy": "No generation; empty retrieval is not LLM abstention.",
    "dense_recall_at_20": "Embeddings unavailable; no fabricated vectors.",
    "auth_api": "In-memory user scoping only; no authentication/API calls.",
    "sql_retrieval": "In-memory fixtures only; no SQL.",
    "competitor_comparison": "No competitor runs.",
    "end_to_end_accuracy": "Synthetic DEV retrieval component only.",
}


def digest(value):
    if not isinstance(value, bytes):
        value = json.dumps(value, sort_keys=True, ensure_ascii=False).encode()
    return hashlib.sha256(value).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def validate_dataset(data):
    """Reject invalid labels before constructing any serving component."""
    require(data.get("schema_version") == 1, "unsupported dataset schema")
    require(data.get("status") == "agent-reviewed synthetic DEV seed"
            and data.get("human_validated") is False and data.get("held_out") is False,
            "dataset must be explicitly synthetic DEV, not human-validated or held out")
    sources = {}
    for source in data["sources"]:
        for field in ("id", "owner", "version", "text"):
            require(isinstance(source.get(field), str) and source[field].strip(),
                    f"invalid source {field}")
        require(source["id"] not in sources, "duplicate source id")
        require(source["content_type"] in ("document", "highlight"), "invalid content type")
        require(source.get("highlight_color") in
                (None, "yellow", "green", "red", "blue", "orange", "pink", "purple"),
                "invalid highlight color")
        require(source["content_type"] != "highlight" or source["highlight_color"] is not None,
                "highlight requires color")
        # These delimiters belong to the serving serializer, not this controlled corpus.
        require("\n\n---\n\n" not in source["text"]
                and "[…shortened…]" not in source["text"]
                and not re.search(r"^\[Source \d+ \| chunk \d+\]", source["text"], re.M),
                "reserved context delimiter in fixture")
        sources[source["id"]] = source
    case_ids = set()
    for case in data["cases"]:
        for field in ("id", "category", "topic", "difficulty", "user_id", "question"):
            require(isinstance(case.get(field), str) and case[field].strip(),
                    f"invalid case {field}")
        require(case["id"] not in case_ids, "duplicate case id")
        case_ids.add(case["id"])
        authorized = case["authorized_source_ids"]
        require(isinstance(authorized, list) and len(set(authorized)) == len(authorized),
                "invalid authorized set")
        require(all(s in sources and sources[s]["owner"] == case["user_id"] for s in authorized),
                "authorized source ownership mismatch")
        selected = case["document_ids"]
        require(selected is None or (isinstance(selected, list)
                and all(isinstance(s, str) and s for s in selected)
                and len(set(selected)) == len(selected)), "invalid selected IDs")
        require(isinstance(case["conversation"], list) and all(
            m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str)
            and m["content"].strip() for m in case["conversation"]), "invalid conversation")
        require(type(case["answerable"]) is bool, "answerable must be boolean")
        claims, gold = case["expected_claims"], case["gold_spans"]
        require(isinstance(claims, list) and all(isinstance(c, str) and c.strip() for c in claims),
                "invalid expected claims")
        require(isinstance(gold, list), "invalid gold spans")
        require((bool(gold) and bool(claims)) if case["answerable"] else
                (not gold and not claims), "answerability/labels mismatch")
        seen = set()
        for label in gold:
            sid = label["source_id"]
            require(sid in authorized and (selected is None or sid in selected),
                    "gold outside authorized/selected source set")
            start, end = label["char_start"], label["char_end"]
            require(type(start) is int and type(end) is int
                    and 0 <= start < end <= len(sources[sid]["text"]), "invalid gold bounds")
            require(isinstance(label["quote"], str) and label["quote"].strip()
                    and sources[sid]["text"][start:end] == label["quote"], "gold quote mismatch")
            require(type(label["relevance"]) is int and 1 <= label["relevance"] <= 3,
                    "invalid relevance")
            key = (sid, start, end)
            require(key not in seen, "duplicate gold span")
            seen.add(key)
    require(sources and case_ids, "empty dataset")
    return sources


def merge(intervals):
    result = []
    for start, end in sorted(intervals):
        if result and start <= result[-1][1]:
            result[-1] = (result[-1][0], max(end, result[-1][1]))
        else:
            result.append((start, end))
    return result


def covered(label, candidates):
    intervals = merge(
        (max(label["char_start"], c["char_start"]), min(label["char_end"], c["char_end"]))
        for c in candidates if c["source_id"] == label["source_id"]
        and c["char_start"] < label["char_end"] and c["char_end"] > label["char_start"]
    )
    return sum(end - start for start, end in intervals)


def span_metrics(gold, candidates):
    if not gold:
        return dict(raw_span_coverage=None, label_recall=None, span_discounted_gain=None)
    raw_gold = []
    for sid in {g["source_id"] for g in gold}:
        raw_gold.extend(dict(source_id=sid, char_start=start, char_end=end)
                        for start, end in merge((g["char_start"], g["char_end"])
                                               for g in gold if g["source_id"] == sid))
    coverage = sum(covered(g, candidates) for g in raw_gold) / sum(
        g["char_end"] - g["char_start"] for g in raw_gold)
    hits, dcg = 0, 0.0
    for g in gold:
        length = g["char_end"] - g["char_start"]
        hits += covered(g, candidates) == length
        for rank in range(1, min(10, len(candidates)) + 1):
            if covered(g, candidates[:rank]) == length:
                dcg += (2 ** g["relevance"] - 1) / math.log2(rank + 1)
                break
    return dict(raw_span_coverage=coverage, label_recall=hits / len(gold),
                span_discounted_gain=dcg / sum(2 ** g["relevance"] - 1 for g in gold))


def aligned_spans(chunker, source_id, text):
    """Verify current fixed-window+strip offsets against actual chunker output."""
    step = max(1, chunker.chunk_size - chunker.chunk_overlap)
    expected, spans = [], []
    for start in range(0, len(text), step):
        window = text[start:start + chunker.chunk_size]
        content = window.strip()
        if content:
            left = start + len(window) - len(window.lstrip())
            expected.append(content)
            spans.append(dict(source_id=source_id, char_start=left, char_end=left + len(content)))
        if start + chunker.chunk_size >= len(text):
            break
    require(expected == chunker._chunk_text(text), "chunker alignment changed; update adapter")
    return spans


def packed_spans(candidate, content, payload):
    """Map only actual emitted text, excluding headers and shortening markers."""
    if not payload:
        return []
    marker = "\n[…shortened…]\n"
    if marker in payload:
        head, tail = payload.split(marker)
        require(content.startswith(head) and content.endswith(tail)
                and len(head) + len(tail) <= len(content), "unverified shortened payload")
        pieces = [(0, len(head)), (len(content) - len(tail), len(content))]
    else:
        require(content.startswith(payload), "unverified context payload")
        pieces = [(0, len(payload))]
    return [{**candidate, "char_start": candidate["char_start"] + start,
             "char_end": candidate["char_start"] + end}
            for start, end in pieces if end > start]


class UnavailableEmbeddings:
    def is_available(self):
        return False


class FixtureStorage:
    def __init__(self):
        self.chunks = []

    async def get_chunks(self, user_id):
        return [c for c in self.chunks if c.user_id == user_id]


class FixtureAdapter:
    """Single-process fixture-only adapter; never construct real storage/providers."""

    def __init__(self, data):
        self.sources = validate_dataset(data)
        self.stack = ExitStack()
        self.storage = FixtureStorage()
        self.chunks = self.storage.chunks
        self.by_key = {}

    def __enter__(self):
        from app.services import document_service, embedding_service, rag_service_improved, rag_storage

        def forbidden(*args, **kwargs):
            raise RuntimeError("offline evaluation forbids storage/provider/network access")

        try:
            for module, attribute in (
                (socket.socket, "connect"), (socket.socket, "connect_ex"),
                (socket, "create_connection"), (socket, "getaddrinfo"),
                (rag_storage, "get_rag_storage_instance"),
                (rag_storage.LocalJSONStorage, "__init__"),
                (rag_storage.PostgresVectorStorage, "__init__"),
                (embedding_service.EmbeddingService, "__init__"),
                (rag_service_improved.genai, "configure"),
                (rag_service_improved.genai, "GenerativeModel"),
                (rag_service_improved, "generate_openrouter_answer"),
            ):
                self.stack.enter_context(patch.object(module, attribute, forbidden))
            embeddings = UnavailableEmbeddings()
            self.stack.enter_context(patch.object(rag_service_improved, "get_rag_storage_instance",
                                                   return_value=self.storage))
            self.stack.enter_context(patch.object(rag_service_improved, "get_embedding_service",
                                                   return_value=embeddings))
            with patch.dict(os.environ, {"GEMINI_API_KEY": ""}):
                self.service = rag_service_improved.RAGServiceImproved()
                self.chunker = document_service.DocumentService(
                    storage=self.storage, embedding_service=embeddings)
            for source in self.sources.values():
                spans = aligned_spans(self.chunker, source["id"], source["text"])
                for index, candidate in enumerate(spans):
                    chunk = rag_storage.DocumentChunk(
                        content=source["text"][candidate["char_start"]:candidate["char_end"]],
                        embedding=None, document_id=source["id"], filename=source["id"] + ".synthetic.txt",
                        chunk_index=index, total_chunks=len(spans), content_type=source["content_type"],
                        user_id=source["owner"], highlight_color=source["highlight_color"],
                        highlight_count=1 if source["content_type"] == "highlight" else None,
                    )
                    self.chunks.append(chunk)
                    self.by_key[(source["id"], index)] = (chunk, candidate)
            return self
        except BaseException:
            self.stack.close()
            raise

    def __exit__(self, *args):
        self.stack.close()

    async def retrieve(self, case, top_k):
        # The current lexical path receives the original query only; history is not rewritten.
        context, metadata, quality = await self.service._retrieve_context_hybrid(
            case["question"], case["user_id"], top_k=top_k, document_ids=case["document_ids"])
        candidates, chunks = [], []
        for source in metadata:
            key = (source.get("document_id"), source.get("chunk_index"))
            require(key in self.by_key, f"scope leak: unknown source/chunk {key}")
            chunk, candidate = self.by_key[key]
            require(chunk.user_id == case["user_id"]
                    and chunk.document_id in case["authorized_source_ids"]
                    and (case["document_ids"] is None or chunk.document_id in case["document_ids"]),
                    f"scope leak: {key}")
            candidates.append(candidate)
            chunks.append(chunk)
        source_wide = self.service._is_source_wide_request(case["question"])
        context_spans = []
        if source_wide:
            matches = list(re.finditer(r"^\[Source (\d+) \| chunk (\d+)\]\n", context, re.M))
            require(len(matches) == len(chunks), "unverified whole-source context")
            ordered_ids = list(dict.fromkeys(c.document_id for c in chunks))
            for i, (match, chunk, candidate) in enumerate(zip(matches, chunks, candidates)):
                require(int(match[1]) == ordered_ids.index(chunk.document_id) + 1
                        and int(match[2]) == chunk.chunk_index, "unverified whole-source header")
                end = matches[i + 1].start() - len("\n\n---\n\n") if i + 1 < len(matches) else len(context)
                payload = context[match.end():end]
                context_spans.extend(packed_spans(candidate, chunk.content, payload))
        else:
            parts = context.split("\n\n---\n\n") if context else []
            require(len(parts) == len(chunks), "unverified targeted context")
            for part, chunk, candidate in zip(parts, chunks, candidates):
                header = (f"**{(chunk.highlight_color or 'unknown').upper()} HIGHLIGHTS "
                          f"({chunk.highlight_count or 0} sections):**\n"
                          if chunk.content_type == "highlight" else "")
                require(part == header + chunk.content, "unverified targeted payload")
                context_spans.extend(packed_spans(candidate, chunk.content, part[len(header):]))
        return dict(mode="source_wide" if source_wide else "targeted", context=context,
                    sources=metadata, candidate_spans=candidates, context_spans=context_spans,
                    quality=quality, top_k=top_k)


def mean(values):
    values = [v for v in values if v is not None]
    return sum(values) / len(values) if values else None


def summarize(results):
    names = ("recall_at_20", "span_discounted_gain_at_10", "retrieved_raw_span_coverage_at_3",
             "packed_raw_span_coverage_at_3", "packed_label_coverage_at_3",
             "whole_source_topic_coverage", "whole_source_raw_span_coverage")
    failed = any(r.get("error") for r in results)
    metrics = {name: None if failed else mean(r["metrics"].get(name) for r in results)
               for name in names}
    unanswerable = [r for r in results if not r["answerable"]]
    metrics["no_context_on_unanswerable_rate"] = (
        None if failed else mean(float(not r["normal"]["context"]) for r in unanswerable))
    return metrics


def percentiles(values):
    values = sorted(values)
    result = {}
    for label, quantile in (("p50", .50), ("p95", .95), ("p99", .99)):
        if not values:
            result[label] = None
            continue
        position = (len(values) - 1) * quantile
        low = math.floor(position)
        high = math.ceil(position)
        result[label] = values[low] + (values[high] - values[low]) * (position - low)
    return result


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


async def evaluate(data, fixture_bytes=None):
    sources = validate_dataset(data)
    results, elapsed = [], []
    with FixtureAdapter(data) as adapter:
        from app import config
        from app.services import document_service, rag_service_improved

        settings = dict(chunk_size_chars=adapter.chunker.chunk_size,
                        chunk_overlap_chars=adapter.chunker.chunk_overlap,
                        max_context_chars=config.MAX_CONTEXT_CHARS,
                        whole_source_context_cap=min(config.MAX_CONTEXT_CHARS, 24000),
                        normal_top_k=3, recall_top_k=20,
                        min_similarity_threshold=adapter.service.min_similarity_threshold)
        fingerprint = digest({
            "retrieval_code": inspect.getsource(rag_service_improved),
            "chunker_code": inspect.getsource(document_service),
            "settings": settings, "embedding_mode": "unavailable",
        })
        for case in data["cases"]:
            result = dict(id=case["id"], category=case["category"], topic=case["topic"],
                          difficulty=case["difficulty"], answerable=case["answerable"],
                          question=case["question"], conversation=case["conversation"],
                          user_id=case["user_id"], authorized_source_ids=case["authorized_source_ids"],
                          document_ids=case["document_ids"], gold_spans=case["gold_spans"],
                          expected_claims=case["expected_claims"], error=None, metrics={},
                          elapsed_ms={})
            try:
                for label, k in (("normal", 3), ("at_20", 20)):
                    start = time.perf_counter()
                    try:
                        result[label] = await adapter.retrieve(case, k)
                    finally:
                        duration = (time.perf_counter() - start) * 1000
                        elapsed.append(duration)
                        result["elapsed_ms"][label] = duration
                normal, at20 = result["normal"], result["at_20"]
                packed = span_metrics(case["gold_spans"], normal["context_spans"])
                if normal["mode"] == "targeted":
                    ranked = span_metrics(case["gold_spans"], at20["candidate_spans"])
                    retrieved = span_metrics(case["gold_spans"], normal["candidate_spans"])
                    result["metrics"] = dict(
                        recall_at_20=ranked["label_recall"], ndcg_at_10=None,
                        span_discounted_gain_at_10=ranked["span_discounted_gain"],
                        retrieved_raw_span_coverage_at_3=retrieved["raw_span_coverage"],
                        packed_raw_span_coverage_at_3=packed["raw_span_coverage"],
                        packed_label_coverage_at_3=packed["label_recall"])
                else:
                    result["metrics"] = dict(
                        recall_at_20=None, ndcg_at_10=None, span_discounted_gain_at_10=None,
                        whole_source_topic_coverage=packed["label_recall"],
                        whole_source_raw_span_coverage=packed["raw_span_coverage"])
            except Exception as exc:
                result["error"] = f"{type(exc).__name__}: {exc}"
            results.append(result)
    categories = {}
    for category in sorted({r["category"] for r in results}):
        subset = [r for r in results if r["category"] == category]
        categories[category] = dict(total=len(subset), failed=sum(bool(r["error"]) for r in subset),
                                    answerable=sum(r["answerable"] for r in subset),
                                    metrics=summarize(subset))
    return dict(
        schema_version=1, label=data["status"], human_validated=False, held_out=False,
        limitations=[
            "Not AcadiraBench120, not document-disjoint heldout, not end-to-end accuracy.",
            "Agent-reviewed synthetic DEV facts only; no production data or generated answers.",
            "Unchanged lexical fallback only; no dense/fusion/reranking or history rewriting.",
            "Whole-source topic means manually labeled gold-span coverage, not all source topics.",
            "Span discounted gain credits gold once at its first fully covering prefix rank. "
            "Its ideal is oracle rank-one full coverage; NOT standard nDCG, which is null.",
            "Local sequential component timings include failed attempts, not a serving SLA.",
            "Factory/socket patches are process-global: run this offline CLI without concurrent serving.",
        ],
        environment=dict(python=platform.python_version(), platform=platform.platform(),
                         commit_sha=git("rev-parse", "HEAD"),
                         branch=git("branch", "--show-current"),
                         dirty=bool(git("status", "--porcelain")),
                         working_tree=git("status", "--porcelain")),
        fixture_sha256=digest(fixture_bytes if fixture_bytes is not None else data),
        source_hashes={sid: dict(version=s["version"], sha256=digest(s["text"].encode()))
                       for sid, s in sources.items()},
        retrieval_fingerprint=fingerprint, effective_settings=settings, runtime_provider_calls=0,
        case_count=len(results), failed_count=sum(bool(r["error"]) for r in results),
        category_counts=categories, metrics={**summarize(results), **dict.fromkeys(MISSING)},
        missing_metric_reasons=MISSING,
        retrieval_elapsed_ms={**percentiles(elapsed), "attempt_count": len(elapsed),
                              "includes_failed_attempts": True},
        results=results,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        raw = args.dataset.read_bytes()
        report = asyncio.run(evaluate(json.loads(raw), fixture_bytes=raw))
    except Exception as exc:
        report = dict(schema_version=1, failed_count=1, error=f"{type(exc).__name__}: {exc}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({key: report[key] for key in ("failed_count", "metrics") if key in report}))
    return 1 if report["failed_count"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
