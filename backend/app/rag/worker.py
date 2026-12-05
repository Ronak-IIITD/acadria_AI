"""Injected indexing worker; storage alone owns retries, fencing and publication state."""

import asyncio
import math
from uuid import uuid4

from .contracts import IndexPayload, ParsedDocument
from .errors import IndexConflict
from .originals import FileOriginalStore


class _LeaseLost(Exception):
    pass


class _JobFailure(Exception):
    def __init__(self, code, retryable, coverage=None):
        self.code, self.retryable, self.coverage = code, retryable, coverage


class IndexWorker:
    def __init__(
        self, storage, originals: FileOriginalStore, embeddings, tokenizer, *,
        worker_id=None, lease_seconds=60, job_timeout_seconds=120,
        parse_function=None, chunk_function=None,
    ):
        if not math.isfinite(lease_seconds) or not 0 < lease_seconds <= 86400:
            raise ValueError("Invalid worker lease duration")
        if not math.isfinite(job_timeout_seconds) or job_timeout_seconds <= 0:
            raise ValueError("Invalid worker deadline")
        self.worker_id = str(uuid4()) if worker_id is None else worker_id
        if not self.worker_id.strip():
            raise ValueError("Worker ID is required")
        self.storage, self.originals = storage, originals
        self.embeddings, self.tokenizer = embeddings, tokenizer
        self.lease_seconds, self.job_timeout_seconds = lease_seconds, job_timeout_seconds
        self.parse_function, self.chunk_function = parse_function, chunk_function

    async def _heartbeat(self, lease, lost):
        while True:
            await asyncio.sleep(self.lease_seconds / 3)
            try:
                renewed = await self.storage.renew_job(lease, self.lease_seconds)
            except Exception:
                renewed = False
            if not renewed:
                lost.set()
                raise _LeaseLost

    @staticmethod
    def _check_lease(lost, stopped):
        if lost.is_set() or stopped.is_set():
            raise _LeaseLost

    async def _stage(self, lease, stage, lost, stopped):
        self._check_lease(lost, stopped)
        try:
            accepted = await self.storage.set_job_stage(lease, stage)
        except Exception:
            accepted = False
        if not accepted:
            lost.set()
            raise _LeaseLost
        self._check_lease(lost, stopped)

    async def _process(self, lease, lost, stopped):
        if lease.job.source != lease.metadata.source or lease.worker_id != self.worker_id:
            raise _JobFailure("invalid_lineage", False)
        try:
            data = await asyncio.to_thread(
                self.originals.read, lease.job.owner_id, lease.job.source,
                lease.storage_ref, lease.metadata.content_sha256,
            )
        except ValueError:
            raise _JobFailure("original_integrity", False) from None
        except FileNotFoundError:
            raise _JobFailure("original_missing", True) from None
        except OSError:
            raise _JobFailure("original_unavailable", True) from None
        await self._stage(lease, "extracting", lost, stopped)
        parse = self.parse_function
        if parse is None:
            from .ingestion import parse_document
            parse = parse_document
        try:
            parsed = await asyncio.to_thread(
                parse, data, lease.metadata.filename, lease.job.source, lease.job.owner_id,
            )
            parsed = ParsedDocument.model_validate(parsed)
        except ValueError:
            raise _JobFailure("invalid_document", False) from None
        if parsed.source != lease.job.source or parsed.owner_id != lease.job.owner_id:
            raise _JobFailure("invalid_lineage", False)
        if not parsed.blocks:
            raise _JobFailure("no_readable_text", False, parsed.coverage)
        await self._stage(lease, "chunking", lost, stopped)
        chunk = self.chunk_function
        if chunk is None:
            from .ingestion import chunk_document
            chunk = chunk_document
        try:
            chunks = await asyncio.to_thread(chunk, parsed, lease.metadata.filename, self.tokenizer)
        except ValueError:
            raise _JobFailure("invalid_index", False, parsed.coverage) from None
        await self._stage(lease, "indexing", lost, stopped)
        children = tuple(c for c in chunks if c.kind == "child")
        if not children:
            raise _JobFailure("invalid_index", False, parsed.coverage)
        try:
            outcomes = await self.embeddings.embed_chunks(children, lease.metadata)
        except Exception:
            raise _JobFailure("embedding_failed", True, parsed.coverage) from None
        try:
            payload = IndexPayload(parsed=parsed, chunks=chunks, embeddings=outcomes)
            if any((e.model_id, e.revision, e.dimension) != (
                lease.metadata.embedding_model, lease.metadata.embedding_revision,
                lease.metadata.embedding_dimension,
            ) for e in payload.embeddings):
                raise ValueError("Embedding space differs from immutable metadata")
        except ValueError:
            raise _JobFailure("invalid_index", False, parsed.coverage) from None
        self._check_lease(lost, stopped)
        # Rejection is final for this attempt; never fail a newer worker's job.
        try:
            await self.storage.publish(lease, payload)
        except IndexConflict:
            raise _JobFailure("invalid_index", False, parsed.coverage) from None

    async def _fail(self, lease, failure):
        try:
            async with asyncio.timeout(min(5, self.lease_seconds, self.job_timeout_seconds)):
                await self.storage.fail_job(
                    lease, failure.code, failure.retryable, coverage=failure.coverage,
                )
        except Exception:
            # Leave the durable lease to expire if reporting is unavailable.
            pass

    async def run_once(self, job_id=None) -> bool:
        """Return whether a job was attempted, NOT whether its source became ready."""
        lease = await self.storage.claim_job(self.worker_id, self.lease_seconds, job_id)
        if lease is None:
            return False
        lost, stopped = asyncio.Event(), asyncio.Event()
        processing = asyncio.create_task(self._process(lease, lost, stopped))
        heartbeat = asyncio.create_task(self._heartbeat(lease, lost))
        failure = cancellation = None
        try:
            async with asyncio.timeout(self.job_timeout_seconds):
                done, _ = await asyncio.wait(
                    (processing, heartbeat), return_when=asyncio.FIRST_COMPLETED,
                )
                if heartbeat in done:
                    heartbeat.result()
                processing.result()
        except _LeaseLost:
            pass
        except _JobFailure as exc:
            failure = exc
        except TimeoutError:
            failure = _JobFailure("worker_timeout", True)
        except asyncio.CancelledError as exc:
            cancellation = exc
            failure = _JobFailure("worker_cancelled", True)
        except Exception:
            failure = _JobFailure("worker_failed", True)
        finally:
            stopped.set()
            for task in (processing, heartbeat):
                task.cancel()
            # Pure to_thread work may finish later, but its cancelled task cannot publish.
            await asyncio.gather(processing, heartbeat, return_exceptions=True)
        if failure is not None and not lost.is_set():
            await self._fail(lease, failure)
        if cancellation is not None:
            raise cancellation
        return True

    async def cleanup_once(self, limit=20) -> int:
        """Acknowledge only exact owned file deletions; failed intents remain durable."""
        acknowledged = 0
        for ref in await self.storage.cleanup_refs(limit):
            try:
                await asyncio.to_thread(
                    self.originals.delete, ref.owner_id, ref.source, ref.storage_ref,
                )
                acknowledged += bool(await self.storage.ack_cleanup(ref))
            except Exception:
                continue
        return acknowledged
