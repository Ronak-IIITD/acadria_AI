"""Offline worker orchestration checks; SQL/parser integration belongs to its own gate."""

import asyncio
from datetime import datetime, timedelta, timezone
import socket
import threading
from types import SimpleNamespace

import pytest

from app.rag.contracts import (
    ChunkEmbedding, ChunkSpan, CleanupRef, CoverageReport, IndexPayload, IndexedChunk,
    JobLease, JobRef, ParsedDocument, PublishResult, SourceBlock, SourceRef, VersionMetadata,
)
from app.rag.errors import IndexConflict, StorageUnavailable
from app.rag.worker import IndexWorker


class Storage:
    def __init__(self, lease, events):
        self.lease, self.events = lease, events
        self.failures, self.payloads, self.results = [], [], []
        self.reject_stage = None
        self.renew_outcome = True
        self.renewals = 0
        self.on_renew = None
        self.reject_publish = False
        self.publish_error = None
        self.fail_error = None
        self.cleanup, self.acks = [], []
        self.ack_outcome = True

    async def claim_job(self, worker_id, lease_seconds, job_id):
        self.claim = (worker_id, lease_seconds, job_id)
        return self.lease

    async def renew_job(self, lease, lease_seconds):
        assert lease == self.lease
        self.renewals += 1
        if self.on_renew:
            self.on_renew()
        if isinstance(self.renew_outcome, Exception):
            raise self.renew_outcome
        return self.renew_outcome

    async def set_job_stage(self, lease, stage):
        assert lease == self.lease
        self.events.append(stage)
        return stage != self.reject_stage

    async def publish(self, lease, payload):
        assert lease == self.lease
        assert isinstance(payload, IndexPayload)
        self.events.append("publish")
        if self.publish_error:
            raise self.publish_error
        self.payloads.append(payload)
        result = PublishResult(
            accepted=not self.reject_publish,
            state="partial" if any(e.vector is None for e in payload.embeddings) else "ready",
            reason="stale_lease" if self.reject_publish else None,
        )
        self.results.append(result)
        return result

    async def fail_job(self, lease, error_code, retryable, coverage=None):
        assert lease == self.lease
        self.failures.append((error_code, retryable, coverage))
        if self.fail_error:
            raise self.fail_error
        return True

    async def cleanup_refs(self, limit):
        self.cleanup_limit = limit
        return tuple(self.cleanup[:limit])

    async def ack_cleanup(self, ref):
        self.events.append("ack")
        self.acks.append(ref)
        if isinstance(self.ack_outcome, Exception):
            raise self.ack_outcome
        if self.ack_outcome and ref in self.cleanup:
            self.cleanup.remove(ref)
            return True
        return False


class Originals:
    def __init__(self, events):
        self.events = events
        self.read_error = self.delete_error = None
        self.reads, self.deletes = [], []
        self.main_thread = threading.get_ident()

    def read(self, owner_id, source, storage_ref, expected_sha256):
        assert threading.get_ident() != self.main_thread
        self.events.append("read")
        self.reads.append((owner_id, source, storage_ref, expected_sha256))
        if self.read_error:
            raise self.read_error
        return b"Original evidence only."

    def delete(self, owner_id, source, storage_ref):
        assert threading.get_ident() != self.main_thread
        self.events.append("delete")
        self.deletes.append((owner_id, source, storage_ref))
        if self.delete_error:
            raise self.delete_error


class Embeddings:
    def __init__(self, events):
        self.events, self.calls = events, []
        self.outcomes = None
        self.function = None

    async def embed_chunks(self, children, metadata):
        self.events.append("embed")
        self.calls.append((children, metadata))
        if self.function:
            return await self.function(children, metadata)
        if self.outcomes is not None:
            return self.outcomes
        return tuple(ChunkEmbedding(
            chunk_id=c.chunk_id, model_id=metadata.embedding_model,
            revision=metadata.embedding_revision, vector=(1.0,) + (0.0,) * 767,
        ) for c in children)


