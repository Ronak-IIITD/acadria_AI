"""Focused synthetic-only Stage A harness checks; no API or provider tests."""

import asyncio
import copy
import hashlib
import json
import math
from pathlib import Path
import socket
import subprocess
import sys

import pytest

import evals.run_baseline as baseline
from evals.run_baseline import (
    DEFAULT_DATASET, FixtureAdapter, aligned_spans, evaluate, packed_spans,
    span_metrics, summarize, validate_dataset,
)


def seed():
    return json.loads(DEFAULT_DATASET.read_text())


def span(start=2, end=8, source_id="s", relevance=3):
    return dict(source_id=source_id, char_start=start, char_end=end, relevance=relevance)


def test_span_metrics_hit_miss_rank_overlap_and_empty():
    gold = [span()]
    assert span_metrics(gold, [span(0, 10)]) == {
        "raw_span_coverage": 1.0, "label_recall": 1.0, "span_discounted_gain": 1.0,
    }
    assert span_metrics(gold, []) == {
        "raw_span_coverage": 0.0, "label_recall": 0.0, "span_discounted_gain": 0.0,
    }
    ranked = [span(20, 30), span(0, 10), span(0, 10)]
    assert span_metrics(gold, ranked)["span_discounted_gain"] == pytest.approx(1 / math.log2(3))
    assert span_metrics(gold, [span(0, 5), span(4, 6)])["raw_span_coverage"] == pytest.approx(4 / 6)
    assert span_metrics(gold, [span(0, 5), span(4, 10)])["label_recall"] == 1
    assert span_metrics([], []) == {
        "raw_span_coverage": None, "label_recall": None, "span_discounted_gain": None,
    }
    graded = [span(0, 2, relevance=1), span(10, 12, relevance=3)]
    assert span_metrics(graded, [span(0, 2), span(10, 12)])["span_discounted_gain"] == pytest.approx(
        (1 + 7 / math.log2(3)) / 8
    )
    assert span_metrics(gold, [span(0, 10)] * 20)["span_discounted_gain"] == 1
    assert span_metrics(gold, [span(20, 30)] * 10 + [span(0, 10)])["span_discounted_gain"] == 0
    assert span_metrics([span(0, 6), span(4, 10)], [span(0, 5)])["raw_span_coverage"] == .5
    assert span_metrics(gold, [span(0, 10, source_id="wrong")])["label_recall"] == 0


def test_candidate_ndcg_perfect_reversed_and_complete_universe():
    gold = [span(0, 2, relevance=3), span(10, 12, relevance=1)]
    high, low = span(0, 3), span(9, 13)
    ideal = 7 + 1 / math.log2(3)
    perfect, judgments = baseline.candidate_ndcg(gold, [high, low], [low, high])
    assert perfect == 1
    assert judgments == dict(
        universe_candidate_count=2, relevant_candidate_count=2,
        ranked_relevance_at_10=[3, 1], ideal_relevance_at_10=[3, 1],
    )
    reversed_score, _ = baseline.candidate_ndcg(gold, [low, high], [low, high])
    assert reversed_score == pytest.approx((1 + 7 / math.log2(3)) / ideal)
    missed, judgments = baseline.candidate_ndcg(gold, [low], [low, high])
    assert missed == pytest.approx(1 / ideal)
    assert judgments["ideal_relevance_at_10"] == [3, 1]
    assert baseline.candidate_ndcg(gold, [], [low, high])[0] == 0
    # A candidate containing multiple labels receives their maximum, not their sum.
    both = span(0, 13)
    assert baseline.candidate_ndcg(gold, [both], [both])[1]["ranked_relevance_at_10"] == [3]


