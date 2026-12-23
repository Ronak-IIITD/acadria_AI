"""Exercise web snapshots without contacting the internet or external providers."""
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.middleware.auth import get_current_user
from app.routes import upload
from app.services.rag_storage import LocalJSONStorage
from test_core_workflow import workflow


PATH = "/api/upload/web"
URL = "https://example.org/lesson"


@pytest.fixture
def page(workflow, monkeypatch):
    workflow.download = AsyncMock(return_value="NF-17: Willow weighs 3.20 grams.")
    monkeypatch.setattr(upload, "download_text", workflow.download, raising=False)
    return workflow


def test_web_snapshot_retains_attribution_scope_and_deletion(page):
    result = page.client.post(PATH, json={"url": URL})
    assert result.status_code == 200, result.text
    page.download.assert_awaited_once_with(URL)
    item = result.json()
    assert item["filename"].startswith("Web - example.org - ") and item["filename"].endswith(".txt")
    assert item["status"] == "success" and item["document_status"] == "ready"
    doc = item["document_id"]
    path = f"/api/documents/{doc}"
    page.service.storage = page.rag.storage = LocalJSONStorage(str(page.storage_file))
    content = page.client.get(path + "/content")
    assert content.headers["content-type"].startswith("text/plain")
    assert content.text.startswith(f"Source: {URL}\nRetrieved (UTC): ")
    assert content.text.endswith(page.download.return_value)
    assert item["size"] == len(content.content)
    assert page.client.get(path + "/preview").json()["text"] == content.text
    assert page.client.get("/api/documents").json()["documents"][0]["id"] == doc
    assert page.client.post("/api/study/quiz", json={"document_id": doc, "question_count": 1}).status_code == 200
    assert URL in page.prompts[-1] and "NF-17" in page.prompts[-1]
    page.identity["uid"] = "learner-b"
    assert page.client.get("/api/documents").json()["total"] == 0
    assert page.client.get(path + "/content").status_code == 404
    assert page.client.get(path + "/preview").status_code == 404
    assert page.client.delete(path).status_code == 404
    page.identity["uid"] = "learner-a"
    assert page.client.delete(path).status_code == 200
    assert page.client.get(path + "/content").status_code == 404


def test_web_import_uses_configured_versioned_ingestion(page, monkeypatch):
    record = SimpleNamespace(document_id="doc", active_version="v1", state="ready", chunk_count=1, coverage=None)
    runtime = SimpleNamespace(list_documents=AsyncMock(return_value=[]), ingest_document=AsyncMock(return_value=record))
    monkeypatch.setattr(upload, "_v2_runtime", lambda: runtime)
    result = page.client.post(PATH, json={"url": URL}).json()
    assert result["source_version"] == "v1"
    owner, filename, mime, text = runtime.ingest_document.await_args.args
    assert (owner, filename, mime) == ("learner-a", result["filename"], "text/plain")
    assert URL.encode() in text and page.download.return_value.encode() in text


def test_web_import_reports_failed_indexing_with_retained_owner_source(page, monkeypatch):
    record = SimpleNamespace(document_id="doc", active_version="v1", state="failed", chunk_count=0, coverage=None)
    runtime = SimpleNamespace(list_documents=AsyncMock(return_value=[]), ingest_document=AsyncMock(return_value=record))
    monkeypatch.setattr(upload, "_v2_runtime", lambda: runtime)
    result = page.client.post(PATH, json={"url": URL})
    assert result.status_code == 200
    item = result.json()
    assert (item["status"], item["document_status"], item["document_id"]) == ("error", "failed", "doc")
    assert item["error"] == "Indexing failed. The original was retained for retry."


def test_web_import_requires_auth_before_fetch(page):
    page.app.dependency_overrides.pop(get_current_user)
    assert page.client.post(PATH, json={"url": URL}).status_code in (401, 403)
    page.download.assert_not_awaited()


def test_web_import_enforces_existing_capacity_and_upload_slot(page, monkeypatch):
    monkeypatch.setattr(upload, "MAX_DOCUMENTS_PER_USER", 0)
    assert page.client.post(PATH, json={"url": URL}).status_code == 400
    monkeypatch.setattr(upload, "_active_uploads", {"learner-a"})
    assert page.client.post(PATH, json={"url": URL}).status_code == 429
    page.download.assert_not_awaited()