@pytest.fixture
def lane(monkeypatch):
    def forbidden(*args, **kwargs):
        raise AssertionError("Worker unit test attempted network access")
    monkeypatch.setattr(socket.socket, "connect", forbidden)
    monkeypatch.setattr(socket, "create_connection", forbidden)
    events = []
    source = SourceRef(document_id="synthetic-doc", source_version="v1")
    metadata = VersionMetadata(
        source=source, filename="synthetic.txt", mime_type="text/plain", byte_size=23,
        content_sha256="a" * 64, index_config_sha256="b" * 64, parser_version="parser-1",
        chunker_version="chunks-1", tokenizer_id="injected", embedding_model="synthetic-model",
    )
    lease = JobLease(
        job=JobRef(job_id="job-1", owner_id="owner-1", notebook_id="notebook-1",
                   source=source, state="running", attempt=1),
        worker_id="worker-1", token="token-1", metadata=metadata, storage_ref="owned-immutable",
        expires_at=datetime.now(timezone.utc) + timedelta(seconds=60),
    )
    parsed = ParsedDocument(
        source=source, owner_id="owner-1",
        blocks=(SourceBlock(source=source, owner_id="owner-1", block_id="block-1",
                            raw_text="Original evidence only."),),
        coverage=CoverageReport(unit_type="document", unit_count=1, extracted_units=(0,)),
    )
    span = ChunkSpan(source=source, block_id="block-1", char_start=0, char_end=23)
    chunks = (
        IndexedChunk(chunk_id="parent-1", source=source, kind="parent", spans=(span,),
                     retrieval_text="Generated title | Original evidence only.", token_count=8),
        *(IndexedChunk(chunk_id=f"child-{i}", source=source, parent_id="parent-1",
                       kind="child", spans=(span,), retrieval_text="Context | Original evidence only.",
                       token_count=8) for i in range(2)),
    )
    h = SimpleNamespace(
        source=source, lease=lease, parsed=parsed, chunks=chunks, tokenizer=object(),
        events=events, storage=Storage(lease, events), originals=Originals(events),
        embeddings=Embeddings(events), parse_error=None,
    )

    def parse(data, filename, source, owner_id):
        assert threading.get_ident() != h.originals.main_thread
        assert (data, filename, source, owner_id) == (
            b"Original evidence only.", metadata.filename, h.source, "owner-1",
        )
        events.append("parse")
        if h.parse_error:
            raise h.parse_error
        return h.parsed

    def chunk(parsed, title, tokenizer):
        assert threading.get_ident() != h.originals.main_thread
        assert parsed == h.parsed and title == metadata.filename and tokenizer is h.tokenizer
        events.append("chunk")
        return h.chunks

    h.parse, h.chunk = parse, chunk

    def worker(**kwargs):
        return IndexWorker(
            h.storage, h.originals, h.embeddings, h.tokenizer, worker_id="worker-1",
            parse_function=kwargs.pop("parse_function", h.parse),
            chunk_function=kwargs.pop("chunk_function", h.chunk), **kwargs,
        )

    h.worker = worker
    return h


async def assert_no_background_tasks(before):
    await asyncio.sleep(0)
    assert asyncio.all_tasks() == before


def test_success_sequence_typed_raw_payload_children_only_and_attempted_boolean(lane):
    async def check():
        before = asyncio.all_tasks()
        assert await lane.worker().run_once("job-1") is True
        await assert_no_background_tasks(before)
    asyncio.run(check())
    assert lane.storage.claim == ("worker-1", 60, "job-1")
    assert lane.events == [
        "read", "extracting", "parse", "chunking", "chunk", "indexing", "embed", "publish",
    ]
    payload, = lane.storage.payloads
    assert payload.parsed == lane.parsed
    assert payload.parsed.blocks[0].raw_text == "Original evidence only."
    assert payload.chunks == lane.chunks
    assert lane.embeddings.calls == [(lane.chunks[1:], lane.lease.metadata)]
    assert lane.originals.reads == [
        ("owner-1", lane.source, "owned-immutable", lane.lease.metadata.content_sha256),
    ]
    assert lane.storage.failures == []


def test_no_claim_is_the_only_false_result(lane):
    lane.storage.lease = None
    assert asyncio.run(lane.worker().run_once()) is False
    assert lane.events == [] and not lane.storage.failures


@pytest.mark.parametrize("error,code,retryable", [
    (ValueError("secret-original-content"), "original_integrity", False),
    (FileNotFoundError("private-filename"), "original_missing", True),
    (OSError("private-path"), "original_unavailable", True),
])
def test_original_failure_is_machine_only_and_never_deletes(lane, error, code, retryable, caplog):
    lane.originals.read_error = error
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.storage.failures == [(code, retryable, None)]
    assert not lane.storage.payloads and not lane.originals.deletes
    assert str(error) not in caplog.text