def test_candidate_ndcg_top10_cutoff_and_no_gold_or_projected_relevance():
    gold = [span()]
    hit = span(0, 10)
    misses = [span(20 + 2 * i, 21 + 2 * i) for i in range(10)]
    score, judgments = baseline.candidate_ndcg(gold, misses + [hit], misses + [hit])
    assert score == 0
    assert judgments["ranked_relevance_at_10"] == [0] * 10
    assert judgments["ideal_relevance_at_10"] == [3] + [0] * 9
    assert baseline.candidate_ndcg([], [hit], [hit])[0] is None
    score, judgments = baseline.candidate_ndcg(gold, misses, misses)
    assert score == 0 and judgments["relevant_candidate_count"] == 0
    assert baseline.candidate_ndcg(gold, [], [])[0] == 0


def test_candidate_ndcg_single_candidate_containment_and_overlap_distinction():
    gold = [span()]
    pieces = [span(0, 5), span(4, 10)]
    score, judgments = baseline.candidate_ndcg(gold, pieces, pieces)
    assert score == 0 and judgments["relevant_candidate_count"] == 0
    assert span_metrics(gold, pieces)["label_recall"] == 1
    overlap = [span(0, 10), span(1, 9)]
    score, judgments = baseline.candidate_ndcg(gold, overlap[:1], overlap)
    assert score == pytest.approx(1 / (1 + 1 / math.log2(3)))
    assert judgments["relevant_candidate_count"] == 2
    assert span_metrics(gold, overlap[:1])["label_recall"] == 1
    foreign = span(0, 10, source_id="other")
    score, judgments = baseline.candidate_ndcg(gold, [foreign], [foreign, overlap[0]])
    assert score == 0 and judgments["ranked_relevance_at_10"] == [0]


@pytest.mark.parametrize("ranked,universe,message", [
    ([span(), span()], [span()], "duplicate ranked"),
    ([span()], [span(), span()], "duplicate universe"),
    ([span()], [], "outside.*universe"),
    ([span(20, 30)] * 11, [span(20, 30)], "duplicate ranked"),
    ([span(-1, 8)], [span(-1, 8)], "invalid candidate identity"),
    ([span(8, 8)], [span(8, 8)], "invalid candidate identity"),
])
def test_candidate_ndcg_rejects_invalid_identities(ranked, universe, message):
    with pytest.raises(ValueError, match=message):
        baseline.candidate_ndcg([span()], ranked, universe)


def test_judgment_universe_is_complete_selected_scope_not_query_candidates():
    data = seed()
    with FixtureAdapter(data) as adapter:
        omitted = next(c for c in data["cases"] if c["id"] == "omitted-selection")
        universe = adapter.judgment_universe(omitted)
        assert len(universe) == sum(c.user_id == omitted["user_id"] for c in adapter.chunks)
        assert "foreign" not in {c["source_id"] for c in universe}
        assert {"yellow", "blue", "long", "bfs"} <= {c["source_id"] for c in universe}
        ranked = asyncio.run(adapter.retrieve(omitted, 20))["candidate_spans"]
        assert len(universe) > len(ranked)
        assert adapter.judgment_universe({**omitted, "document_ids": []}) == []
        selected = adapter.judgment_universe({**omitted, "document_ids": ["bfs"]})
        assert {c["source_id"] for c in selected} == {"bfs"}
        authorized = adapter.judgment_universe({**omitted, "authorized_source_ids": ["bfs"]})
        assert authorized == selected
        yellow = next(c for c in data["cases"] if c["id"] == "yellow-highlight")
        assert {c["source_id"] for c in adapter.judgment_universe(yellow)} == {"yellow", "blue"}


def test_seed_is_valid_and_explicit_dev_only():
    data = seed()
    sources = validate_dataset(data)
    assert 12 <= len(data["cases"]) <= 18
    assert data["status"] == "agent-reviewed synthetic DEV seed"
    assert data["human_validated"] is False and data["held_out"] is False
    assert len(sources["long"]["text"]) > 24000


