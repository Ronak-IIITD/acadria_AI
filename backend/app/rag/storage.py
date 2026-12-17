"""Opt-in PostgreSQL V2 persistence. No factories, environment reads or file I/O."""

import asyncio
import hashlib
import json
import math
import re
from contextlib import asynccontextmanager
from uuid import uuid4

import asyncpg
from pgvector.asyncpg import register_vector

from .contracts import (
    Candidate, ChunkSpan, CleanupRef, CoverageReport, IndexPayload, IndexedChunk,
    JobLease, JobRef, PublishResult, QueryEmbedding, Scope, SourceBlock, SourceInfo,
    SourceRef, VersionMetadata,
)
from .errors import IndexConflict, StorageUnavailable


_ERROR_CODE = re.compile(r"[a-z][a-z0-9_]{0,63}\Z")
_SCOPE = """
    JOIN rag_v2_sources s USING (owner_id,notebook_id,document_id)
    WHERE s.owner_id=$1 AND s.notebook_id=$2 AND s.deleted_at IS NULL
      AND c.source_version=s.active_version
      AND (c.document_id,c.source_version) IN
          (SELECT * FROM unnest($3::text[],$4::text[]))
"""
_SPANS = """(
    SELECT jsonb_agg(jsonb_build_object(
        'source', jsonb_build_object('document_id',p.document_id,'source_version',p.source_version),
        'block_id',p.block_id,'char_start',p.char_start,'char_end',p.char_end
    ) ORDER BY p.position)
    FROM rag_v2_spans p WHERE
      (p.owner_id,p.notebook_id,p.document_id,p.source_version,p.chunk_id)=
      (c.owner_id,c.notebook_id,c.document_id,c.source_version,c.chunk_id)
) AS spans"""


class _ExpiredLease(Exception):
    pass


def _source(row) -> SourceRef:
    return SourceRef(document_id=row["document_id"], source_version=row["source_version"])


def _job(row) -> JobRef:
    return JobRef(job_id=row["job_id"], owner_id=row["owner_id"], notebook_id=row["notebook_id"],
                  source=_source(row), state=row["state"], attempt=row["attempt"])


def _spans(row) -> tuple[ChunkSpan, ...]:
    return tuple(ChunkSpan.model_validate(item) for item in json.loads(row["spans"]))


def _chunk(row) -> IndexedChunk:
    return IndexedChunk(chunk_id=row["chunk_id"], source=_source(row), parent_id=row["parent_id"],
                        kind=row["kind"], spans=_spans(row),
                        retrieval_text=row["retrieval_text"], token_count=row["token_count"])


def _code(value: str) -> None:
    if not _ERROR_CODE.fullmatch(value):
        raise ValueError("A stable lowercase error code is required")


