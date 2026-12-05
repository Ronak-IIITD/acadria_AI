import asyncio

import pytest

from app.rag.contracts import (
    ChunkEmbedding, ChunkSpan, CoverageReport, IndexPayload, IndexedChunk,
    ParsedDocument, QueryEmbedding, Scope, SourceBlock, SourceRef, VersionMetadata,
)
from app.rag.migrations import apply_migrations, rollback_empty
from app.rag.storage import PostgresRAGStorage
from app.rag.errors import IndexConflict, StorageUnavailable


def metadata(doc="doc", version="v1", model="model"):
    return VersionMetadata(
        source=SourceRef(document_id=doc, source_version=version), filename="synthetic.txt",
        mime_type="text/plain", byte_size=10, content_sha256="a" * 64,
        index_config_sha256="b" * 64, parser_version="p1", chunker_version="c1",
        tokenizer_id="t1", embedding_model=model,
    )


def payload(meta, owner="alice", text="alpha beta ∑ +++", partial=False, failed=False):
    source = meta.source
    block = SourceBlock(source=source, owner_id=owner, block_id="block", raw_text=text)
    span = ChunkSpan(source=source, block_id="block", char_start=0, char_end=len(text))
    parent = IndexedChunk(chunk_id="parent", source=source, kind="parent", spans=(span,),
                          retrieval_text=text, token_count=3)
    child = IndexedChunk(chunk_id="child", source=source, kind="child", parent_id="parent",
                         spans=(span,), retrieval_text=text, token_count=3)
    coverage = CoverageReport(unit_type="document", unit_count=1, extracted_units=(0,),
                              unsupported_units=(0,) if partial else ())
    embedding = ChunkEmbedding(chunk_id="child", model_id=meta.embedding_model,
                               revision=meta.embedding_revision,
                               vector=None if failed else (1.0,) + (0.0,) * 767,
                               error_code="embedding_failed" if failed else None)
    return IndexPayload(parsed=ParsedDocument(source=source, owner_id=owner, blocks=(block,),
                                              coverage=coverage),
                        chunks=(parent, child), embeddings=(embedding,))


async def setup(dsn, **kwargs):
    await apply_migrations(dsn)
    store = PostgresRAGStorage(dsn, **kwargs)
    notebook = await store.ensure_notebook("alice")
    return store, notebook


async def uploaded(store, notebook, meta=None, owner="alice"):
    meta = meta or metadata()
    return await store.register_upload(owner, notebook, meta.source.document_id, meta,
                                       f"immutable/{owner}/{meta.source.document_id}/{meta.source.source_version}")


async def indexed(store, notebook, meta=None, owner="alice", **kwargs):
    meta = meta or metadata()
    job = await uploaded(store, notebook, meta, owner)
    lease = await store.claim_job("worker", 60, job.job_id)
    result = await store.publish(lease, payload(meta, owner, **kwargs))
    assert result.accepted
    return lease, result


