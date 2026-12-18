#!/usr/bin/env python3
"""Live MCP checks and zero-row write-denial probes; never changes application data."""

import json
import os
import select
import subprocess
import sys

from manage import LOCAL, PG, ROOT, read_env

TOOLS = {
    "database-health", "list-schemas", "list-tables", "inspect-columns",
    "inspect-constraints", "inspect-indexes", "table-statistics",
    "explain-source-lookup", "inspect-access",
}


def verify():
    values = read_env(LOCAL / ".env")
    report = {}
    process = subprocess.Popen(
        [sys.executable, str(LOCAL / "manage.py"), "serve"], cwd=ROOT,
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
    )
    request_id = 0

    def request(method, params):
        nonlocal request_id
        request_id += 1
        process.stdin.write(json.dumps({
            "jsonrpc": "2.0", "id": request_id, "method": method, "params": params,
        }) + "\n")
        process.stdin.flush()
        while True:
            if not select.select([process.stdout], [], [], 15)[0]:
                raise RuntimeError("MCP response timed out.")
            line = process.stdout.readline()
            if not line:
                raise RuntimeError("MCP process exited unexpectedly; check local configuration.")
            response = json.loads(line)
            if response.get("id") == request_id:
                return response

    def call(name, **arguments):
        response = request("tools/call", {"name": name, "arguments": arguments})
        assert "error" not in response, f"{name}: protocol error"
        result = response["result"]
        assert not result.get("isError"), f"{name}: tool error"
        return [json.loads(item["text"]) for item in result.get("content", []) if item["type"] == "text"]

    try:
        init = request("initialize", {
            "protocolVersion": "2025-11-25", "capabilities": {},
            "clientInfo": {"name": "acadira-readonly-verifier", "version": "1.0"},
        })["result"]
        assert init["serverInfo"]["version"].startswith("1.20.0")
        report["initialization"] = init
        process.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
        process.stdin.flush()
        catalog = request("tools/list", {})["result"]["tools"]
        assert {tool["name"] for tool in catalog} == TOOLS
        assert all(tool["annotations"].get("readOnlyHint") is True
                   and tool["annotations"].get("destructiveHint") is False for tool in catalog)
        report["tools"] = catalog
        report["health"] = call("database-health")
        assert report["health"][0]["transaction_read_only"] == "on"
        report["access"] = call("inspect-access")
        assert all(not v for k, v in report["access"][0].items() if k != "role")
        report["schemas"] = call("list-schemas")
        assert {"schema_name": "public"} in report["schemas"]
        report["tables"] = call("list-tables")
        tables = {row["table_name"] for row in report["tables"]}
        assert "rag_v2_sources" in tables and "rag_v2_chunks" in tables
        report["columns"] = call("inspect-columns", table_name="rag_v2_sources")
        assert any(row["column_name"] == "owner_id" for row in report["columns"])
        report["constraints"] = call("inspect-constraints", table_name="rag_v2_sources")
        assert any("FOREIGN KEY" in row["definition"] for row in report["constraints"])
        report["indexes"] = call("inspect-indexes", table_name="rag_v2_chunks")
        assert any(row["index_name"] == "rag_v2_chunks_fts" for row in report["indexes"])
        report["statistics"] = call("table-statistics")
        report["plan"] = call("explain-source-lookup", owner_id="toolbox-verification-owner",
                              document_id="toolbox-verification-document")
        assert '"Relation Name": "rag_v2_sources"' in json.dumps(report["plan"])
        for name in ("inspect-columns", "inspect-constraints", "inspect-indexes"):
            assert not call(name, table_name="rag_v2_sources' OR '1'='1")
        report["bound_parameter_injection"] = "passed: zero metadata rows"
        for name in ("execute_sql", "delete_rows"):
            rejected = request("tools/call", {"name": name, "arguments": {}})
            assert "error" in rejected or rejected.get("result", {}).get("isError")
        report["unregistered_sql_and_write_tools"] = "rejected"
    finally:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
        process.stdin.close()
        process.stdout.close()

    env = {k: v for k, v in os.environ.items() if not k.startswith("PG")}
    for key in ("HOST", "PORT", "DATABASE", "USER", "PASSWORD"):
        env["PG" + key] = values["ACADIRA_TOOLBOX_" + key]
    env["PGOPTIONS"] = "-c statement_timeout=5000 -c lock_timeout=1000"
    # Even if misconfigured, this INSERT's false predicate cannot insert any rows.
    zero_row_insert = ("INSERT INTO public.rag_v2_notebooks(owner_id,notebook_id,title,is_default) "
                       "SELECT 'toolbox-check','toolbox-check','toolbox-check',false WHERE false;")
    for readonly, expected in (("on", "25006"), ("off", "42501")):
        probe = subprocess.run(
            [str(PG / "psql"), "-X", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=sqlstate"],
            input=f"SET default_transaction_read_only={readonly};\n{zero_row_insert}",
            capture_output=True, text=True, env=env, timeout=15,
        )
        assert probe.returncode != 0 and expected in probe.stderr, "Write denial not established."
        report["write_denial_readonly_" + readonly] = "SQLSTATE " + expected

    report["result"] = "passed"
    evidence = LOCAL / "runtime/verification.json"
    evidence.parent.mkdir(mode=0o700, exist_ok=True)
    with open(evidence, "w", opener=lambda path, flags: os.open(path, flags, 0o600)) as target:
        json.dump(report, target, indent=2)
    print(f"PASS: MCP initialization, {len(TOOLS)} tools, schema/relations/columns/constraints/indexes,")
    print("health/statistics, EXPLAIN, bound-parameter injection and unknown-tool rejection.")
    print("PASS: zero-row INSERT rejected with SQLSTATE 25006 (read-only) and 42501 (ACLs).")
    print("Secret-free evidence: .toolbox/runtime/verification.json")


if __name__ == "__main__":
    try:
        verify()
    except (AssertionError, KeyError, OSError, RuntimeError, ValueError, subprocess.SubprocessError):
        print("FAIL: Toolbox verification did not pass; raw diagnostics suppressed for secret safety.",
              file=sys.stderr)
        sys.exit(1)
