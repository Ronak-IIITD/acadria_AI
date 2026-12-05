"""Real DB tests require an explicit, guarded disposable PostgreSQL instance."""

import asyncio
import os
from urllib.parse import urlsplit, urlunsplit
from uuid import uuid4

import pytest


@pytest.fixture
def rag_v2_dsn():
    dsn = os.environ.get("RAG_V2_TEST_DATABASE_URL")
    run_id = os.environ.get("RAG_V2_TEST_RUN_ID")
    if not dsn or not run_id:
        pytest.skip("Set RAG_V2_TEST_DATABASE_URL and RAG_V2_TEST_RUN_ID for guarded real DB tests")
    import asyncpg

    name = "acadira_rag_test_" + uuid4().hex

    async def create():
        root = await asyncpg.connect(dsn)
        try:
            try:
                guarded = await root.fetchval(
                    "SELECT EXISTS(SELECT 1 FROM acadira_test_guard WHERE run_id=$1)", run_id,
                )
            except asyncpg.PostgresError:
                pytest.fail("Disposable database guard is missing or invalid; no DDL performed")
            if not guarded:
                pytest.fail("Disposable database run ID does not match; no DDL performed")
            # name is generated here, never taken from a caller or shared database name.
            await root.execute(f'CREATE DATABASE "{name}"')
        finally:
            await root.close()

    asyncio.run(create())
    parts = urlsplit(dsn)
    isolated = urlunsplit(parts._replace(path="/" + name))
    try:
        yield isolated
    finally:
        async def drop():
            root = await asyncpg.connect(dsn)
            try:
                await root.execute(f'DROP DATABASE "{name}"')
            finally:
                await root.close()
        asyncio.run(drop())