@pytest.mark.parametrize("payload", [{"url": URL, "owner": "learner-b"}, {"url": "file:///secret"},
                                     {"url": "https://secret@example.org"}, {"url": URL + "?token=secret"},
                                     {"url": "https://127.0.0.1/secret"}, {"url": 1}, [], {}])
def test_invalid_web_request_never_echoes_or_fetches(page, payload):
    result = page.client.post(PATH, json=payload)
    assert result.status_code == 422
    assert "secret" not in result.text
    page.download.assert_not_awaited()


def test_web_body_bounded_and_parse_errors_safe(page):
    headers = {"Content-Type": "application/json"}
    assert page.client.post(PATH, content=b"{}" + b" " * 8192, headers=headers).status_code == 413
    assert page.client.post(PATH, content=b"[" * 3000, headers=headers).status_code == 422
    assert page.client.post(PATH, content=b'{"url":"\\ud800"}', headers=headers).status_code == 422
    assert page.client.post(PATH, content=b'{"url":"https://example.org"}').status_code == 415
    page.download.assert_not_awaited()


@pytest.mark.parametrize("failure,status", [(ValueError("Page unavailable"), 422), (TimeoutError(), 504),
                                            (OSError("private path"), 503)])
def test_failed_retrieval_never_indexes_or_leaks(page, failure, status):
    page.download.side_effect = failure
    result = page.client.post(PATH, json={"url": URL})
    assert result.status_code == status and "private path" not in result.text
    assert page.client.get("/api/documents").json()["total"] == 0


def test_html_is_extracted_as_static_text_without_resources_or_form_data():
    from pathlib import Path
    from app.services.web_snapshot import extract_text
    html = b"""<html><head><title>Title</title><style>hidden</style></head>
    <body><script>fetch('secret')</script><p>A &amp; <b>B</b></p>
    <div hidden>secret <div>nested</div></div><p aria-hidden="true">private</p>
    <form><textarea>value</textarea></form><iframe src="private">other</iframe>
    <img src="private"><template>hidden</template><p>Willow: 3.20 g<br>Oak: 2.10 g</p></body></html>"""
    assert extract_text("text/html", html) == "A & B\nWillow: 3.20 g\nOak: 2.10 g"
    assert extract_text("text/plain", "λ\n  Text\n".encode()) == "λ\n  Text"
    fixture = Path(__file__).resolve().parents[2] / "evals/fixtures/web-lesson.html"
    assert extract_text("text/html", fixture.read_bytes()) == (
        "North Fen field lesson\nNF-17: Willow dry mass is 3.20 g after the correction.\n"
        "Oak dry mass remains 2.10 g."
    )


@pytest.mark.parametrize("mime,body", [("text/html", b"<script>only()</script>"), ("text/html", b"<head>head</head>"),
                                       ("text/plain", b"  "), ("text/plain", b"\xff"), ("text/plain", b"a\x00b"),
                                       pytest.param("text/plain", b"x" * 100001, id="too-long"),
                                       ("application/pdf", b"%PDF")])
def test_unreadable_web_sources_fail_closed(mime, body):
    from app.services.web_snapshot import extract_text
    with pytest.raises(ValueError):
        extract_text(mime, body)


def test_isolated_worker_rejects_bad_url_without_network():
    from app.services.web_snapshot import download_text
    with pytest.raises(ValueError):
        asyncio.run(download_text("http://localhost/secret"))


def test_worker_deadline_kills_and_reaps_child(monkeypatch):
    from app.services import web_snapshot
    import sys
    spawn = asyncio.create_subprocess_exec
    children = []

    async def slow(*args, **kwargs):
        child = await spawn(sys.executable, "-I", "-c", "import time; time.sleep(30)", **kwargs)
        children.append(child)
        return child

    monkeypatch.setattr(asyncio, "create_subprocess_exec", slow)
    monkeypatch.setattr(web_snapshot, "DEADLINE", 0.1)
    with pytest.raises(TimeoutError):
        asyncio.run(web_snapshot.download_text(URL))
    assert children[0].returncode is not None
