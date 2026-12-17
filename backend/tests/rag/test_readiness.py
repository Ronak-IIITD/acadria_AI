"""Production preflight, liveness and guarded V2 migration checks."""
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import asyncpg
import pytest
from fastapi.testclient import TestClient

from app import config, main, readiness
from app.rag import runtime
from app.rag.errors import StorageUnavailable
from app.rag.migrations import apply_migrations
from app.rag.storage import PostgresRAGStorage
from app.services.openrouter_service import OPENROUTER_MODELS


@pytest.fixture
def production(tmp_path, monkeypatch):
    # Set every provider explicitly so a developer's .env cannot mask a failure.
    for key in ("GROQ_API_KEY", "GROK_API_KEY", "OPENROUTER_API_KEY", "STUDY_OPENROUTER_MODEL"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("ACADIRA_ENV", "production")
    monkeypatch.setenv("ACADIRA_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("DATABASE_URL", "postgresql://db.invalid/fixture")
    monkeypatch.setenv("GEMINI_API_KEY", "synthetic-key")
    monkeypatch.setattr(config, "GEMINI_MODEL", "synthetic-model")
    monkeypatch.setattr(config, "CLERK_JWT_ISSUER", "https://clerk.example.org")
    monkeypatch.setattr(config, "CLERK_JWT_AUDIENCE", "convex")
    monkeypatch.setattr(config, "ALLOWED_ORIGINS", ["https://learn.example.org"])
    for flag in ("ENABLED", "CHAT_ENABLED", "STUDY_ENABLED", "COMPARISON_ENABLED", "PLANNING_ENABLED"):
        monkeypatch.setattr(config, "RAG_V2_" + flag, False)
    monkeypatch.setattr(config, "RAG_V2_DATABASE_URL", "")
    storage = SimpleNamespace(check_ready=AsyncMock(), close=AsyncMock())
    monkeypatch.setattr(readiness, "get_rag_storage_instance", lambda: storage)
    monkeypatch.setattr(main, "get_rag_storage_instance", lambda: storage)
    monkeypatch.setattr(runtime, "get_runtime", lambda: None)
    return storage


def test_production_boot_rejects_incomplete_settings_before_connecting(production, monkeypatch):
    monkeypatch.setattr(config, "CLERK_JWT_AUDIENCE", "other")
    monkeypatch.setattr(config, "ALLOWED_ORIGINS", ["https://learn.example.org", "http://insecure.invalid"])
    monkeypatch.setenv("ACADIRA_DATA_DIR", "relative")
    monkeypatch.delenv("DATABASE_URL")
    monkeypatch.setenv("GEMINI_API_KEY", "YOUR_GEMINI_API_KEY_HERE")
    assert set(readiness.configuration_errors()) == {
        "authentication", "origins", "data_directory", "database", "chat", "study",
    }
    with pytest.raises(RuntimeError, match="Incomplete production configuration"):
        with TestClient(main.app):
            pytest.fail("Invalid production configuration started")
    production.check_ready.assert_not_awaited()


def test_openrouter_only_needs_an_explicit_supported_study_model(production, monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY")
    monkeypatch.setenv("OPENROUTER_API_KEY", "synthetic-key")
    assert readiness.configuration_errors() == ["study"]
    monkeypatch.setenv("STUDY_OPENROUTER_MODEL", "unsupported")
    assert readiness.configuration_errors() == ["study"]
    monkeypatch.setenv("STUDY_OPENROUTER_MODEL", next(iter(OPENROUTER_MODELS)))
    assert readiness.configuration_errors() == []


@pytest.mark.parametrize("enabled,chat,study", [
    (True, False, False), (True, True, False), (True, False, True),
    (False, True, False), (False, False, True), (False, True, True),
    (True, True, True),  # All flags agree, but the V2 DSN is absent.
])
def test_split_indexes_or_missing_v2_dsn_block_boot(production, monkeypatch, enabled, chat, study):
    monkeypatch.setattr(config, "RAG_V2_ENABLED", enabled)
    monkeypatch.setattr(config, "RAG_V2_CHAT_ENABLED", chat)
    monkeypatch.setattr(config, "RAG_V2_STUDY_ENABLED", study)
    with pytest.raises(RuntimeError, match="V2"):
        with TestClient(main.app):
            pytest.fail("Invalid V2 configuration started")
    production.check_ready.assert_not_awaited()


def test_production_storage_failure_blocks_startup(production):
    production.check_ready.side_effect = StorageUnavailable("synthetic failure")
    with pytest.raises(StorageUnavailable):
        with TestClient(main.app):
            pytest.fail("Unavailable store started")


def test_readiness_probes_storage_and_redacts_failures_while_health_stays_live(production, tmp_path):
    with TestClient(main.app) as client:
        production.check_ready.assert_awaited_once()
        assert (tmp_path / "uploads").is_dir()
        assert not list((tmp_path / "uploads").iterdir())
        assert client.get("/api/ready").json() == {"status": "ready"}
        production.check_ready.side_effect = RuntimeError("sensitive diagnostic")
        failed = client.get("/api/ready")
        assert failed.status_code == 503
        assert failed.json() == {"status": "unavailable", "checks": ["storage"]}
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["status"] == "alive"
        assert "models_loaded" not in health.json()
    production.close.assert_awaited_once()


def test_v2_readiness_checks_ledger_and_schema_without_legacy_fallback(
    production, monkeypatch, tmp_path, rag_v2_dsn,
):
    for flag in ("RAG_V2_ENABLED", "RAG_V2_CHAT_ENABLED", "RAG_V2_STUDY_ENABLED"):
        monkeypatch.setattr(config, flag, True)
    monkeypatch.setattr(config, "RAG_V2_DATABASE_URL", rag_v2_dsn)
    monkeypatch.delenv("DATABASE_URL")
    readiness.validate_index_configuration()
    assert readiness.configuration_errors() == []

    async def run():
        storage = PostgresRAGStorage(rag_v2_dsn)
        root = tmp_path / "v2"
        active = SimpleNamespace(storage=storage, originals=SimpleNamespace(root=root))
        monkeypatch.setattr(runtime, "get_runtime", lambda: active)
        try:
            with pytest.raises(StorageUnavailable):
                await readiness.check_storage()
            await apply_migrations(rag_v2_dsn)
            await readiness.check_storage()
            assert root.is_dir()
            db = await asyncpg.connect(rag_v2_dsn)
            try:
                await db.execute("CREATE TEMP TABLE saved_ledger AS SELECT version,sha256 FROM rag_v2_schema_migrations")
                # Commit each change on the disposable DB so the pool sees it.
                await db.execute("UPDATE rag_v2_schema_migrations SET sha256 = repeat('0', 64)")
                with pytest.raises(StorageUnavailable, match="ledger"):
                    await readiness.check_storage()
                await db.execute("DELETE FROM rag_v2_schema_migrations")
                with pytest.raises(StorageUnavailable, match="ledger"):
                    await readiness.check_storage()
                await db.execute("INSERT INTO rag_v2_schema_migrations SELECT version,sha256 FROM saved_ledger")
                await readiness.check_storage()
                await db.execute("ALTER TABLE rag_v2_chunks RENAME TO missing_chunks")
                with pytest.raises(StorageUnavailable):
                    await readiness.check_storage()
            finally:
                await db.close()
        finally:
            await storage.close()

    asyncio.run(run())
    production.check_ready.assert_not_awaited()