@pytest.mark.parametrize("mutation", [
    lambda d: d["sources"].append(copy.deepcopy(d["sources"][0])),
    lambda d: d["cases"].append(copy.deepcopy(d["cases"][0])),
    lambda d: d["cases"][0]["gold_spans"][0].update(char_start=-1),
    lambda d: d["cases"][0]["gold_spans"][0].update(char_end=0),
    lambda d: d["cases"][0]["gold_spans"][0].update(char_end=10**9),
    lambda d: d["cases"][0]["gold_spans"][0].update(quote=""),
    lambda d: d["cases"][0]["gold_spans"][0].update(quote="fabricated citation"),
    lambda d: d["cases"][0]["gold_spans"][0].update(relevance=4),
    lambda d: d["cases"][0].update(expected_claims=[]),
    lambda d: d["cases"][0].update(answerable=False),
    lambda d: d["cases"][0].update(authorized_source_ids=[]),
    lambda d: d["sources"][0].update(owner="other-user"),
    lambda d: d["cases"][0].update(document_ids=[]),
])
def test_reject_mislabeled_corpus_before_adapter(mutation):
    data = seed()
    mutation(data)
    with pytest.raises(ValueError):
        validate_dataset(data)


def test_real_chunker_alignment_and_shortened_payload():
    with FixtureAdapter(seed()) as adapter:
        text = " \n" + "abcdefghij " * 500 + " \n"
        spans = aligned_spans(adapter.chunker, "s", text)
        chunks = adapter.chunker._chunk_text(text)
        assert [text[s["char_start"]:s["char_end"]] for s in spans] == chunks
        assert spans[1]["char_start"] < spans[0]["char_end"]
        with pytest.raises(ValueError, match="align"):
            aligned_spans(type("Bad", (), {
                "chunk_size": 2000, "chunk_overlap": 400,
                "_chunk_text": lambda self, text: ["not original"],
            })(), "s", text)
    candidate = span(10, 30)
    assert packed_spans(candidate, "abcdefghijklmnopqrst", "abc\n[…shortened…]\nrst") == [
        span(10, 13), span(27, 30),
    ]
    assert packed_spans(candidate, "abcdefghijklmnopqrst", "") == []
    with pytest.raises(ValueError):
        packed_spans(candidate, "abcdefghijklmnopqrst", "fabricated")


def test_isolation_no_storage_provider_or_network(monkeypatch):
    before = set(sys.modules)
    from app.services import document_service, embedding_service, rag_service_improved, rag_storage

    def forbidden(*args, **kwargs):
        pytest.fail("production storage/provider/network was touched")

    monkeypatch.setenv("GEMINI_API_KEY", "must-not-configure")
    monkeypatch.setattr(rag_storage.LocalJSONStorage, "__init__", forbidden)
    monkeypatch.setattr(rag_storage.PostgresVectorStorage, "__init__", forbidden)
    monkeypatch.setattr(embedding_service.EmbeddingService, "__init__", forbidden)
    monkeypatch.setattr(rag_storage, "get_rag_storage_instance", forbidden)
    monkeypatch.setattr(document_service, "get_rag_storage_instance", forbidden)
    monkeypatch.setattr(rag_service_improved.genai, "configure", forbidden)
    monkeypatch.setattr(rag_service_improved.genai, "GenerativeModel", forbidden)
    monkeypatch.setattr(socket.socket, "connect", forbidden)
    with FixtureAdapter(seed()) as adapter:
        assert adapter.service.model is None
        result = asyncio.run(adapter.retrieve(seed()["cases"][0], 3))
        assert result["context"]
    added = set(sys.modules) - before
    assert "app.main" not in added
    assert not any(name == "app.routes" or name.startswith("app.routes.") for name in added)


