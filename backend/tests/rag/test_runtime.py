import asyncio
from pathlib import Path

import pytest

from app.rag import runtime as runtime_module
from app.rag.contracts import ChunkEmbedding
from app.rag.errors import RuntimeUnavailable
from app.rag.originals import FileOriginalStore
from app.rag.storage import PostgresRAGStorage


def test_default_off_never_constructs_a_runtime(monkeypatch):
    monkeypatch.setattr(runtime_module.config, "RAG_V2_ENABLED", False)
    runtime_module.reset_runtime()
    assert runtime_module.get_runtime() is None


def test_enabled_configuration_fails_closed_without_database(monkeypatch):
    monkeypatch.setattr(runtime_module.config, "RAG_V2_ENABLED", True)
    monkeypatch.setattr(runtime_module.config, "RAG_V2_DATABASE_URL", "")
    runtime_module.reset_runtime()
    with pytest.raises(RuntimeUnavailable):
        runtime_module.get_runtime()


class DeterministicEmbeddings:
    revision = "synthetic-embedding-v1"

    async def embed_chunks(self, children, metadata):
        return tuple(
            ChunkEmbedding(
                chunk_id=child.chunk_id, model_id=metadata.embedding_model,
                revision=metadata.embedding_revision, vector=(1.0,) + (0.0,) * 767,
            )
            for child in children
        )

    async def embed_query(self, query, metadata):
        return None


def test_ingest_list_content_and_delete_through_real_storage(rag_v2_dsn, tmp_path):
    from app.rag.migrations import apply_migrations

    async def run():
        await apply_migrations(rag_v2_dsn)
        storage = PostgresRAGStorage(rag_v2_dsn)
        store = FileOriginalStore(tmp_path / "originals")
        runtime = runtime_module.RAGv2Runtime(
            storage, store, DeterministicEmbeddings(), None,
            embedding_revision=DeterministicEmbeddings.revision,
        )
        try:
            info = await runtime.ingest_document(
                "alice", "notes.txt", "text/plain",
                b"Photosynthesis converts sunlight into chemical energy in plants.",
            )
            assert info.state == "ready", info
            assert info.chunk_count > 0
            listed = await runtime.list_documents("alice")
            assert [source.document_id for source in listed] == [info.document_id]

            path, downloaded = await runtime.original_path("alice", info.document_id)
            assert downloaded.metadata.filename == "notes.txt"
            assert path.read_bytes() == b"Photosynthesis converts sunlight into chemical energy in plants."
            assert not path.parent.stat().st_mode & 0o077

            with pytest.raises(LookupError):
                await runtime.original_path("bob", info.document_id)

            await runtime.delete_document("alice", info.document_id)
            assert await runtime.list_documents("alice") == ()
            assert not path.exists()
        finally:
            await storage.close()

    asyncio.run(run())


def test_partial_extraction_is_never_reported_as_ready(rag_v2_dsn, tmp_path):
    from app.rag.migrations import apply_migrations

    class PartialEmbeddings(DeterministicEmbeddings):
        async def embed_chunks(self, children, metadata):
            outcomes = await super().embed_chunks(children, metadata)
            first = outcomes[0].model_copy(update={"vector": None, "error_code": "embedding_failed"})
            return (first,) + outcomes[1:]

    async def run():
        await apply_migrations(rag_v2_dsn)
        storage = PostgresRAGStorage(rag_v2_dsn)
        runtime = runtime_module.RAGv2Runtime(
            storage, FileOriginalStore(tmp_path / "originals"), PartialEmbeddings(), None,
            embedding_revision=DeterministicEmbeddings.revision,
        )
        try:
            info = await runtime.ingest_document(
                "alice", "notes.txt", "text/plain", b"Cell membranes regulate transport.",
            )
            assert info.state == "partial"
            assert info.chunk_count > 0
        finally:
            await storage.close()

    asyncio.run(run())


def test_route_status_mapping_is_honest_about_partial_and_failed():
    from app.models.schemas import DocumentStatus
    from app.routes.upload import _v2_status

    assert _v2_status("ready") is DocumentStatus.READY
    assert _v2_status("partial") is DocumentStatus.PARTIAL
    assert _v2_status("failed") is DocumentStatus.FAILED
    assert _v2_status("extracting") is DocumentStatus.PROCESSING
    assert _v2_status("deleted") is DocumentStatus.DELETED