class TestRealV2Storage:
    def test_applied_migration_checksum_rejects_edited_sql(self, rag_v2_dsn, tmp_path, monkeypatch):
        import hashlib
        from app.rag import migrations

        migration = next(migrations._MIGRATIONS.glob("[0-9]*_rag_v2.sql"))
        original_sha256 = hashlib.sha256(migration.read_bytes()).hexdigest()
        edited = tmp_path / migration.name
        edited.write_bytes(migration.read_bytes() + b"\nCREATE TABLE rag_v2_checksum_should_not_exist(id integer);\n")

        async def run():
            import asyncpg
            await apply_migrations(rag_v2_dsn)
            monkeypatch.setattr(migrations, "_MIGRATIONS", tmp_path)
            with pytest.raises(ValueError, match="checksum mismatch"):
                await apply_migrations(rag_v2_dsn)
            connection = await asyncpg.connect(rag_v2_dsn)
            try:
                assert not await connection.fetchval("SELECT to_regclass('rag_v2_checksum_should_not_exist')")
                assert await connection.fetchval(
                    "SELECT sha256 FROM rag_v2_schema_migrations WHERE version=$1", migration.name,
                ) == original_sha256
            finally:
                await connection.close()
        asyncio.run(run())

    def test_cli_accepts_only_explicit_v2_environment_or_dsn(self, rag_v2_dsn):
        import os
        from pathlib import Path
        import subprocess
        import sys

        environment = os.environ.copy()
        environment["PYTHONPATH"] = str(Path(__file__).resolve().parents[2])
        environment["DATABASE_URL"] = "not-an-authorized-v2-database"
        environment.pop("RAG_V2_DATABASE_URL", None)
        command = [sys.executable, "-m", "app.rag.migrations"]
        missing = subprocess.run(command, env=environment, capture_output=True, text=True, timeout=30)
        assert missing.returncode == 2
        assert "RAG_V2_DATABASE_URL" in missing.stderr
        environment["RAG_V2_DATABASE_URL"] = rag_v2_dsn
        configured = subprocess.run(command, env=environment, capture_output=True, text=True, timeout=30)
        assert configured.returncode == 0, configured.stderr
        explicit = subprocess.run(command + ["--dsn", rag_v2_dsn], env=environment,
                                  capture_output=True, text=True, timeout=30)
        assert explicit.returncode == 0, explicit.stderr

    def test_migrations_codec_idempotency_and_empty_rollback(self, rag_v2_dsn):
        async def run():
            import asyncpg
            from pgvector.asyncpg import register_vector
            connection = await asyncpg.connect(rag_v2_dsn)
            try:
                await connection.execute("CREATE TABLE legacy_synthetic(value text); INSERT INTO legacy_synthetic VALUES('keep')")
            finally:
                await connection.close()
            await asyncio.gather(apply_migrations(rag_v2_dsn), apply_migrations(rag_v2_dsn))
            connection = await asyncpg.connect(rag_v2_dsn)
            try:
                await register_vector(connection)
                vector = await connection.fetchval("SELECT $1::vector(768)", [1.0] + [0.0] * 767)
                assert len(vector.to_list()) == 768
                assert await connection.fetchval("SELECT count(*) FROM rag_v2_schema_migrations") == 1
            finally:
                await connection.close()
            await rollback_empty(rag_v2_dsn)
            connection = await asyncpg.connect(rag_v2_dsn)
            try:
                assert await connection.fetchval("SELECT value FROM legacy_synthetic") == "keep"
                assert await connection.fetchval("SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname='vector')")
                assert not await connection.fetchval("SELECT to_regclass('rag_v2_sources')")
            finally:
                await connection.close()
            await apply_migrations(rag_v2_dsn)
            store, _ = await setup(rag_v2_dsn)
            try:
                with pytest.raises(ValueError, match="nonempty"):
                    await rollback_empty(rag_v2_dsn)
            finally:
                await store.close()
        asyncio.run(run())

    def test_upload_idempotency_zero_chunks_and_notebooks(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn)
            try:
                assert notebook == await store.ensure_notebook("alice")
                job = await uploaded(store, notebook)
                assert job == await uploaded(store, notebook)
                info = await store.get_source("alice", "doc")
                assert info.chunk_count == 0 and info.storage_ref.endswith("/v1")
                assert info.state == "uploaded"
                assert await store.get_source("bob", "doc") is None
                assert len(await store.list_sources("alice")) == 1
                with pytest.raises(IndexConflict):
                    await uploaded(store, notebook, metadata().model_copy(update={"filename": "collision.txt"}))
                with pytest.raises(LookupError):
                    await store.ensure_notebook("bob", notebook)
                with pytest.raises(LookupError):
                    await uploaded(store, "unknown")
            finally:
                await store.close()
        asyncio.run(run())

    def test_scope_dense_fts_and_scoped_fetch(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn)
            try:
                await indexed(store, notebook)
                second = await store.create_notebook("alice", "second")
                await indexed(store, second, metadata("other"))
                bob = await store.ensure_notebook("bob")
                await indexed(store, bob, metadata("foreign"), "bob")
                scope = await store.resolve_scope("alice", None, None)
                assert scope.notebook_id == notebook and scope.sources == (metadata().source,)
                assert not (await store.resolve_scope("alice", None, [])).sources
                for ids in (["foreign"], ["other"], ["missing"]):
                    with pytest.raises(LookupError):
                        await store.resolve_scope("alice", None, ids)
                query = QueryEmbedding(model_id="model", vector=(1.0,) + (0.0,) * 767)
                hits = await store.search_dense(scope, query, 10)
                assert len(hits) == 1 and hits[0].dense_rank == 1
                assert hits[0].dense_score == pytest.approx(1)
                lexical = await store.search_lexical(scope, "alpha", 10)
                assert len(lexical) == 1 and lexical[0].lexical_rank == 1
                assert lexical[0].lexical_score > 0
                assert (await store.search_lexical(scope, "+++", 10))[0].lexical_score == 1
                assert not await store.search_lexical(scope, "'; DROP TABLE rag_v2_sources;--", 10)
                assert len(await store.fetch_blocks(scope, ["block"])) == 1
                chunks = await store.fetch_chunks(scope, ["child", "parent"])
                assert {chunk.kind for chunk in chunks} == {"child", "parent"}
                forged = Scope(user_id="bob", notebook_id=notebook, sources=scope.sources)
                assert not await store.search_dense(forged, query, 10)
                assert not await store.search_lexical(forged, "alpha", 10)
                assert not await store.fetch_blocks(forged, ["block"])
                assert not await store.fetch_chunks(forged, ["parent"])
                assert not await store.search_dense(scope.model_copy(update={"sources": ()}), query, 10)
                with pytest.raises(ValueError):
                    await store.search_dense(scope, query.model_copy(update={"model_id": "different"}), 10)
            finally:
                await store.close()
        asyncio.run(run())

    def test_failed_partial_replacement_preserves_ready_and_stale_scope(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn)
            try:
                await indexed(store, notebook)
                old_scope = await store.resolve_scope("alice", None, ["doc"])
                job = await uploaded(store, notebook, metadata(version="v2"))
                lease = await store.claim_job("worker", 60, job.job_id)
                assert await store.fail_job(lease, "parse_failed", False)
                assert (await store.get_source("alice", "doc")).active_version == "v1"
                await indexed(store, notebook, metadata(version="v3"), partial=True)
                info = await store.get_source("alice", "doc")
                assert info.active_version == "v1" and info.metadata.source.source_version == "v1"
                await indexed(store, notebook, metadata(version="v4"), failed=True)
                assert (await store.get_source("alice", "doc")).active_version == "v1"
                await indexed(store, notebook, metadata(version="v5"))
                assert not await store.fetch_blocks(old_scope, ["block"])
                assert not await store.search_lexical(old_scope, "alpha", 5)
                assert (await store.get_source("alice", "doc")).active_version == "v5"
            finally:
                await store.close()
        asyncio.run(run())

    def test_claim_concurrency_expiry_retry_and_stale_token(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn, retry_backoff_seconds=0, max_attempts=3)
            try:
                job = await uploaded(store, notebook)
                claims = await asyncio.gather(*(store.claim_job(f"w{i}", 60, job.job_id) for i in range(6)))
                leases = [lease for lease in claims if lease]
                assert len(leases) == 1
                lease = leases[0]
                assert await store.renew_job(lease, 60)
                assert await store.set_job_stage(lease, "extracting")
                pool = await store._get_pool()
                async with pool.acquire() as connection:
                    await connection.execute(
                        "UPDATE rag_v2_jobs SET lease_until=clock_timestamp()-interval '1 second' WHERE job_id=$1",
                        job.job_id,
                    )
                assert not await store.renew_job(lease, 60)
                assert not await store.set_job_stage(lease, "indexing")
                assert not await store.fail_job(lease, "expired", True)
                assert not (await store.publish(lease, payload(metadata()))).accepted
                replacement = await store.claim_job("new", 60, job.job_id)
                assert replacement.job.attempt == 2 and replacement.token != lease.token
                assert not await store.renew_job(lease, 60)
                assert await store.fail_job(replacement, "embedding_failed", True)
                last = await store.claim_job("last", 60, job.job_id)
                assert last.job.attempt == 3
                assert await store.fail_job(last, "embedding_failed", True)
                assert await store.claim_job("never", 60, job.job_id) is None
                assert (await store.get_source("alice", "doc")).state == "failed"
                with pytest.raises(ValueError):
                    await store.fail_job(last, "raw provider response secret text", True)
            finally:
                await store.close()
        asyncio.run(run())

    def test_desired_version_race_tombstone_cleanup(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn)
            try:
                first = await uploaded(store, notebook)
                old = await store.claim_job("old", 60, first.job_id)
                second = await uploaded(store, notebook, metadata(version="v2"))
                assert not await store.set_job_stage(old, "chunking")
                assert not await store.fail_job(old, "parse_failed", False)
                assert not (await store.publish(old, payload(metadata()))).accepted
                current = await store.claim_job("current", 60, second.job_id)
                await store.tombstone_source("alice", "doc")
                assert not (await store.publish(current, payload(metadata(version="v2")))).accepted
                assert not await store.renew_job(current, 60)
                assert not await store.list_sources("alice")
                assert await store.get_source("alice", "doc") is None
                with pytest.raises(LookupError):
                    await store.resolve_scope("alice", None, ["doc"])
                with pytest.raises(LookupError):
                    await uploaded(store, notebook)
                refs = await store.cleanup_refs()
                assert {ref.source.source_version for ref in refs} == {"v1", "v2"}
                assert not await store.ack_cleanup(refs[0].model_copy(update={"storage_ref": "not_owned"}))
                for ref in refs:
                    assert await store.ack_cleanup(ref)
                    assert not await store.ack_cleanup(ref)
                assert not await store.cleanup_refs()
                with pytest.raises(LookupError):
                    await uploaded(store, notebook, metadata(version="v3"))
                with pytest.raises(LookupError):
                    await store.tombstone_source("bob", "doc")
            finally:
                await store.close()
        asyncio.run(run())

    def test_publication_validation_and_transactional_failure(self, rag_v2_dsn):
        async def run():
            import asyncpg
            store, notebook = await setup(rag_v2_dsn)
            try:
                job = await uploaded(store, notebook)
                lease = await store.claim_job("w", 60, job.job_id)
                with pytest.raises(ValueError):
                    await store.publish(lease, payload(metadata(model="wrong")))
                with pytest.raises(PermissionError):
                    await store.publish(lease, payload(metadata(), owner="bob"))
                pool = await store._get_pool()
                async with pool.acquire() as connection:
                    await connection.execute("""
                        CREATE FUNCTION reject_v2_embedding() RETURNS trigger LANGUAGE plpgsql AS $$
                        BEGIN RAISE EXCEPTION 'synthetic DB failure'; END $$;
                        CREATE TRIGGER reject_embedding BEFORE INSERT ON rag_v2_embeddings
                        FOR EACH ROW EXECUTE FUNCTION reject_v2_embedding();
                    """)
                with pytest.raises(StorageUnavailable, match="transaction"):
                    await store.publish(lease, payload(metadata()))
                async with pool.acquire() as connection:
                    assert await connection.fetchval("SELECT count(*) FROM rag_v2_blocks") == 0
                    assert await connection.fetchval("SELECT count(*) FROM rag_v2_chunks") == 0
                    await connection.execute("""
                        CREATE OR REPLACE FUNCTION reject_v2_embedding() RETURNS trigger LANGUAGE plpgsql AS $$
                        BEGIN RAISE check_violation USING MESSAGE='synthetic private source detail'; END $$;
                    """)
                with pytest.raises(IndexConflict) as conflict:
                    await store.publish(lease, payload(metadata()))
                assert str(conflict.value) == "V2 database integrity conflict"
                async with pool.acquire() as connection:
                    assert await connection.fetchval("SELECT count(*) FROM rag_v2_blocks") == 0
                    await connection.execute("DROP TRIGGER reject_embedding ON rag_v2_embeddings")
                assert (await store.publish(lease, payload(metadata()))).accepted
                assert not (await store.publish(lease, payload(metadata()))).accepted
                async with pool.acquire() as connection:
                    with pytest.raises(asyncpg.CheckViolationError):
                        await connection.execute("""
                            UPDATE rag_v2_spans SET char_end=9999
                        """)
                    with pytest.raises(asyncpg.ForeignKeyViolationError):
                        await connection.execute("UPDATE rag_v2_chunks SET parent_id='foreign' WHERE kind='child'")
                    with pytest.raises(asyncpg.ForeignKeyViolationError):
                        await connection.execute("UPDATE rag_v2_embeddings SET model_id='other'")
                    with pytest.raises(asyncpg.IntegrityConstraintViolationError):
                        await connection.execute("UPDATE rag_v2_blocks SET owner_id='bob'")
                    await connection.execute("DROP TABLE rag_v2_cleanup")
                with pytest.raises(StorageUnavailable, match="database"):
                    await store.cleanup_refs()
            finally:
                await store.close()
        asyncio.run(run())

    def test_expiry_during_publication_rolls_back(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn)
            try:
                job = await uploaded(store, notebook)
                lease = await store.claim_job("w", 60, job.job_id)
                pool = await store._get_pool()
                async with pool.acquire() as connection:
                    # Expire inside the transaction after validation, before activation.
                    await connection.execute("""
                        CREATE FUNCTION expire_v2_lease() RETURNS trigger LANGUAGE plpgsql AS $$
                        BEGIN
                            UPDATE rag_v2_jobs SET lease_until=clock_timestamp()-interval '1 second';
                            RETURN NEW;
                        END $$;
                        CREATE TRIGGER expire_lease BEFORE INSERT ON rag_v2_embeddings
                        FOR EACH ROW EXECUTE FUNCTION expire_v2_lease();
                    """)
                assert not (await store.publish(lease, payload(metadata()))).accepted
                async with pool.acquire() as connection:
                    assert await connection.fetchval("SELECT count(*) FROM rag_v2_blocks") == 0
                    assert await connection.fetchval("SELECT count(*) FROM rag_v2_embeddings") == 0
                assert (await store.get_source("alice", "doc")).active_version is None
            finally:
                await store.close()
        asyncio.run(run())

    def test_initial_partial_and_contract_vector_validation(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn)
            try:
                _, result = await indexed(store, notebook, partial=True)
                assert result.state == "partial" and result.active_version == "v1"
                assert (await store.get_source("alice", "doc")).coverage.unsupported_units == (0,)
            finally:
                await store.close()
        asyncio.run(run())
        for vector in ((1.0,), (float("nan"),) + (0.0,) * 767,
                       (float("inf"),) + (0.0,) * 767, (0.0,) * 768):
            with pytest.raises(ValueError):
                QueryEmbedding(model_id="model", vector=vector)

    def test_partial_embeddings_retry_to_ready_and_finish_at_cap(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn, retry_backoff_seconds=0, max_attempts=2)
            try:
                first, result = await indexed(store, notebook, failed=True)
                assert result.state == "partial"
                retry = await store.claim_job("retry", 60, first.job.job_id)
                assert retry.job.attempt == 2
                with pytest.raises(IndexConflict, match="lineage"):
                    await store.publish(retry, payload(metadata(), text="changed immutable source"))
                assert (await store.publish(retry, payload(metadata()))).state == "ready"
                assert await store.claim_job("done", 60, first.job.job_id) is None
                assert (await store.get_source("alice", "doc")).state == "ready"
                replacement, result = await indexed(store, notebook, metadata(version="v2"), failed=True)
                assert result.active_version == "v1"
                retry = await store.claim_job("retry", 60, replacement.job.job_id)
                assert (await store.publish(retry, payload(metadata(version="v2"), failed=True))).state == "partial"
                assert await store.claim_job("done", 60, replacement.job.job_id) is None
                assert (await store.get_source("alice", "doc")).active_version == "v1"
                unsupported, _ = await indexed(store, notebook, metadata("unsupported"), partial=True)
                assert await store.claim_job("no_loop", 60, unsupported.job.job_id) is None
            finally:
                await store.close()
        asyncio.run(run())

    def test_no_automatic_ddl_or_fallback(self, rag_v2_dsn):
        async def run():
            import asyncpg
            store = PostgresRAGStorage(rag_v2_dsn)
            try:
                assert store._pool is None
                with pytest.raises(StorageUnavailable, match="vector extension"):
                    await store.list_sources("alice")
                connection = await asyncpg.connect(rag_v2_dsn)
                try:
                    assert not await connection.fetchval("SELECT to_regclass('rag_v2_sources')")
                    assert not await connection.fetchval("SELECT EXISTS(SELECT 1 FROM pg_extension WHERE extname='vector')")
                finally:
                    await connection.close()
            finally:
                await store.close()
        asyncio.run(run())
        with pytest.raises(ValueError, match="DSN"):
            PostgresRAGStorage("")

    def test_database_timeout_and_connection_failures_are_sanitized(self, rag_v2_dsn, tmp_path):
        async def run():
            store, _ = await setup(rag_v2_dsn)
            try:
                with pytest.raises(StorageUnavailable) as timeout:
                    async with store._connection() as connection, connection.transaction():
                        await connection.execute("SET LOCAL statement_timeout='1ms'")
                        await connection.execute("SELECT pg_sleep(0.05)")
                assert str(timeout.value) == "V2 database transaction failed"
                assert timeout.value.__cause__ is None
            finally:
                await store.close()
            unavailable = PostgresRAGStorage(f"postgresql:///missing?host={tmp_path / 'absent_socket'}")
            try:
                with pytest.raises(StorageUnavailable) as failed:
                    await unavailable.list_sources("alice")
                assert str(failed.value) == "V2 database or vector extension unavailable"
                assert failed.value.__cause__ is None
            finally:
                await unavailable.close()
        asyncio.run(run())

    def test_exact_ranking_filter_before_limit_and_mixed_spaces(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn)
            try:
                first, _ = await indexed(store, notebook, metadata("first"), text="alpha")
                job = await uploaded(store, notebook, metadata("second"))
                lease = await store.claim_job("w", 60, job.job_id)
                second = payload(metadata("second"), text="alpha alpha alpha")
                embedding = second.embeddings[0].model_copy(update={"vector": (0.0, 1.0) + (0.0,) * 766})
                second = second.model_copy(update={"embeddings": (embedding,)})
                await store.publish(lease, second)
                other = await store.create_notebook("alice", "isolated")
                await indexed(store, other, metadata("excluded"), text="alpha alpha alpha alpha alpha")
                query = QueryEmbedding(model_id="model", vector=(1.0,) + (0.0,) * 767)
                scope = await store.resolve_scope("alice", notebook, None)
                dense = await store.search_dense(scope, query, 10)
                assert [hit.source.document_id for hit in dense] == ["first", "second"]
                assert [hit.dense_rank for hit in dense] == [1, 2]
                assert [hit.dense_score for hit in dense] == pytest.approx([1, 0])
                lexical = await store.search_lexical(scope, "alpha", 1)
                assert lexical[0].source.document_id == "second" and lexical[0].lexical_rank == 1
                await indexed(store, notebook, metadata("mixed", model="other"))
                mixed = await store.resolve_scope("alice", notebook, None)
                with pytest.raises(ValueError, match="embedding space"):
                    await store.search_dense(mixed, query, 1)
                # Narrowing is explicit; a mismatched unselected source does not poison the query.
                assert len(await store.search_dense(scope, query, 1)) == 1
                stale = scope.model_copy(update={"sources": (SourceRef(document_id="first", source_version="stale"),)})
                assert not await store.fetch_chunks(stale, ["parent"])
            finally:
                await store.close()
        asyncio.run(run())

    def test_concurrent_cutover_delete_and_multiple_workers(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn)
            try:
                jobs = [await uploaded(store, notebook, metadata(doc)) for doc in ("one", "two")]
                claims = await asyncio.wait_for(asyncio.gather(
                    store.claim_job("w1", 60), store.claim_job("w2", 60),
                ), timeout=5)
                assert {lease.job.job_id for lease in claims} == {job.job_id for job in jobs}
                for lease in claims:
                    result, _ = await asyncio.wait_for(asyncio.gather(
                        store.publish(lease, payload(lease.metadata)),
                        store.tombstone_source("alice", lease.job.source.document_id),
                    ), timeout=5)
                    assert result.accepted or result.reason == "stale_lease"
                    assert await store.get_source("alice", lease.job.source.document_id) is None
                assert len(await store.cleanup_refs()) == 2
                job = await uploaded(store, notebook, metadata("race"))
                lease = await store.claim_job("old", 60, job.job_id)
                result, replacement = await asyncio.wait_for(asyncio.gather(
                    store.publish(lease, payload(lease.metadata)),
                    uploaded(store, notebook, metadata("race", "v2")),
                ), timeout=5)
                assert result.accepted or result.reason == "stale_lease"
                assert replacement.source.source_version == "v2"
                assert (await store.get_source("alice", "race")).desired_version == "v2"
            finally:
                await store.close()
        asyncio.run(run())

    def test_source_blocks_are_active_version_and_owner_scoped(self, rag_v2_dsn):
        async def run():
            store, notebook = await setup(rag_v2_dsn)
            try:
                await indexed(store, notebook, text="alpha beta gamma")
                scope = await store.resolve_scope("alice", None, ["doc"])
                blocks = await store.fetch_source_blocks(scope, "doc")
                assert [block.raw_text for block in blocks] == ["alpha beta gamma"]
                assert blocks[0].source == metadata().source

                bob = await store.ensure_notebook("bob")
                await indexed(store, bob, metadata("doc"), "bob")
                assert await store.fetch_source_blocks(
                    await store.resolve_scope("bob", None, ["doc"]), "doc",
                )

                await indexed(store, notebook, metadata("doc", "v2"), text="delta epsilon")
                active = await store.fetch_source_blocks(
                    await store.resolve_scope("alice", None, ["doc"]), "doc",
                )
                assert [block.raw_text for block in active] == ["delta epsilon"]

                await store.tombstone_source("alice", "doc")
                assert await store.fetch_source_blocks(scope, "doc") == ()
            finally:
                await store.close()
        asyncio.run(run())
