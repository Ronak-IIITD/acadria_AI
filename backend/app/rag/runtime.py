"""Lazily constructed, default-off V2 runtime.

Importing routes never constructs V2 objects. Enabling V2 without an explicit
database fails closed instead of silently serving the legacy local store.
"""

import asyncio
import hashlib
import json
import logging
import mimetypes
import os
import uuid
from pathlib import Path

from app import config
from app.rag.contracts import SourceInfo, SourceRef, VersionMetadata
from app.rag.embeddings import GeminiEmbeddingAdapter
from app.rag.errors import RuntimeUnavailable, StorageUnavailable
from app.rag.ingestion import CHUNKER_VERSION, PARSER_VERSION
from app.rag.ingestion.chunking import (
    DEFAULT_CHILD_TOKENS, DEFAULT_OVERLAP_TOKENS, DEFAULT_PARENT_TOKENS,
)
from app.rag.originals import FileOriginalStore
from app.rag.storage import PostgresRAGStorage
from app.rag.worker import IndexWorker

logger = logging.getLogger(__name__)

_runtime = None
_initialized = False


def _index_config_sha256(model, revision):
    return hashlib.sha256(json.dumps({
        "parser": PARSER_VERSION, "chunker": CHUNKER_VERSION, "tokenizer": "cl100k_base",
        "child_tokens": DEFAULT_CHILD_TOKENS, "parent_tokens": DEFAULT_PARENT_TOKENS,
        "overlap_tokens": DEFAULT_OVERLAP_TOKENS, "embedding_model": model,
        "embedding_revision": revision, "embedding_dimension": 768,
    }, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


class RAGv2Runtime:
    def __init__(self, storage, originals, embeddings, tokenizer, *,
                 embedding_model=None, embedding_revision=None, worker=None):
        self.storage, self.originals, self.embeddings = storage, originals, embeddings
        if tokenizer is None:
            import tiktoken
            tokenizer = tiktoken.get_encoding("cl100k_base")
        self.tokenizer = tokenizer
        self.embedding_model = embedding_model or config.EMBEDDING_MODEL
        self.embedding_revision = embedding_revision or GeminiEmbeddingAdapter.VERSION
        self.worker = worker or IndexWorker(
            storage, originals, embeddings, tokenizer,
            lease_seconds=config.RAG_V2_LEASE_SECONDS,
            job_timeout_seconds=config.RAG_V2_JOB_TIMEOUT_SECONDS,
        )
        self._background = None

    @classmethod
    def from_environment(cls):
        if not config.RAG_V2_DATABASE_URL.strip():
            raise RuntimeUnavailable("RAG_V2_DATABASE_URL is required when RAG_V2_ENABLED is true")
        try:
            originals = FileOriginalStore(config.RAG_V2_ORIGINAL_ROOT)
            # Use V2's keyword-only degradation path. Never forward text to Google.
            embeddings = GeminiEmbeddingAdapter(None, batch_size=config.RAG_V2_EMBEDDING_BATCH_SIZE)
            return cls(PostgresRAGStorage(config.RAG_V2_DATABASE_URL), originals, embeddings, None)
        except (ValueError, OSError) as error:
            raise RuntimeUnavailable("RAG v2 configuration is invalid") from error

    def _metadata(self, owner_id, document_id, source_version, filename, mime_type, data):
        return VersionMetadata(
            source=SourceRef(document_id=document_id, source_version=source_version),
            filename=filename, mime_type=mime_type, byte_size=len(data),
            content_sha256=hashlib.sha256(data).hexdigest(),
            index_config_sha256=_index_config_sha256(self.embedding_model, self.embedding_revision),
            parser_version=PARSER_VERSION, chunker_version=CHUNKER_VERSION,
            tokenizer_id="cl100k_base", embedding_model=self.embedding_model,
            embedding_revision=self.embedding_revision,
        )

    async def ingest_document(self, owner_id, filename, content_type, data):
        filename = Path((filename or "document").replace("\\", "/")).name
        if not filename or Path(filename).suffix.lower().lstrip(".") not in config.SUPPORTED_EXTENSIONS:
            raise ValueError("Unsupported file type")
        if not data or len(data) > config.MAX_FILE_SIZE_BYTES:
            raise ValueError("File is empty or exceeds the upload size limit")
        mime_type = content_type if content_type else (
            mimetypes.guess_type(filename)[0] or "application/octet-stream"
        )
        document_id = str(uuid.uuid4())
        # shortcut: no client idempotency key, so an unknown-commit retry can duplicate a source.
        source_version = "v1-" + hashlib.sha256(
            _index_config_sha256(self.embedding_model, self.embedding_revision).encode()
            + hashlib.sha256(data).digest()
        ).hexdigest()[:20]
        metadata = self._metadata(
            owner_id, document_id, source_version, filename, mime_type, data,
        )
        notebook_id = await self.storage.ensure_notebook(owner_id)
        storage_ref = await asyncio.to_thread(
            self.originals.put, owner_id, metadata.source, data, metadata.content_sha256,
        )
        job = await self.storage.register_upload(
            owner_id, notebook_id, document_id, metadata, storage_ref,
        )
        await self.worker.run_once(job.job_id)
        source = await self.storage.get_source(owner_id, document_id)
        if source is None:
            raise RuntimeUnavailable("Indexed source disappeared before it could be reported")
        return source

    async def list_documents(self, owner_id):
        return await self.storage.list_sources(owner_id)

    async def original_path(self, owner_id, document_id):
        source = await self.storage.get_source(owner_id, document_id)
        if source is None:
            raise LookupError("Document not found")
        path = await asyncio.to_thread(
            self.originals.path, owner_id, SourceRef(
                document_id=source.document_id,
                source_version=source.active_version or source.desired_version,
            ), source.storage_ref, source.metadata.content_sha256,
        )
        return path, source

    async def delete_document(self, owner_id, document_id):
        await self.storage.tombstone_source(owner_id, document_id)
        await self.worker.cleanup_once(limit=100)

    def start_background(self):
        if self._background is None or self._background.done():
            self._background = asyncio.create_task(self._run_loop())

    async def _run_loop(self):
        while True:
            try:
                attempted = await self.worker.run_once()
                await self.worker.cleanup_once()
                await asyncio.sleep(config.RAG_V2_WORKER_POLL_SECONDS if not attempted else 0.1)
            except asyncio.CancelledError:
                raise
            except StorageUnavailable:
                logger.warning("rag_v2_worker_storage_unavailable")
                await asyncio.sleep(max(5, config.RAG_V2_WORKER_POLL_SECONDS))
            except Exception:
                logger.exception("rag_v2_worker_failed")
                await asyncio.sleep(max(5, config.RAG_V2_WORKER_POLL_SECONDS))

    async def stop_background(self):
        if self._background is not None:
            self._background.cancel()
            await asyncio.gather(self._background, return_exceptions=True)
            self._background = None

    async def close(self):
        await self.stop_background()
        await self.storage.close()


def get_runtime():
    """Return the cached runtime only when explicitly enabled; never a fallback."""
    global _runtime, _initialized
    if not _initialized:
        _runtime = RAGv2Runtime.from_environment() if config.RAG_V2_ENABLED else None
        _initialized = True
    return _runtime


def reset_runtime():
    global _runtime, _initialized
    _runtime, _initialized = None, False
