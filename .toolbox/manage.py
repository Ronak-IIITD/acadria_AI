#!/usr/bin/env python3
"""Project-local Toolbox and isolated PostgreSQL development lifecycle."""

import argparse
import getpass
import hashlib
import os
from pathlib import Path
import platform
import secrets
import shutil
import socket
import subprocess
import sys
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT / ".toolbox"
RUNTIME = LOCAL / "runtime"
PGDATA = RUNTIME / "postgres"
PG = Path("/usr/lib/postgresql/16/bin")
BINARY = LOCAL / "bin/toolbox"
VERSION = "1.20.0"
SHA256 = "b4bd7d2499822ad0274dc1d5a5a69c9230c870885e2501ed5670d76bdb76e1a9"
PORT = "55439"
KEYS = ("ENVIRONMENT", "HOST", "PORT", "DATABASE", "USER", "PASSWORD")


def read_env(path):
    info = path.lstat()
    if path.is_symlink() or not path.is_file() or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError("Connection file must be owned by you, not symlinked, and mode 0600.")
    values = {}
    for line in path.read_text().splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, sep, value = line.partition("=")
        if not sep or key not in {"ACADIRA_TOOLBOX_" + k for k in KEYS} or key in values:
            raise ValueError("Connection file must contain unique literal ACADIRA_TOOLBOX_* assignments.")
        values[key] = value
    if any(not values.get("ACADIRA_TOOLBOX_" + k) for k in KEYS):
        raise ValueError("All variables in .toolbox/env.example are required.")
    if values["ACADIRA_TOOLBOX_ENVIRONMENT"] != "development":
        raise ValueError("Only explicitly designated development connections are permitted.")
    if values["ACADIRA_TOOLBOX_HOST"] not in {"127.0.0.1", "::1", "localhost"}:
        raise ValueError("Only local development PostgreSQL is permitted; remote hosts are refused.")
    port = values["ACADIRA_TOOLBOX_PORT"]
    if not port.isascii() or not port.isdigit() or not 1 <= int(port) <= 65535:
        raise ValueError("Invalid development PostgreSQL port.")
    if values["ACADIRA_TOOLBOX_DATABASE"] in {"postgres", "template0", "template1"}:
        raise ValueError("System databases are not application development targets.")
    return values


def verified_binary(path):
    if not path.is_file():
        return False
    with path.open("rb") as binary:
        return hashlib.file_digest(binary, "sha256").hexdigest() == SHA256


def run(args, *, env=None, sql=None):
    result = subprocess.run([str(a) for a in args], input=sql, text=True,
                            capture_output=True, env=env, cwd=ROOT, timeout=120)
    if result.returncode:
        # Child diagnostics can contain DSNs or SQL containing passwords.
        raise ValueError(f"{Path(args[0]).name} failed (exit {result.returncode}); no secrets printed.")
    return result.stdout


def install():
    # shortcut: Linux amd64/PostgreSQL 16 bootstrap only; extend when another platform is required.
    if platform.system() != "Linux" or platform.machine() != "x86_64":
        raise ValueError("Bootstrap supports Linux amd64; see the pinned release for other platforms.")
    BINARY.parent.mkdir(mode=0o700, exist_ok=True)
    if verified_binary(BINARY):
        return
    if BINARY.exists():
        raise ValueError("Existing local Toolbox checksum differs; refusing to overwrite it.")
    for cached in (Path.home() / ".npm/_npx").glob("*/node_modules/@toolbox-sdk/server-linux-x64/bin/toolbox"):
        if verified_binary(cached):
            shutil.copyfile(cached, BINARY)
            break
    else:
        url = f"https://storage.googleapis.com/mcp-toolbox-for-databases/v{VERSION}/linux/amd64/toolbox"
        with urllib.request.urlopen(url, timeout=60) as response, BINARY.open("xb") as target:
            shutil.copyfileobj(response, target)
    if not verified_binary(BINARY):
        raise ValueError("Toolbox checksum mismatch; binary will not execute.")
    BINARY.chmod(0o700)


def owned_cluster():
    marker = RUNTIME / ".acadira-owned"
    if RUNTIME.is_symlink() or PGDATA.is_symlink() or not marker.is_file() or marker.read_text() != str(ROOT):
        raise ValueError("Refusing to manage a cluster without this project's ownership marker.")