def test_import_isolation_in_clean_subprocess():
    result = subprocess.run(
        [sys.executable, "-c", """
import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path.cwd() / "backend"))
assert "app.main" not in sys.modules
assert not any(n == "app.routes" or n.startswith("app.routes.") for n in sys.modules)
from evals.run_baseline import DEFAULT_DATASET, FixtureAdapter

data = json.loads(DEFAULT_DATASET.read_text())
with FixtureAdapter(data) as adapter:
    assert asyncio.run(adapter.retrieve(data["cases"][0], 3))["context"]
assert "app.main" not in sys.modules
assert not any(n == "app.routes" or n.startswith("app.routes.") for n in sys.modules)
"""],
        cwd=DEFAULT_DATASET.parents[2], capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stdout + result.stderr


def test_scope_empty_omitted_other_owner_highlights_and_followup():
    data = seed()
    with FixtureAdapter(data) as adapter:
        results = {
            c["id"]: asyncio.run(adapter.retrieve(c, 3))
            for c in data["cases"]
        }
    assert not results["empty-selection"]["context"]
    assert not results["other-owner"]["context"]
    assert not results["unknown-selection"]["context"]
    assert results["omitted-selection"]["context"]
    assert results["yellow-highlight"]["context_spans"][0]["source_id"] == "yellow"
    assert results["blue-highlight"]["context_spans"][0]["source_id"] == "blue"
    assert not results["follow-up"]["context"]  # Baseline does not rewrite history.


def test_scope_leak_is_failure_even_if_storage_is_broken():
    data = seed()
    with FixtureAdapter(data) as adapter:
        foreign = next(c for c in adapter.chunks if c.user_id == "student-b")

        async def leaking(user_id):
            return [foreign]

        adapter.storage.get_chunks = leaking
        case = next(c for c in data["cases"] if c["id"] == "omitted-selection")
        case = {**case, "question": foreign.content}
        with pytest.raises(ValueError, match="scope leak"):
            asyncio.run(adapter.retrieve(case, 3))


def test_long_context_coverage_uses_payload_not_metadata():
    data = seed()
    case = next(c for c in data["cases"] if c["id"] == "long-source")
    with FixtureAdapter(data) as adapter:
        result = asyncio.run(adapter.retrieve(case, 3))
    assert result["mode"] == "source_wide"
    assert len(result["context"]) <= 24000
    assert span_metrics(case["gold_spans"], result["context_spans"])["label_recall"] < 1
    assert case["gold_spans"][1]["quote"] not in result["context"]


def test_actual_shortened_source_context_excludes_unemitted_gold(monkeypatch):
    from app.services import rag_service_improved

    monkeypatch.setattr(rag_service_improved, "MAX_CONTEXT_CHARS", 800)
    data = seed()
    case = next(c for c in data["cases"] if c["id"] == "long-source")
    with FixtureAdapter(data) as adapter:
        result = asyncio.run(adapter.retrieve(case, 3))
    assert "[…shortened…]" in result["context"]
    assert len(result["context"]) <= 800
    selected = result["candidate_spans"][0]
    # Inside a selected chunk, but omitted from its shortened head/tail payload.
    gold = [{**selected, "char_start": 900, "char_end": 950, "relevance": 3}]
    assert span_metrics(gold, result["candidate_spans"])["label_recall"] == 1
    assert span_metrics(gold, result["context_spans"])["label_recall"] == 0


def test_cli_invalid_fixture_is_nonzero_and_retains_error(tmp_path):
    fixture = tmp_path / "invalid.json"
    fixture.write_text('{"schema_version": 99}')
    output = tmp_path / "report.json"
    result = subprocess.run(
        [sys.executable, "-m", "evals.run_baseline", "--dataset", str(fixture),
         "--output", str(output)], capture_output=True, text=True,
    )
    assert result.returncode == 1
    report = json.loads(output.read_text())
    assert report["failed_count"] == 1
    assert report["schema_version"] == 2
    assert report["error"] == "ValueError: unsupported dataset schema"


def test_full_report_and_failures_are_not_averaged_away(monkeypatch):
    data = seed()
    report = asyncio.run(evaluate(data))
    assert report["failed_count"] == 0
    assert report["runtime_provider_calls"] == 0
    assert report["metrics"]["claim_correctness"] is None
    assert report["metrics"]["dense_recall_at_20"] is None
    assert report["schema_version"] == 2
    assert report["metrics"]["ndcg_at_10"] is not None
    assert "ndcg_at_10" not in report["missing_metric_reasons"]
    assert report["metrics"]["span_discounted_gain_at_10"] is not None
    assert report["metrics"]["no_context_on_unanswerable_rate"] < 1
    assert report["category_counts"]["unanswerable"]["total"] >= 2
    assert report["source_hashes"] and report["environment"]["commit_sha"]
    assert report["retrieval_fingerprint"]
    assert report["evaluation_fingerprint"] == hashlib.sha256(
        Path(baseline.__file__).read_bytes()).hexdigest()
    assert "ndcg_at_10" in report["metric_definitions"]
    assert report["fixture_sha256"]
    long_result = next(r for r in report["results"] if r["id"] == "long-source")
    assert long_result["metrics"]["recall_at_20"] is None
    assert long_result["metrics"]["ndcg_at_10"] is None
    assert long_result["ndcg_judgments"] is None
    assert report["metric_sample_counts"]["ndcg_at_10"] == 9
    assert report["metric_sample_counts"]["whole_source_topic_coverage"] == 1
    assert report["metric_sample_counts"]["no_context_on_unanswerable_rate"] == 6
    assert report["metric_sample_counts"]["claim_correctness"] == 0
    for result in report["results"]:
        if result["answerable"] and result["normal"]["mode"] == "targeted":
            assert result["ndcg_judgments"]["universe_candidate_count"] >= len(
                result["at_20"]["candidate_spans"])
            assert result["ndcg_judgments"]["relevant_candidate_count"] > 0
        else:
            assert result["metrics"]["ndcg_at_10"] is None
            assert result["ndcg_judgments"] is None
    scores = [r["metrics"]["ndcg_at_10"] for r in report["results"]
              if r["metrics"]["ndcg_at_10"] is not None]
    assert report["metrics"]["ndcg_at_10"] == pytest.approx(sum(scores) / len(scores))
    for name, count in report["metric_sample_counts"].items():
        if name != "no_context_on_unanswerable_rate":
            assert count == sum(r["metrics"].get(name) is not None for r in report["results"])
        assert count == sum(c["metric_sample_counts"][name]
                            for c in report["category_counts"].values())
    for name, category in report["category_counts"].items():
        scored = [r["metrics"]["ndcg_at_10"] for r in report["results"]
                  if r["category"] == name
                  and r["metrics"].get("ndcg_at_10") is not None]
        if scored:
            assert category["metrics"]["ndcg_at_10"] == pytest.approx(sum(scored) / len(scored))
    assert summarize([])["recall_at_20"] is None

    async def broken(self, case, top_k):
        raise RuntimeError("intentional component failure")

    monkeypatch.setattr(FixtureAdapter, "retrieve", broken)
    failed = asyncio.run(evaluate(data))
    assert failed["failed_count"] == len(data["cases"])
    assert all(r["error"] == "RuntimeError: intentional component failure" for r in failed["results"])
    assert failed["metrics"]["recall_at_20"] is None
    assert failed["metrics"]["ndcg_at_10"] is None
    assert all(count == 0 for count in failed["metric_sample_counts"].values())
    assert failed["metrics"]["no_context_on_unanswerable_rate"] is None


def test_partial_failure_invalidates_aggregates_but_counts_scored_cases(monkeypatch):
    retrieve = FixtureAdapter.retrieve

    async def partial(self, case, top_k):
        if case["id"] == "svm-definition":
            raise RuntimeError("one failed case")
        return await retrieve(self, case, top_k)

    monkeypatch.setattr(FixtureAdapter, "retrieve", partial)
    report = asyncio.run(evaluate(seed()))
    assert report["failed_count"] == 1
    assert report["metrics"]["ndcg_at_10"] is None
    assert report["metrics"]["recall_at_20"] is None
    assert report["metric_sample_counts"]["ndcg_at_10"] == 8
    assert report["category_counts"]["definition"]["metrics"]["ndcg_at_10"] is None
    assert report["category_counts"]["definition"]["metric_sample_counts"]["ndcg_at_10"] == 1
