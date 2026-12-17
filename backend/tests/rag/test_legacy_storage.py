"""Check legacy index consistency across writers, restarts and real pgvector connections."""
import asyncio
import io
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import UploadFile

from app.services.document_service import DocumentService
from app.services.rag_storage import ChatMessage, DocumentChunk, LocalJSONStorage, PostgresVectorStorage


def chunk(document_id, owner="alice", embedding=None):
    return DocumentChunk(
        content="synthetic", embedding=embedding, document_id=document_id,
        filename="notes.txt", chunk_index=0, total_chunks=1,
        content_type="document", user_id=owner,
    )


def test_legacy_writers_reload_under_lock_and_see_deletions(tmp_path):
    async def run():
        path = tmp_path / "storage.json"
        first, second = LocalJSONStorage(path), LocalJSONStorage(path)
        await asyncio.gather(*(
            (first if i % 2 else second).add_chunks([chunk(str(i))], "alice")
            for i in range(20)
        ))
        assert await first.get_chunk_count("alice") == 20
        await first.add_chat_messages([ChatMessage("user", "old", 0)], "alice")
        await second.add_chat_messages([ChatMessage("user", "other", 0)], "bob")
        assert await second.remove_document_chunks("0", "alice") == 1
        await first.add_chunks([chunk("new")], "alice")
        restored = LocalJSONStorage(path)
        ids = {c.document_id for c in await restored.get_chunks("alice")}
        assert ids == {str(i) for i in range(1, 20)} | {"new"}
        assert await first.get_chat_history("alice") == []
        assert (await first.get_chat_history("bob"))[0].content == "other"
        await restored.check_ready()
        assert not list(tmp_path.glob("*.tmp"))

    asyncio.run(run())


@pytest.mark.parametrize("invalid", [
    "truncated {", "{}", '{"documents":true,"chat_history":{}}',
    json.dumps({"documents": {"bob": [vars(chunk("x"))]}, "chat_history": {}}),
])
def test_corrupt_snapshot_fails_closed_at_boot_and_after_startup(tmp_path, invalid):
    path = tmp_path / "storage.json"
    storage = LocalJSONStorage(path)
    path.write_text(invalid)
    with pytest.raises(RuntimeError, match="Invalid RAG snapshot"):
        LocalJSONStorage(path)
    with pytest.raises(RuntimeError, match="Invalid RAG snapshot"):
        asyncio.run(storage.add_chunks([chunk("new")], "alice"))
    assert path.read_text() == invalid


def test_configured_data_dir_survives_service_replacement(tmp_path, monkeypatch):
    monkeypatch.setenv("ACADIRA_DATA_DIR", str(tmp_path))
    embeddings = SimpleNamespace(batch_generate_embeddings=lambda texts: [None] * len(texts))

    async def run():
        service = DocumentService(storage=LocalJSONStorage(), embedding_service=embeddings)
        original = UploadFile(io.BytesIO(b"A synthetic upload"), filename="notes.txt")
        doc_id = await service.process_document(original, "alice")
        replacement = DocumentService(storage=LocalJSONStorage(), embedding_service=embeddings)
        assert Path(replacement.storage.storage_file) == tmp_path / "rag_storage.json"
        path, _ = await replacement.get_document_file(doc_id, "alice")
        assert path.is_relative_to(tmp_path / "uploads")
        assert path.read_bytes() == b"A synthetic upload"
        assert path.stat().st_mode & 0o077 == 0
        path.unlink()
        missing, = await replacement.list_documents("alice")
        assert missing["status"] == "partial"
        assert "unavailable" in missing["error"]

    asyncio.run(run())


def test_legacy_postgres_vector_roundtrip(rag_v2_dsn, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", rag_v2_dsn)

    async def run():
        first, second = PostgresVectorStorage(), PostgresVectorStorage()
        vector = [0.125] * 768
        try:
            # Independent workers can bootstrap a fresh DB at the same time.
            await asyncio.gather(first.check_ready(), second.check_ready())
            await first.add_chunks([chunk("a", embedding=vector), chunk("b")], "alice")
            await first.add_chat_messages([ChatMessage("user", "old", 0)], "alice")
            # Holding another connection forces a fresh pool connection with its own codec.
            pool = await second._get_pool()
            async with pool.acquire():
                embedded, plain = await second.get_chunks("alice")
            assert embedded.embedding == vector
            assert plain.embedding is None
            assert await second.get_chunks("bob") == []
            assert await second.remove_document_chunks("a", "bob") == 0
            assert await second.remove_document_chunks("a", "alice") == 1
            assert await first.get_chat_history("alice") == []
            assert [row.document_id for row in await first.get_chunks("alice")] == ["b"]
        finally:
            await asyncio.gather(first.close(), second.close())

    asyncio.run(run())
