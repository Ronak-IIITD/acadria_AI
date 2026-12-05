"""Explicit additive V2 migrations; importing storage never runs DDL."""

import argparse
import asyncio
import hashlib
from contextlib import asynccontextmanager
from pathlib import Path

import asyncpg

from .errors import IndexConflict, StorageUnavailable


_MIGRATIONS = Path(__file__).resolve().parents[2] / "migrations"
_LOCK = 724176203115
_TABLES = (
    "rag_v2_sources", "rag_v2_jobs", "rag_v2_versions", "rag_v2_chunks",
    "rag_v2_embeddings", "rag_v2_spans", "rag_v2_blocks", "rag_v2_cleanup", "rag_v2_notebooks",
)


@asynccontextmanager
async def _connection(dsn):
    if not dsn:
        raise ValueError("Explicit V2 database DSN is required")
    connection = None
    try:
        connection = await asyncpg.connect(dsn, timeout=30, command_timeout=30)
        yield connection
    except asyncpg.IntegrityConstraintViolationError:
        raise IndexConflict("V2 schema integrity conflict") from None
    except (asyncpg.PostgresError, asyncpg.InterfaceError, OSError, TimeoutError):
        raise StorageUnavailable("V2 schema database operation failed") from None
    finally:
        if connection is not None:
            await connection.close()


async def apply_migrations(dsn: str) -> None:
    async with _connection(dsn) as connection, connection.transaction():
        await connection.execute("SELECT pg_advisory_xact_lock($1)", _LOCK)
        await connection.execute("""
            CREATE TABLE IF NOT EXISTS rag_v2_schema_migrations (
                version text PRIMARY KEY,
                sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
                applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
            )
        """)
        scripts = {path.name: path.read_bytes()
                   for path in sorted(_MIGRATIONS.glob("[0-9]*_rag_v2.sql"))}
        applied = await connection.fetch("SELECT version,sha256 FROM rag_v2_schema_migrations")
        for row in applied:
            sql = scripts.get(row["version"])
            if sql is None or hashlib.sha256(sql).hexdigest() != row["sha256"]:
                raise ValueError("Migration checksum mismatch")
        for version, sql in scripts.items():
            if not any(row["version"] == version for row in applied):
                await connection.execute(sql.decode("utf-8"))
                await connection.execute(
                    "INSERT INTO rag_v2_schema_migrations(version,sha256) VALUES($1,$2)",
                    version, hashlib.sha256(sql).hexdigest(),
                )


async def rollback_empty(dsn: str) -> None:
    """Test/development rollback only. Feature rollback keeps schema and data."""
    async with _connection(dsn) as connection, connection.transaction():
        await connection.execute("SELECT pg_advisory_xact_lock($1)", _LOCK)
        if not await connection.fetchval("SELECT to_regclass('rag_v2_schema_migrations')"):
            return
        # Block concurrent writers between the emptiness check and DROP.
        await connection.execute("LOCK TABLE " + ", ".join(_TABLES) + " IN ACCESS EXCLUSIVE MODE")
        for table in _TABLES:
            if await connection.fetchval(f"SELECT EXISTS(SELECT 1 FROM {table})"):
                raise ValueError("Refusing rollback of nonempty V2 schema")
        # Drop the mutually-referencing tables together, without CASCADE into other schemas.
        await connection.execute("DROP TABLE " + ", ".join(_TABLES))
        await connection.execute("DROP TABLE rag_v2_schema_migrations")


if __name__ == "__main__":
    import os

    parser = argparse.ArgumentParser(
        description=__doc__ + " Set RAG_V2_DATABASE_URL in the environment to keep credentials out of process listings.",
    )
    parser.add_argument("--dsn", help="Explicit DSN for password-free local tests; defaults to RAG_V2_DATABASE_URL")
    parser.add_argument("--rollback-empty", action="store_true")
    args = parser.parse_args()
    dsn = args.dsn or os.environ.get("RAG_V2_DATABASE_URL")
    if not dsn:
        parser.error("Set RAG_V2_DATABASE_URL or supply --dsn for password-free local tests")
    asyncio.run((rollback_empty if args.rollback_empty else apply_migrations)(dsn))
