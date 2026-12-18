# Acadira database MCP

Google's official [MCP Toolbox for Databases](https://github.com/googleapis/mcp-toolbox)
is configured in [opencode.json](../opencode.json). This is a developer tool,
not a new application dependency or a replacement for the existing storage.

## Architecture and scope

| Component | Persistence / driver | Development state |
| --- | --- | --- |
| Default/legacy RAG | Local JSON and original-upload files; no ORM | Remains unchanged |
| PDF highlights | Convex SDK, `convex/schema.ts`, Clerk identity; `by_user_document` index | Local frontend override exists; remote environments are not authorized here |
| Optional legacy SQL RAG | PostgreSQL + pgvector, asyncpg; selected by `DATABASE_URL` | Not enabled; its runtime DDL is not invoked |
| Optional RAG V2 | PostgreSQL + pgvector, asyncpg 0.32.0, pgvector Python 0.5.1 | Default-off; explicit checksum-ledger SQL migrations |
| Toolbox inspection DB | New native PostgreSQL 16 cluster, `acadira_dev`, loopback port 55439 | Created separately at the user's request; empty application tables |

No application SQLite, MySQL, MongoDB, Redis, Qdrant, SQLAlchemy, Prisma, or Alembic
integration was found. SQLite appears in a test guard. Google Toolbox has no
native Convex or JSON-store connector in the verified release. Do not inspect
Convex's internal files as though they were a supported SQL database.

Initially neither `DATABASE_URL` nor `RAG_V2_DATABASE_URL` was configured. The user
then explicitly requested creation of a development database. Setup applies the
existing V2 migration **only to a new, isolated empty database**, including its
migration ledger. It does not enable V2, change any application's environment,
import existing JSON/Convex records, or touch existing PostgreSQL clusters.

## Reproduce on Linux amd64