def test_no_readable_text_keeps_coverage_and_is_not_retried(lane):
    coverage = CoverageReport(unit_type="page", unit_count=1, unsupported_units=(0,),
                              limitations=("native_text_unavailable",))
    lane.parsed = lane.parsed.model_copy(update={"blocks": (), "coverage": coverage})
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.storage.failures == [("no_readable_text", False, coverage)]
    assert lane.events == ["read", "extracting", "parse"]


def test_invalid_document_is_nonretryable_and_redacted(lane, caplog):
    lane.parse_error = ValueError("private filename and document text")
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.storage.failures == [("invalid_document", False, None)]
    assert "private filename" not in caplog.text


def test_lease_metadata_lineage_is_checked_before_read(lane):
    metadata = lane.lease.metadata.model_copy(update={
        "source": SourceRef(document_id="other", source_version="v2"),
    })
    lane.storage.lease = lane.lease.model_copy(update={"metadata": metadata})
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.originals.reads == []
    assert lane.storage.failures == [("invalid_lineage", False, None)]


@pytest.mark.parametrize("field,value", [
    ("owner_id", "other-owner"),
    ("source", SourceRef(document_id="other-doc", source_version="v2")),
])
def test_parser_cannot_change_owner_or_source(lane, field, value):
    lane.parsed = ParsedDocument(
        source=value if field == "source" else lane.source,
        owner_id=value if field == "owner_id" else "owner-1", blocks=(),
        coverage=lane.parsed.coverage,
    )
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.storage.failures == [("invalid_lineage", False, None)]
    assert not lane.storage.payloads


def test_explicit_missing_embedding_outcome_reaches_partial_publication(lane):
    lane.embeddings.outcomes = tuple(ChunkEmbedding(
        chunk_id=c.chunk_id, model_id="synthetic-model", vector=None, error_code="provider_timeout",
    ) for c in lane.chunks[1:])
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.storage.payloads[0].embeddings == lane.embeddings.outcomes
    assert lane.storage.results[0].state == "partial"
    assert lane.storage.failures == []


@pytest.mark.parametrize("invalid", ["span", "parent", "missing_outcome", "model"])
def test_invalid_index_never_publishes(lane, invalid):
    if invalid == "span":
        span = lane.chunks[1].spans[0].model_copy(update={"char_end": 10000})
        lane.chunks = (lane.chunks[0], lane.chunks[1].model_copy(update={"spans": (span,)}))
    elif invalid == "parent":
        lane.chunks = (lane.chunks[0], lane.chunks[1].model_copy(update={"parent_id": "unknown"}))
    elif invalid == "missing_outcome":
        lane.embeddings.outcomes = ()
    else:
        lane.embeddings.outcomes = tuple(ChunkEmbedding(
            chunk_id=c.chunk_id, model_id="wrong-model", vector=(1.0,) * 768,
        ) for c in lane.chunks[1:])
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.storage.failures[0][:2] == ("invalid_index", False)
    assert not lane.storage.payloads


@pytest.mark.parametrize("chunks", [(), "parents_only"])
def test_empty_child_index_is_rejected_before_provider_call(lane, chunks):
    lane.chunks = lane.chunks[:1] if chunks == "parents_only" else chunks
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.storage.failures[0][:2] == ("invalid_index", False)
    assert not lane.embeddings.calls and not lane.storage.payloads


@pytest.mark.parametrize("stage", ["extracting", "chunking", "indexing"])
def test_lost_stage_prevents_later_publish_and_failure(lane, stage):
    lane.storage.reject_stage = stage
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.events[-1] == stage
    assert not lane.storage.payloads and not lane.storage.failures


def test_rejected_stale_publication_is_not_overwritten_by_failure(lane):
    lane.storage.reject_publish = True
    assert asyncio.run(lane.worker().run_once()) is True
    assert not lane.storage.results[0].accepted
    assert not lane.storage.failures


@pytest.mark.parametrize("error_type,code,retryable", [
    (IndexConflict, "invalid_index", False),
    (StorageUnavailable, "worker_failed", True),
    (ValueError, "worker_failed", True),
    (RuntimeError, "worker_failed", True),
])
def test_publication_failure_classification_uses_type_not_message(
    lane, caplog, error_type, code, retryable,
):
    message = "SECRET_PROVIDER_KEY private filename and raw document"
    lane.storage.publish_error = error_type(message)
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.events[-1] == "publish"
    assert lane.storage.failures == [
        (code, retryable, lane.parsed.coverage if error_type is IndexConflict else None),
    ]
    assert not lane.storage.payloads
    assert message not in caplog.text