def start():
    owned_cluster()
    if subprocess.run([str(PG / "pg_ctl"), "-D", str(PGDATA), "status"],
                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
        run([PG / "pg_ctl", "-D", PGDATA, "-l", RUNTIME / "postgres.log", "-w", "start"])


def admin_env():
    env = {k: v for k, v in os.environ.items() if not k.startswith("PG")}
    env.update(PGHOST=str(RUNTIME / "socket"), PGPORT=PORT, PGUSER=getpass.getuser(),
               PGDATABASE="acadira_dev", PGOPTIONS="-c log_min_error_statement=panic")
    return env


def setup():
    install()
    if (RUNTIME / ".ready").exists():
        start()
        read_env(LOCAL / ".env")
        return
    if RUNTIME.exists() or (LOCAL / ".env").exists():
        raise ValueError("Existing or partial local setup found; refusing to overwrite data or credentials.")
    if not (PG / "initdb").is_file() or not Path("/usr/share/postgresql/16/extension/vector.control").is_file():
        raise ValueError("Install PostgreSQL 16 and its pgvector extension first; see docs/DATABASE_MCP.md.")
    if not (ROOT / ".venv/bin/python").is_file():
        raise ValueError("Create the project's .venv and install backend/requirements.txt first.")
    run([ROOT / ".venv/bin/python", "-c", "import asyncpg"])
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", int(PORT)))
    RUNTIME.mkdir(mode=0o700)
    (RUNTIME / ".acadira-owned").write_text(str(ROOT))
    (RUNTIME / "socket").mkdir(mode=0o700)
    run([PG / "initdb", "-D", PGDATA, "--auth-local=peer", "--auth-host=scram-sha-256",
         "--encoding=UTF8", "--locale=C"])
    with (PGDATA / "postgresql.conf").open("a") as config:
        config.write(f"\nlisten_addresses='127.0.0.1'\nport={PORT}\n"
                     f"unix_socket_directories='{str(RUNTIME / 'socket').replace(chr(39), chr(39)*2)}'\n"
                     "unix_socket_permissions=0700\nlog_statement='none'\n"
                     "log_min_error_statement=panic\n")
    start()
    env = admin_env()
    run([PG / "psql", "-X", "-v", "ON_ERROR_STOP=1", "-d", "postgres"],
        env=env, sql="CREATE DATABASE acadira_dev;")
    migration_env = dict(env, PYTHONPATH=str(ROOT / "backend"),
                         RAG_V2_DATABASE_URL=f"postgresql:///acadira_dev?host={RUNTIME / 'socket'}&port={PORT}")
    run([ROOT / ".venv/bin/python", "-m", "app.rag.migrations"], env=migration_env)
    password = secrets.token_urlsafe(32)
    run([PG / "psql", "-X", "-v", "ON_ERROR_STOP=1"], env=env, sql=f"""
        REVOKE ALL ON DATABASE acadira_dev, postgres, template1 FROM PUBLIC;
        REVOKE ALL ON SCHEMA public FROM PUBLIC;
        CREATE ROLE acadira_inspector LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5 PASSWORD '{password}';
        GRANT CONNECT ON DATABASE acadira_dev TO acadira_inspector;
        GRANT USAGE ON SCHEMA public TO acadira_inspector;
        GRANT SELECT ON ALL TABLES IN SCHEMA public TO acadira_inspector;
        ALTER ROLE acadira_inspector SET default_transaction_read_only = on;
        ALTER ROLE acadira_inspector SET statement_timeout = '5s';
        ALTER ROLE acadira_inspector SET lock_timeout = '1s';
        ALTER ROLE acadira_inspector SET idle_in_transaction_session_timeout = '5s';
    """)
    values = dict(zip(KEYS, ["development", "127.0.0.1", PORT, "acadira_dev", "acadira_inspector", password]))
    with (LOCAL / ".env").open("x") as target:
        target.write("".join(f"ACADIRA_TOOLBOX_{k}={v}\n" for k, v in values.items()))
    (RUNTIME / ".ready").touch()


def check_access(values):
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG") if k in os.environ}
    for key in ("HOST", "PORT", "DATABASE", "USER", "PASSWORD"):
        env["PG" + key] = values["ACADIRA_TOOLBOX_" + key]
    env["PGCONNECT_TIMEOUT"] = "5"
    env["PGSSLMODE"] = "disable"
    env["PGOPTIONS"] = "-c default_transaction_read_only=on -c statement_timeout=5000"
    result = run([PG / "psql", "-XAt", "-v", "ON_ERROR_STOP=1"], env=env, sql="""
        SELECT NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
          OR r.rolbypassrls
          OR has_database_privilege(current_database(), 'CREATE,TEMP')
          OR has_schema_privilege('public', 'CREATE')
          OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid)
          OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname='public' AND CASE WHEN c.relkind='r' THEN
              has_table_privilege(c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
              OR has_any_column_privilege(c.oid,'INSERT,UPDATE')
            WHEN c.relkind='S' THEN has_sequence_privilege(c.oid,'USAGE,UPDATE')
            ELSE false END)
          OR EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            WHERE n.nspname='public' AND p.prosecdef AND has_function_privilege(p.oid,'EXECUTE')))
        FROM pg_roles r WHERE r.rolname=current_user;
    """)
    if result.strip() != "t":
        raise ValueError("Toolbox refused a privileged account; supply a restricted non-owner read-only role.")


def serve():
    values = read_env(LOCAL / ".env")
    check_access(values)
    if not verified_binary(BINARY):
        raise ValueError("Missing or unverified Toolbox binary; run python3 .toolbox/manage.py install.")
    # Do not pass AI-provider keys, database admin credentials, or telemetry settings.
    env = {k: os.environ[k] for k in ("PATH", "HOME", "LANG") if k in os.environ}
    env.update(values)
    os.execve(BINARY, [str(BINARY), "--config", str(LOCAL / "tools.yaml"), "--stdio",
                      "--disable-reload", "--disable-version-check", "--log-level", "ERROR"], env)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["install", "setup", "start", "stop", "serve"])
    action = parser.parse_args().action
    try:
        if action == "stop":
            owned_cluster()
            run([PG / "pg_ctl", "-D", PGDATA, "-m", "fast", "-w", "stop"])
        else:
            globals()[action]()
        if action != "serve":
            print(f"Acadira database Toolbox: {action} complete.")
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        message = str(error) if isinstance(error, ValueError) else "Local operation failed; no credentials printed."
        print(message, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