Prerequisites: Python 3.11+, PostgreSQL 16 binaries at
`/usr/lib/postgresql/16/bin`, the matching
[pgvector extension](https://github.com/pgvector/pgvector#installation), and the
normal [backend virtual environment](CORE_WORKFLOW.md#local-setup) at `.venv/`.
All were already installed on the verified machine. No Docker, root permission,
cloud account, paid service, npm package changes, or Toolbox SDK is required.

From the **repository root** (`acadria_AI/`, not its parent):

```sh
python3 .toolbox/manage.py setup
python3 .toolbox/verify.py
opencode mcp list
opencode
```

`setup` reuses an official cached binary when its checksum matches; otherwise it
downloads the pinned official release over HTTPS and verifies the SHA-256 before
execution. It generates a random inspector password directly into an ignored,
mode-0600 local file, initializes the isolated cluster, and runs the checked-in
migration using local peer-authenticated administration. It refuses to overwrite
an existing/partial setup. A completed setup can be rerun without reinitializing
or reapplying migrations.

Toolbox is pinned to **1.20.0**, Linux amd64 SHA-256:

```text
b4bd7d2499822ad0274dc1d5a5a69c9230c870885e2501ed5670d76bdb76e1a9
```

Source: [official v1.20.0 release](https://github.com/googleapis/mcp-toolbox/releases/tag/v1.20.0).
The database engine is PostgreSQL major 16; verified locally as 16.15 with pgvector
0.6.0. Install supported security updates normally; do not freeze vulnerable OS
packages. Other OS/architectures require an explicitly reviewed bootstrap update.

### Subsequent sessions and shutdown

After a reboot or explicit database stop:

```sh
python3 .toolbox/manage.py start
python3 .toolbox/verify.py
opencode
```

OpenCode starts Toolbox over stdio automatically. No HTTP MCP endpoint or public
listener is created. The database itself listens only on IPv4 loopback and has
SCRAM password authentication; its private Unix socket uses peer authentication
for the local operating-system owner. Stop only this project's cluster with:

```sh
python3 .toolbox/manage.py stop
```

No system service/autostart entry is installed. Start the database before opening
OpenCode; if it was unavailable when OpenCode connected, reconnect Toolbox from
`/mcps`. OpenCode configuration reloads live (`/reload` if necessary); after
editing `tools.yaml` or the launcher, reconnect Toolbox in `/mcps` because Toolbox
dynamic tool reload is deliberately disabled.

Ask an agent: “Use Toolbox to inspect `rag_v2_sources` constraints and indexes,”
or “Explain the owner/document source lookup using synthetic identifiers.”

### Connect your own local development database

Do **not** run `setup` against an existing database. Instead:

```sh
python3 .toolbox/manage.py install
cp .toolbox/env.example .toolbox/.env
chmod 600 .toolbox/.env
```

Privately populate the file with these **literal, unquoted** values:

| Variable | Required value |
| --- | --- |
| `ACADIRA_TOOLBOX_ENVIRONMENT` | `development` |
| `ACADIRA_TOOLBOX_HOST` | `127.0.0.1`, `::1`, or `localhost` |
| `ACADIRA_TOOLBOX_PORT` | Your local development PostgreSQL port |
| `ACADIRA_TOOLBOX_DATABASE` | Your approved application development database, never a system database |
| `ACADIRA_TOOLBOX_USER` | Existing restricted, non-owner read-only role |
| `ACADIRA_TOOLBOX_PASSWORD` | Its password; never share it in chat or terminal output |

Use the safe private-file creation pattern `umask 077` before copying/editing;
never overwrite the generated connection file without first preserving it
privately. Shell expansion, `export`, quoted strings and multiline values are not
supported. Symlinked, foreign-owned, group/world-accessible, incomplete, remote,
and non-development connection files are refused. No automatic application DSN
reuse or remote/production fallback occurs.

Your DBA must authorize the account and any grants. The startup preflight refuses
superusers, elevated flags, memberships, public-schema write/column/sequence
privileges, database CREATE/TEMP, schema CREATE, and executable public SECURITY
DEFINER functions. Require CONNECT, public-schema USAGE, and SELECT only on
approved application tables. Future tables are not automatically granted SELECT.
This toolset expects Acadira's V2 schema for its curated lookup plan; it does not
apply migrations to custom databases. Run `python3 .toolbox/verify.py` after changes.
`start`/`stop` manage only the bootstrap-owned cluster, not a custom connection.

## Exposed tools

Only these nine custom tools are registered:

- `database-health`: connection/session state, version, size, aggregate DB counters.
- `list-schemas`: accessible non-system schema names.
- `list-tables`: public table metadata, approximate row counts, sizes and RLS flags.
- `inspect-columns`: column types, nullability, identity/generated state.
- `inspect-constraints`: primary/unique/check/foreign-key definitions and deferral.
- `inspect-indexes`: definitions, sizes and usage counters.
- `table-statistics`: aggregate scans, estimated live/dead tuples, vacuum/analyze times.
- `explain-source-lookup`: fixed, bounded, owner/document-scoped `EXPLAIN`, not ANALYZE.
- `inspect-access`: the current role's flags and effective write privileges.

All SQL is fixed; arguments use `$1`/`$2` bindings. There is no unrestricted SQL,
SQL templating, query text/activity dump, row-content reader, mutation, DDL,
migration, user management or cloud administration tool. Catalog listings are
bounded. Every tool advertises `readOnlyHint: true`, `destructiveHint: false`.
Those hints are descriptive, **not** security enforcement.

Plain PostgreSQL's v1.20.0 Toolbox source does not implement the cloud-specific
immutable `readOnly` property. Enforcement here is PostgreSQL role ACLs, no
ownership/memberships, and the fixed tool catalog. `default_transaction_read_only`
is additional protection, not an immutable lock; direct-write denial was tested
even after turning that setting off. Connections are bounded (three pooled),
with five-second statement/connect and one-second lock timeouts.

The inspector has SELECT on the new development tables, so it is not tenant-level
authorization. MCP deliberately exposes no record-content reader. The initial
database is empty; do not copy private user data here or treat its role as a
replacement for Clerk/owner isolation. The OS owner remains a local administrator.

## Files and preservation

Reproducible files: `opencode.json`, `.toolbox/manage.py`, `.toolbox/tools.yaml`,
`.toolbox/env.example`, `.toolbox/verify.py`, and launcher tests in
`backend/tests/test_toolbox_setup.py`. Agent guidance is appended to `AGENTS.md`.

Ignored local-only files: `.toolbox/.env`, `.toolbox/bin/`, `.toolbox/runtime/`
(database, private socket, logs, ownership marker, verification evidence), and
Python bytecode. Do not commit or share them. No credentials are embedded in
OpenCode JSON/YAML, command arguments, report output, or application files.
Toolbox receives only its connection variables and minimal process environment;
AI-provider keys and telemetry configuration are not inherited.

The project overrides the existing global `toolbox` server **only here**, replacing
its unrelated broad PostgreSQL tools with the curated Acadira tools. Global
configuration, other MCP servers, skills, provider settings, app environment files,
package manifests/lockfiles, and the JSON/Convex workflow remain unchanged.

## Verification

Executed on 2026-12-11 with OpenCode 2.5.1:

| Check | Actual result |
| --- | --- |
| Official binary SHA-256 | Matched the pinned release |
| MCP initialize over stdio | Protocol 2025-11-25, Toolbox 1.20.0 |
| OpenCode registration | `toolbox connected`; tools available and called from this session |
| Development connection | PostgreSQL 16.15, pgvector 0.6.0, `acadira_inspector`, read-only on |
| Schemas/tables | `public`; 9 application tables + migration ledger |
| Columns/constraints/relationships/indexes | Inspected source columns/FKs and chunk GIN/BTREE indexes |
| Safe queries and diagnostics | All 9 curated tools called successfully after fixing a privilege-check query |
| Query plan | `rag_v2_sources_pkey` index scan, no query execution |
| Bound-value SQL injection probe | Returned no rows for column/constraint/index inspection |
| Generic SQL and write tool names | Rejected: not registered |
| Direct zero-row INSERT, read-only enabled | Rejected, SQLSTATE `25006` |
| Same probe after disabling session read-only | Rejected by ACLs, SQLSTATE `42501` |
| Secret safety | Ignored local credentials, mode 0600; private cluster mode 0700 |
| Launcher safety tests | 11 passed; a deliberate production-guard mutation was caught and restored |
| Backend regression suite | 543 passed, 19 guarded application DB tests skipped |
| Frontend regression suite | 254 passed across 29 files |
| TypeScript / production frontend build | Both passed; existing dependency/deprecation warnings remain |
| Database lifecycle / repeat setup | Stop/start, MCP reconnect, and non-destructive repeat setup passed |
| Preservation checks | Global config, app envs, package files and both JSON stores unchanged by SHA-256 |

`opencode mcp list` reported all 13 existing server registrations connected:
arxiv, ast-grep, augment-context-engine, codebase-memory, context7, debugmcp,
deepwiki, mgrep, openai-docs, qdrant, rea, semgrep, and the project-local toolbox.
“Connected” for Augment is transport status, not a successful retrieval: its
retrieval request returned HTTP 402.

The write probes have an always-false SELECT predicate and cannot insert any rows,
even if misconfigured. They never modify existing records or issue destructive DDL.
The live self-check saves **secret-free** protocol/tool evidence to the ignored
`.toolbox/runtime/verification.json`.

Augment Context Engine was invoked but returned HTTP 402; architecture discovery
used local source inspection instead. Existing remote Convex deployments,
production, AI providers, real user records and production performance were not
tested. An empty-development-database plan is not a performance benchmark.

Official references: [Toolbox source](https://mcp-toolbox.dev/integrations/postgres/source/),
[custom SQL tools](https://mcp-toolbox.dev/integrations/postgres/tools/postgres-sql/),
[OpenCode MCP configuration](https://opencode.ai/docs/mcp-servers).