@pytest.mark.parametrize("outcome", [False, OSError("database unavailable"), TimeoutError()])
def test_lost_heartbeat_cancels_slow_thread_without_late_writes(lane, outcome):
    async def check():
        before = asyncio.all_tasks()
        started, release, finished = threading.Event(), threading.Event(), threading.Event()

        def slow_parse(*args):
            started.set()
            try:
                assert release.wait(2)
                return lane.parsed
            finally:
                finished.set()

        lane.storage.renew_outcome = outcome
        try:
            assert await asyncio.wait_for(
                lane.worker(lease_seconds=0.06, parse_function=slow_parse).run_once(), 1,
            ) is True
            assert started.is_set() and not finished.is_set()
            assert lane.storage.renewals >= 1
            assert not lane.storage.payloads and not lane.storage.failures
        finally:
            release.set()
            assert await asyncio.to_thread(finished.wait, 2)
        await assert_no_background_tasks(before)
        assert not lane.storage.payloads and not lane.storage.failures
    asyncio.run(check())


def test_heartbeat_renews_during_provider_call_without_orphan_tasks(lane):
    async def check():
        before = asyncio.all_tasks()
        renewed = asyncio.Event()
        lane.storage.on_renew = lambda: renewed.set() if lane.storage.renewals >= 2 else None

        async def embed(children, metadata):
            await renewed.wait()
            return tuple(ChunkEmbedding(
                chunk_id=c.chunk_id, model_id=metadata.embedding_model, vector=(1.0,) * 768,
            ) for c in children)

        lane.embeddings.function = embed
        assert await asyncio.wait_for(lane.worker(lease_seconds=0.06).run_once(), 1) is True
        assert lane.storage.renewals >= 2 and len(lane.storage.payloads) == 1
        await assert_no_background_tasks(before)
    asyncio.run(check())


@pytest.mark.parametrize("mode", ["cancel", "timeout"])
def test_cancel_and_deadline_cancel_provider_and_schedule_retry(lane, mode):
    async def check():
        before = asyncio.all_tasks()
        entered, stopped = asyncio.Event(), asyncio.Event()

        async def embed(*args):
            entered.set()
            try:
                await asyncio.Event().wait()
            finally:
                stopped.set()

        lane.embeddings.function = embed
        worker = lane.worker(job_timeout_seconds=0.06 if mode == "timeout" else 2)
        task = asyncio.create_task(worker.run_once())
        await asyncio.wait_for(entered.wait(), 1)
        if mode == "cancel":
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
        else:
            assert await asyncio.wait_for(task, 1) is True
        assert stopped.is_set() and not lane.storage.payloads
        assert lane.storage.failures[0][:2] == (
            "worker_cancelled" if mode == "cancel" else "worker_timeout", True,
        )
        await assert_no_background_tasks(before)
    asyncio.run(check())


def test_cancel_failure_reporting_is_guarded_and_bounded(lane):
    async def check():
        before = asyncio.all_tasks()
        entered = asyncio.Event()
        reported = asyncio.Event()

        async def embed(*args):
            entered.set()
            await asyncio.Event().wait()

        async def hanging_fail(lease, error_code, retryable, coverage=None):
            assert error_code == "worker_cancelled" and retryable
            reported.set()
            await asyncio.Event().wait()

        lane.embeddings.function = embed
        lane.storage.fail_job = hanging_fail
        task = asyncio.create_task(lane.worker(job_timeout_seconds=0.06).run_once())
        await entered.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await asyncio.wait_for(task, 0.5)
        assert reported.is_set()
        await assert_no_background_tasks(before)
    asyncio.run(check())


@pytest.mark.parametrize("mode", ["cancel", "timeout"])
def test_provider_suppressing_cancellation_cannot_publish_late(lane, mode):
    async def check():
        before = asyncio.all_tasks()
        entered = asyncio.Event()

        async def resistant_embed(children, metadata):
            entered.set()
            try:
                await asyncio.Event().wait()
            except asyncio.CancelledError:
                return tuple(ChunkEmbedding(
                    chunk_id=c.chunk_id, model_id=metadata.embedding_model, vector=(1.0,) * 768,
                ) for c in children)

        lane.embeddings.function = resistant_embed
        task = asyncio.create_task(lane.worker(job_timeout_seconds=0.06).run_once())
        await entered.wait()
        if mode == "cancel":
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
        else:
            assert await asyncio.wait_for(task, 1) is True
        assert not lane.storage.payloads
        assert lane.storage.failures[0][:2] == (
            "worker_cancelled" if mode == "cancel" else "worker_timeout", True,
        )
        await assert_no_background_tasks(before)
    asyncio.run(check())