class PostgresRAGStorage:
    def __init__(self, dsn: str, *, max_attempts: int = 3, retry_backoff_seconds: float = 2):
        if not dsn:
            raise ValueError("Explicit V2 database DSN is required")
        if max_attempts < 1 or not math.isfinite(retry_backoff_seconds) or retry_backoff_seconds < 0:
            raise ValueError("Invalid retry policy")
        self._dsn = dsn
        self._max_attempts = max_attempts
        self._backoff = retry_backoff_seconds
        self._pool = None
        self._pool_lock = asyncio.Lock()

    async def _get_pool(self):
        async with self._pool_lock:
            if self._pool is None:
                try:
                    self._pool = await asyncpg.create_pool(
                        self._dsn, min_size=1, max_size=10, init=register_vector,
                        command_timeout=30,
                    )
                except asyncpg.IntegrityConstraintViolationError:
                    raise IndexConflict("V2 database integrity conflict") from None
                except (asyncpg.PostgresError, asyncpg.InterfaceError, OSError, ValueError, TimeoutError):
                    raise StorageUnavailable("V2 database or vector extension unavailable") from None
        return self._pool

    @asynccontextmanager
    async def _connection(self):
        pool = await self._get_pool()
        try:
            async with pool.acquire() as connection:
                yield connection
        except asyncpg.IntegrityConstraintViolationError:
            raise IndexConflict("V2 database integrity conflict") from None
        except (asyncpg.PostgresError, asyncpg.InterfaceError, OSError, TimeoutError):
            raise StorageUnavailable("V2 database transaction failed") from None

    async def check_ready(self) -> None:
        from .migrations import _MIGRATIONS, _TABLES
        expected = {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                    for p in _MIGRATIONS.glob("[0-9]*_rag_v2.sql")}
        async with self._connection() as connection:
            rows = await connection.fetch("SELECT version,sha256 FROM rag_v2_schema_migrations")
            if not expected or {row["version"]: row["sha256"] for row in rows} != expected:
                raise StorageUnavailable("V2 migration ledger mismatch")
            await connection.execute("SELECT 1 FROM " + ", ".join(_TABLES) + " LIMIT 0")

    async def close(self) -> None:
        async with self._pool_lock:
            if self._pool is not None:
                await self._pool.close()
                self._pool = None

    async def ensure_notebook(self, owner_id: str, notebook_id: str | None = None) -> str:
        if not owner_id.strip():
            raise ValueError("Notebook owner is required")
        async with self._connection() as connection:
            if notebook_id is not None:
                if not await connection.fetchval(
                    "SELECT EXISTS(SELECT 1 FROM rag_v2_notebooks WHERE owner_id=$1 AND notebook_id=$2)",
                    owner_id, notebook_id,
                ):
                    raise LookupError("Notebook not found")
                return notebook_id
            return await connection.fetchval("""
                INSERT INTO rag_v2_notebooks(owner_id,notebook_id,title,is_default)
                VALUES($1,$2,'Default',true) ON CONFLICT (owner_id) WHERE is_default
                DO UPDATE SET owner_id=EXCLUDED.owner_id RETURNING notebook_id
            """, owner_id, str(uuid4()))

    async def create_notebook(self, owner_id: str, title: str) -> str:
        if not owner_id.strip() or not title.strip():
            raise ValueError("Notebook owner and title are required")
        async with self._connection() as connection:
            return await connection.fetchval("""
                INSERT INTO rag_v2_notebooks(owner_id,notebook_id,title) VALUES($1,$2,$3)
                RETURNING notebook_id
            """, owner_id, str(uuid4()), title)

    async def register_upload(self, owner_id: str, notebook_id: str, document_id: str,
                              version_metadata: VersionMetadata, storage_ref: str) -> JobRef:
        version_metadata = VersionMetadata.model_validate(version_metadata.model_dump())
        if version_metadata.source.document_id != document_id or not storage_ref.strip():
            raise ValueError("Upload identity or immutable storage reference is invalid")
        async with self._connection() as connection, connection.transaction():
            if not await connection.fetchval(
                "SELECT EXISTS(SELECT 1 FROM rag_v2_notebooks WHERE owner_id=$1 AND notebook_id=$2)",
                owner_id, notebook_id,
            ):
                raise LookupError("Notebook not found")
            version = version_metadata.source.source_version
            await connection.execute("""
                INSERT INTO rag_v2_sources(owner_id,notebook_id,document_id,desired_version,state)
                VALUES($1,$2,$3,$4,'uploaded') ON CONFLICT (owner_id,document_id) DO NOTHING
            """, owner_id, notebook_id, document_id, version)
            source = await connection.fetchrow("""
                SELECT * FROM rag_v2_sources WHERE owner_id=$1 AND document_id=$2 FOR UPDATE
            """, owner_id, document_id)
            if source["deleted_at"] or source["notebook_id"] != notebook_id:
                raise LookupError("Source not found in notebook")
            existing = await connection.fetchrow("""
                SELECT * FROM rag_v2_versions
                WHERE owner_id=$1 AND notebook_id=$2 AND document_id=$3 AND source_version=$4
            """, owner_id, notebook_id, document_id, version)
            if existing:
                if (VersionMetadata.model_validate_json(existing["metadata"]) != version_metadata
                        or existing["storage_ref"] != storage_ref):
                    raise IndexConflict("Immutable version metadata collision")
            else:
                await connection.execute("""
                    INSERT INTO rag_v2_versions(owner_id,notebook_id,document_id,source_version,
                        metadata,storage_ref,model_id,revision,dimension)
                    VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9)
                """, owner_id, notebook_id, document_id, version, version_metadata.model_dump_json(),
                    storage_ref, version_metadata.embedding_model, version_metadata.embedding_revision or "",
                    version_metadata.embedding_dimension)
                await connection.execute("""
                    UPDATE rag_v2_sources SET desired_version=$3,
                        state=CASE WHEN state='ready' THEN state ELSE 'uploaded' END
                    WHERE owner_id=$1 AND document_id=$2
                """, owner_id, document_id, version)
                await connection.execute("""
                    UPDATE rag_v2_jobs SET state='cancelled',token=NULL,lease_until=NULL
                    WHERE owner_id=$1 AND document_id=$2 AND state IN ('queued','retry','running')
                """, owner_id, document_id)
                await connection.execute("""
                    INSERT INTO rag_v2_jobs(job_id,owner_id,notebook_id,document_id,source_version)
                    VALUES($1,$2,$3,$4,$5)
                """, str(uuid4()), owner_id, notebook_id, document_id, version)
            row = await connection.fetchrow("""
                SELECT * FROM rag_v2_jobs WHERE owner_id=$1 AND notebook_id=$2
                  AND document_id=$3 AND source_version=$4
            """, owner_id, notebook_id, document_id, version)
            return _job(row)

    @staticmethod
    def _lease_seconds(value):
        if not math.isfinite(value) or value <= 0 or value > 86400:
            raise ValueError("Lease must be positive and at most one day")

    async def claim_job(self, worker_id: str, lease_seconds: float,
                        job_id: str | None = None) -> JobLease | None:
        self._lease_seconds(lease_seconds)
        if not worker_id.strip():
            raise ValueError("Worker ID is required")
        async with self._connection() as connection, connection.transaction():
            # All job writers lock the source first. Competing workers skip that source.
            source = await connection.fetchrow("""
                SELECT s.* FROM rag_v2_sources s
                WHERE s.deleted_at IS NULL AND EXISTS(
                    SELECT 1 FROM rag_v2_jobs j WHERE
                      (j.owner_id,j.notebook_id,j.document_id,j.source_version)=
                      (s.owner_id,s.notebook_id,s.document_id,s.desired_version)
                      AND ($1::text IS NULL OR j.job_id=$1)
                      AND ((j.state IN ('queued','retry') AND j.available_at<=clock_timestamp())
                        OR (j.state='running' AND j.lease_until<=clock_timestamp()))
                ) ORDER BY s.created_at,s.owner_id,s.document_id
                LIMIT 1 FOR UPDATE OF s SKIP LOCKED
            """, job_id)
            if source is None:
                return None
            # The EXISTS snapshot can predate a competing claim that committed
            # before the source lock was acquired. Recheck under the job lock.
            row = await connection.fetchrow("""
                SELECT * FROM rag_v2_jobs WHERE owner_id=$1 AND document_id=$2
                  AND source_version=$3 AND notebook_id=$4
                  AND ($5::text IS NULL OR job_id=$5)
                  AND ((state IN ('queued','retry') AND available_at<=clock_timestamp())
                    OR (state='running' AND lease_until<=clock_timestamp()))
                FOR UPDATE SKIP LOCKED
            """, source["owner_id"], source["document_id"], source["desired_version"],
                source["notebook_id"], job_id)
            if row is None:
                return None
            if row["attempt"] >= self._max_attempts:
                await connection.execute("""
                    UPDATE rag_v2_jobs SET state='failed',error_code='lease_exhausted',
                        token=NULL,lease_until=NULL WHERE job_id=$1
                """, row["job_id"])
                await self._failure_state(connection, row, None)
                return None
            row = await connection.fetchrow("""
                UPDATE rag_v2_jobs SET state='running',attempt=attempt+1,worker_id=$2,token=$3,
                    lease_until=clock_timestamp()+$4*interval '1 second',error_code=NULL
                WHERE job_id=$1 RETURNING *
            """, row["job_id"], worker_id, str(uuid4()), lease_seconds)
            version = await connection.fetchrow("""
                SELECT metadata,storage_ref FROM rag_v2_versions WHERE
                  owner_id=$1 AND notebook_id=$2 AND document_id=$3 AND source_version=$4
            """, row["owner_id"], row["notebook_id"], row["document_id"], row["source_version"])
            return JobLease(job=_job(row), worker_id=worker_id, token=row["token"],
                            expires_at=row["lease_until"],
                            metadata=VersionMetadata.model_validate_json(version["metadata"]),
                            storage_ref=version["storage_ref"])

    async def _locked_job(self, connection, lease: JobLease):
        source = await connection.fetchrow("""
            SELECT * FROM rag_v2_sources WHERE owner_id=$1 AND document_id=$2 FOR UPDATE
        """, lease.job.owner_id, lease.job.source.document_id)
        if (source is None or source["deleted_at"] or source["notebook_id"] != lease.job.notebook_id
                or source["desired_version"] != lease.job.source.source_version):
            return None
        return await connection.fetchrow("""
            SELECT j.*,v.metadata,v.index_sha256 FROM rag_v2_jobs j
            JOIN rag_v2_versions v USING(owner_id,notebook_id,document_id,source_version)
            WHERE j.job_id=$1 AND j.owner_id=$2 AND j.notebook_id=$3 AND j.document_id=$4
              AND j.source_version=$5 AND j.state='running' AND j.token=$6 AND j.worker_id=$7
              AND j.lease_until>clock_timestamp() FOR UPDATE OF j
        """, lease.job.job_id, lease.job.owner_id, lease.job.notebook_id,
            lease.job.source.document_id, lease.job.source.source_version, lease.token, lease.worker_id)

    async def renew_job(self, lease: JobLease, lease_seconds: float) -> bool:
        self._lease_seconds(lease_seconds)
        async with self._connection() as connection, connection.transaction():
            row = await self._locked_job(connection, lease)
            if row is None:
                return False
            await connection.execute("""
                UPDATE rag_v2_jobs SET lease_until=clock_timestamp()+$2*interval '1 second' WHERE job_id=$1
            """, row["job_id"], lease_seconds)
            return True

    async def set_job_stage(self, lease: JobLease, stage: str) -> bool:
        if stage not in ("extracting", "chunking", "indexing"):
            raise ValueError("Invalid ingestion stage")
        async with self._connection() as connection, connection.transaction():
            row = await self._locked_job(connection, lease)
            if row is None:
                return False
            await connection.execute("""
                UPDATE rag_v2_versions SET state=CASE WHEN state IN ('ready','partial') THEN state ELSE $5 END
                WHERE owner_id=$1 AND notebook_id=$2
                  AND document_id=$3 AND source_version=$4
            """, row["owner_id"], row["notebook_id"], row["document_id"], row["source_version"], stage)
            await connection.execute("""
                UPDATE rag_v2_sources SET state=$3 WHERE owner_id=$1 AND document_id=$2
                  AND state NOT IN ('ready','partial')
            """, row["owner_id"], row["document_id"], stage)
            return True

    async def _failure_state(self, connection, row, coverage):
        await connection.execute("""
            UPDATE rag_v2_versions SET state=CASE WHEN state='partial' THEN state ELSE 'failed' END,
                coverage=coalesce($5::jsonb,coverage)
            WHERE owner_id=$1 AND notebook_id=$2 AND document_id=$3 AND source_version=$4
        """, row["owner_id"], row["notebook_id"], row["document_id"], row["source_version"],
            coverage.model_dump_json() if coverage is not None else None)
        await connection.execute("""
            UPDATE rag_v2_sources SET state=CASE WHEN state IN ('ready','partial') THEN state ELSE 'failed' END
            WHERE owner_id=$1 AND document_id=$2
        """, row["owner_id"], row["document_id"])

    async def fail_job(self, lease: JobLease, error_code: str, retryable: bool,
                       coverage: CoverageReport | None = None) -> bool:
        _code(error_code)
        async with self._connection() as connection, connection.transaction():
            row = await self._locked_job(connection, lease)
            if row is None:
                return False
            retry = retryable and row["attempt"] < self._max_attempts
            await connection.execute("""
                UPDATE rag_v2_jobs SET state=$2,error_code=$3,token=NULL,lease_until=NULL,
                    available_at=clock_timestamp()+$4*interval '1 second' WHERE job_id=$1
            """, row["job_id"], "retry" if retry else "failed", error_code,
                self._backoff * 2 ** (row["attempt"] - 1))
            await self._failure_state(connection, row, coverage)
            return True

    async def publish(self, lease: JobLease, payload: IndexPayload) -> PublishResult:
        payload = IndexPayload.model_validate(payload.model_dump())
        if payload.parsed.owner_id != lease.job.owner_id:
            raise PermissionError("Index owner differs from job")
        if payload.parsed.source != lease.job.source:
            raise ValueError("Index source differs from job")
        try:
            async with self._connection() as connection, connection.transaction():
                row = await self._locked_job(connection, lease)
                if row is None:
                    return PublishResult(accepted=False, state="failed", reason="stale_lease")
                meta = VersionMetadata.model_validate_json(row["metadata"])
                for embedding in payload.embeddings:
                    if (embedding.model_id, embedding.revision, embedding.dimension) != (
                        meta.embedding_model, meta.embedding_revision, meta.embedding_dimension,
                    ):
                        raise ValueError("Index embedding space differs from version metadata")
                    if embedding.error_code:
                        _code(embedding.error_code)
                # Retries may replace embedding outcomes, never immutable original/chunk lineage.
                fingerprint = hashlib.sha256(json.dumps(
                    {"parsed": payload.parsed.model_dump(mode="json"),
                     "chunks": [chunk.model_dump(mode="json") for chunk in payload.chunks]},
                    sort_keys=True, separators=(",", ":"), ensure_ascii=False,
                ).encode()).hexdigest()
                if row["index_sha256"] is not None and row["index_sha256"] != fingerprint:
                    raise IndexConflict("Immutable index lineage collision")
                key = (row["owner_id"], row["notebook_id"], row["document_id"], row["source_version"])
                if row["index_sha256"] is None:
                    for block in payload.parsed.blocks:
                        await connection.execute("""
                            INSERT INTO rag_v2_blocks(owner_id,notebook_id,document_id,source_version,block_id,data)
                            VALUES($1,$2,$3,$4,$5,$6::jsonb)
                        """, *key, block.block_id, block.model_dump_json())
                    for chunk in payload.chunks:
                        await connection.execute("""
                            INSERT INTO rag_v2_chunks(owner_id,notebook_id,document_id,source_version,chunk_id,
                                parent_id,kind,retrieval_text,token_count) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
                        """, *key, chunk.chunk_id, chunk.parent_id, chunk.kind,
                            chunk.retrieval_text, chunk.token_count)
                        for position, span in enumerate(chunk.spans):
                            await connection.execute("""
                                INSERT INTO rag_v2_spans(owner_id,notebook_id,document_id,source_version,
                                    chunk_id,position,block_id,raw_length,char_start,char_end)
                                SELECT $1,$2,$3,$4,$5,$6,$7,raw_length,$8,$9 FROM rag_v2_blocks
                                WHERE owner_id=$1 AND notebook_id=$2 AND document_id=$3 AND source_version=$4
                                  AND block_id=$7
                            """, *key, chunk.chunk_id, position, span.block_id, span.char_start, span.char_end)
                for embedding in payload.embeddings:
                    await connection.execute("""
                        INSERT INTO rag_v2_embeddings(owner_id,notebook_id,document_id,source_version,
                            chunk_id,model_id,revision,dimension,embedding,error_code)
                        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
                        ON CONFLICT(owner_id,notebook_id,document_id,source_version,chunk_id)
                        DO UPDATE SET embedding=EXCLUDED.embedding,error_code=EXCLUDED.error_code
                    """, *key, embedding.chunk_id, embedding.model_id, embedding.revision or "",
                        embedding.dimension, list(embedding.vector) if embedding.vector is not None else None,
                        embedding.error_code)
                missing = any(embedding.vector is None for embedding in payload.embeddings)
                coverage = payload.parsed.coverage
                state = "partial" if missing or coverage.unsupported_units or coverage.limitations else "ready"
                await connection.execute("""
                    UPDATE rag_v2_versions SET state=$5,coverage=$6::jsonb,index_sha256=$7
                    WHERE owner_id=$1 AND notebook_id=$2 AND document_id=$3 AND source_version=$4
                """, *key, state, coverage.model_dump_json(), fingerprint)
                source = await connection.fetchrow("""
                    UPDATE rag_v2_sources SET
                        active_version=CASE WHEN $3='ready' OR state<>'ready' THEN $4 ELSE active_version END,
                        state=CASE WHEN $3='ready' OR state<>'ready' THEN $3 ELSE state END
                    WHERE owner_id=$1 AND document_id=$2 RETURNING active_version
                """, key[0], key[2], state, key[3])
                retry = missing and row["attempt"] < self._max_attempts
                completed = await connection.fetchval("""
                    UPDATE rag_v2_jobs SET state=$2,token=NULL,lease_until=NULL,
                        error_code=$3,available_at=clock_timestamp()+$4*interval '1 second'
                    WHERE job_id=$1 AND lease_until>clock_timestamp() RETURNING true
                """, row["job_id"], "retry" if retry else "complete",
                    "embedding_failed" if missing else None, self._backoff * 2 ** (row["attempt"] - 1))
                if not completed:
                    raise _ExpiredLease
                return PublishResult(accepted=True, state=state, active_version=source["active_version"])
        except _ExpiredLease:
            return PublishResult(accepted=False, state="failed", reason="stale_lease")

    async def list_sources(self, owner_id: str, notebook_id: str | None = None) -> tuple[SourceInfo, ...]:
        if notebook_id is not None:
            await self.ensure_notebook(owner_id, notebook_id)
        async with self._connection() as connection:
            rows = await connection.fetch("""
                SELECT s.*,v.metadata,v.storage_ref,v.coverage,
                  (SELECT count(*) FROM rag_v2_chunks c WHERE
                    (c.owner_id,c.notebook_id,c.document_id,c.source_version)=
                    (s.owner_id,s.notebook_id,s.document_id,coalesce(s.active_version,s.desired_version))
                    AND c.kind='child') AS chunk_count
                FROM rag_v2_sources s JOIN rag_v2_versions v ON
                  (v.owner_id,v.notebook_id,v.document_id,v.source_version)=
                  (s.owner_id,s.notebook_id,s.document_id,coalesce(s.active_version,s.desired_version))
                WHERE s.owner_id=$1 AND ($2::text IS NULL OR s.notebook_id=$2) AND s.deleted_at IS NULL
                ORDER BY s.created_at,s.document_id
            """, owner_id, notebook_id)
        return tuple(SourceInfo(
            document_id=row["document_id"], owner_id=row["owner_id"], notebook_id=row["notebook_id"],
            state=row["state"], active_version=row["active_version"], desired_version=row["desired_version"],
            metadata=VersionMetadata.model_validate_json(row["metadata"]), storage_ref=row["storage_ref"],
            created_at=row["created_at"], chunk_count=row["chunk_count"],
            coverage=CoverageReport.model_validate_json(row["coverage"]) if row["coverage"] else None,
        ) for row in rows)

    async def get_source(self, owner_id: str, document_id: str) -> SourceInfo | None:
        return next((source for source in await self.list_sources(owner_id)
                     if source.document_id == document_id), None)

    async def tombstone_source(self, owner_id: str, document_id: str) -> None:
        async with self._connection() as connection, connection.transaction():
            source = await connection.fetchrow("""
                SELECT * FROM rag_v2_sources WHERE owner_id=$1 AND document_id=$2 FOR UPDATE
            """, owner_id, document_id)
            if source is None or source["deleted_at"]:
                raise LookupError("Source not found")
            await connection.execute("""
                UPDATE rag_v2_sources SET state='deleted',deleted_at=clock_timestamp()
                WHERE owner_id=$1 AND document_id=$2
            """, owner_id, document_id)
            await connection.execute("""
                UPDATE rag_v2_jobs SET state='cancelled',token=NULL,lease_until=NULL
                WHERE owner_id=$1 AND document_id=$2
            """, owner_id, document_id)
            await connection.execute("""
                INSERT INTO rag_v2_cleanup(owner_id,notebook_id,document_id,source_version,storage_ref)
                SELECT owner_id,notebook_id,document_id,source_version,storage_ref FROM rag_v2_versions
                WHERE owner_id=$1 AND document_id=$2 ON CONFLICT DO NOTHING
            """, owner_id, document_id)
            await connection.execute("DELETE FROM rag_v2_chunks WHERE owner_id=$1 AND document_id=$2",
                                     owner_id, document_id)
            await connection.execute("DELETE FROM rag_v2_blocks WHERE owner_id=$1 AND document_id=$2",
                                     owner_id, document_id)

    async def cleanup_refs(self, limit: int = 20) -> tuple[CleanupRef, ...]:
        self._limit(limit)
        async with self._connection() as connection:
            rows = await connection.fetch("""
                SELECT c.* FROM rag_v2_cleanup c JOIN rag_v2_sources s USING(owner_id,notebook_id,document_id)
                WHERE s.deleted_at IS NOT NULL ORDER BY c.owner_id,c.document_id,c.source_version LIMIT $1
            """, limit)
        return tuple(CleanupRef(owner_id=row["owner_id"], source=_source(row),
                                storage_ref=row["storage_ref"]) for row in rows)

    async def ack_cleanup(self, ref: CleanupRef) -> bool:
        async with self._connection() as connection:
            return bool(await connection.fetchval("""
                DELETE FROM rag_v2_cleanup c USING rag_v2_sources s
                WHERE (s.owner_id,s.notebook_id,s.document_id)=(c.owner_id,c.notebook_id,c.document_id)
                  AND s.deleted_at IS NOT NULL AND c.owner_id=$1 AND c.document_id=$2
                  AND c.source_version=$3 AND c.storage_ref=$4 RETURNING true
            """, ref.owner_id, ref.source.document_id, ref.source.source_version, ref.storage_ref))

    async def resolve_scope(self, owner_id: str, notebook_id: str | None,
                            document_ids: list[str] | None, thread_id: str | None = None) -> Scope:
        notebook_id = await self.ensure_notebook(owner_id, notebook_id)
        async with self._connection() as connection:
            rows = await connection.fetch("""
                SELECT document_id,active_version AS source_version FROM rag_v2_sources
                WHERE owner_id=$1 AND notebook_id=$2 AND deleted_at IS NULL AND active_version IS NOT NULL
                  AND ($3::text[] IS NULL OR document_id=ANY($3)) ORDER BY document_id
            """, owner_id, notebook_id, document_ids)
        if document_ids is not None and set(document_ids) != {row["document_id"] for row in rows}:
            raise LookupError("Selected source unavailable in notebook")
        return Scope(user_id=owner_id, notebook_id=notebook_id, thread_id=thread_id,
                     sources=tuple(_source(row) for row in rows))

    @staticmethod
    def _scope_args(scope: Scope):
        return (scope.user_id, scope.notebook_id,
                [source.document_id for source in scope.sources],
                [source.source_version for source in scope.sources])

    @staticmethod
    def _limit(k: int):
        if not isinstance(k, int) or k < 1 or k > 1000:
            raise ValueError("Limit must be between 1 and 1000")

    async def search_dense(self, scope: Scope, vector: QueryEmbedding, k: int) -> tuple[Candidate, ...]:
        self._limit(k)
        vector = QueryEmbedding.model_validate(vector.model_dump())
        async with self._connection() as connection, connection.transaction(isolation="repeatable_read"):
            # Check the selected active versions, including versions with failed embeddings.
            mismatch = await connection.fetchval("""
                SELECT EXISTS(SELECT 1 FROM rag_v2_versions c
            """ + _SCOPE + """
                AND (c.model_id,c.revision,c.dimension)<>($5,$6,$7))
            """, *self._scope_args(scope), vector.model_id, vector.revision or "", vector.dimension)
            if mismatch:
                raise ValueError("Selected sources use an incompatible embedding space")
            rows = await connection.fetch("""
                SELECT c.*, """ + _SPANS + """, 1-(e.embedding <=> $8::vector(768)) AS score
                FROM rag_v2_chunks c JOIN rag_v2_embeddings e
                  USING(owner_id,notebook_id,document_id,source_version,chunk_id)
            """ + _SCOPE + """
                AND c.kind='child' AND e.embedding IS NOT NULL
                AND (e.model_id,e.revision,e.dimension)=($5,$6,$7)
                ORDER BY e.embedding <=> $8::vector(768),c.document_id,c.chunk_id LIMIT $9
            """, *self._scope_args(scope), vector.model_id, vector.revision or "", vector.dimension,
                list(vector.vector), k)
        return tuple(Candidate(chunk_id=row["chunk_id"], source=_source(row), spans=_spans(row),
                               dense_score=row["score"], dense_rank=rank)
                     for rank, row in enumerate(rows, 1))

    async def search_lexical(self, scope: Scope, query: str, k: int) -> tuple[Candidate, ...]:
        """PostgreSQL FTS; symbol-only empty tsqueries use literal substring score 1."""
        self._limit(k)
        if not query.strip():
            return ()
        async with self._connection() as connection:
            rows = await connection.fetch("""
                WITH q AS (SELECT plainto_tsquery('english',$5) AS term)
                SELECT c.*, """ + _SPANS + """,
                    CASE WHEN numnode(q.term)=0 THEN 1.0 ELSE ts_rank_cd(c.search_vector,q.term) END AS score
                FROM rag_v2_chunks c CROSS JOIN q
            """ + _SCOPE + """
                AND c.kind='child' AND
                  ((numnode(q.term)>0 AND c.search_vector @@ q.term)
                    OR (numnode(q.term)=0 AND strpos(c.retrieval_text,$5)>0))
                ORDER BY score DESC,c.document_id,c.chunk_id LIMIT $6
            """, *self._scope_args(scope), query, k)
        return tuple(Candidate(chunk_id=row["chunk_id"], source=_source(row), spans=_spans(row),
                               lexical_score=row["score"], lexical_rank=rank)
                     for rank, row in enumerate(rows, 1))

    async def fetch_blocks(self, scope: Scope, block_ids: list[str]) -> tuple[SourceBlock, ...]:
        async with self._connection() as connection:
            rows = await connection.fetch("""
                SELECT c.data FROM rag_v2_blocks c
            """ + _SCOPE + " AND c.block_id=ANY($5::text[]) ORDER BY c.document_id,c.block_id",
                *self._scope_args(scope), block_ids)
        return tuple(SourceBlock.model_validate_json(row["data"]) for row in rows)

    async def fetch_source_blocks(self, scope: Scope, document_id: str) -> tuple[SourceBlock, ...]:
        """All active-version original blocks for one scoped document, reading order."""
        async with self._connection() as connection:
            rows = await connection.fetch("""
                SELECT c.data FROM rag_v2_blocks c
            """ + _SCOPE + """ AND c.document_id=$5
                ORDER BY (c.data->>'order')::int,c.block_id
            """, *self._scope_args(scope), document_id)
        return tuple(SourceBlock.model_validate_json(row["data"]) for row in rows)

    async def fetch_chunks(self, scope: Scope, chunk_ids: list[str]) -> tuple[IndexedChunk, ...]:
        async with self._connection() as connection:
            rows = await connection.fetch("""
                SELECT c.*, """ + _SPANS + """ FROM rag_v2_chunks c
            """ + _SCOPE + " AND c.chunk_id=ANY($5::text[]) ORDER BY c.document_id,c.chunk_id",
                *self._scope_args(scope), chunk_ids)
        return tuple(_chunk(row) for row in rows)