@pytest.mark.parametrize("mode", ["cancel", "timeout"])
def test_cancel_or_timeout_during_pure_parse_never_publishes_thread_result(lane, mode):
    async def check():
        before = asyncio.all_tasks()
        entered, release, finished = asyncio.Event(), threading.Event(), threading.Event()
        loop = asyncio.get_running_loop()

        def slow_parse(*args):
            loop.call_soon_threadsafe(entered.set)
            try:
                assert release.wait(2)
                return lane.parsed
            finally:
                finished.set()

        worker = lane.worker(parse_function=slow_parse, job_timeout_seconds=0.06)
        task = asyncio.create_task(worker.run_once())
        try:
            await entered.wait()
            if mode == "cancel":
                task.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await task
            else:
                assert await asyncio.wait_for(task, 1) is True
            assert not finished.is_set() and not lane.storage.payloads
            assert lane.storage.failures[0][:2] == (
                "worker_cancelled" if mode == "cancel" else "worker_timeout", True,
            )
        finally:
            release.set()
            assert await asyncio.to_thread(finished.wait, 2)
        await assert_no_background_tasks(before)
        assert not lane.storage.payloads
    asyncio.run(check())


def test_provider_exception_is_redacted_and_retryable(lane, caplog):
    async def broken(*args):
        raise RuntimeError("SECRET_PROVIDER_KEY raw document filename")
    lane.embeddings.function = broken
    assert asyncio.run(lane.worker().run_once()) is True
    assert lane.storage.failures[0][:2] == ("embedding_failed", True)
    assert "SECRET_PROVIDER_KEY" not in caplog.text


def cleanup_ref(lane):
    return CleanupRef(owner_id="owner-1", source=lane.source, storage_ref="owned-immutable")


def test_cleanup_deletes_exact_owned_reference_before_ack(lane):
    ref = cleanup_ref(lane)
    lane.storage.cleanup = [ref]
    assert asyncio.run(lane.worker().cleanup_once(limit=7)) == 1
    assert lane.storage.cleanup_limit == 7
    assert lane.events == ["delete", "ack"]
    assert lane.originals.deletes == [("owner-1", lane.source, "owned-immutable")]
    assert lane.storage.acks == [ref]
    assert asyncio.run(lane.worker().cleanup_once()) == 0


@pytest.mark.parametrize("error", [OSError("private path"), ValueError("ownership mismatch")])
def test_cleanup_delete_failure_keeps_intent_for_retry(lane, error):
    ref = cleanup_ref(lane)
    lane.storage.cleanup = [ref]
    lane.originals.delete_error = error
    assert asyncio.run(lane.worker().cleanup_once()) == 0
    assert lane.storage.cleanup == [ref] and lane.storage.acks == []
    lane.originals.delete_error = None
    assert asyncio.run(lane.worker().cleanup_once()) == 1


def test_cleanup_ack_failure_retries_idempotent_delete(lane):
    ref = cleanup_ref(lane)
    lane.storage.cleanup = [ref]
    lane.storage.ack_outcome = OSError("database unavailable")
    assert asyncio.run(lane.worker().cleanup_once()) == 0
    assert lane.storage.cleanup == [ref]
    lane.storage.ack_outcome = True
    assert asyncio.run(lane.worker().cleanup_once()) == 1
    assert lane.originals.deletes == [("owner-1", lane.source, "owned-immutable")] * 2


def test_concurrent_cleanup_counts_only_acknowledged_intents(lane):
    lane.storage.cleanup = [cleanup_ref(lane)]

    async def check():
        counts = await asyncio.gather(lane.worker().cleanup_once(), lane.worker().cleanup_once())
        assert sum(counts) == 1
    asyncio.run(check())


@pytest.mark.parametrize("kwargs", [
    {"lease_seconds": 0}, {"lease_seconds": float("inf")},
    {"job_timeout_seconds": 0}, {"job_timeout_seconds": float("nan")},
])
def test_invalid_time_budgets_are_rejected(lane, kwargs):
    with pytest.raises(ValueError):
        lane.worker(**kwargs)
