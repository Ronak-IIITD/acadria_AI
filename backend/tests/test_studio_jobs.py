import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from uuid import uuid4

import pytest

from app.routes import study_tools, upload
from app.services import library
from test_core_workflow import upload_text
from test_studio import CODING, ESSAY, PROCESS, studio, workflow


@pytest.fixture
def job(studio, tmp_path, monkeypatch):
    monkeypatch.setattr(library, "get_data_dir", lambda: tmp_path)
    studio.url = f"/api/studio/jobs/{uuid4()}"
    studio.request["source_versions"] = {studio.request["document_ids"][0]: None}
    return studio


@pytest.mark.parametrize("kind,count,lines,title", [
    ("venn", 2, ["North: {Oak, Ash}", "South: {Elm, Ash}"], "Venn: North and South"),
    ("scientific", 1, PROCESS, "Process: Ice to Steam"),
])
def test_diagram_job_saves_exact_citations_and_shares_only_text(job, kind, count, lines, title):
    docs = [upload_text(job.client, f"{i}.txt", f"Private notes\n{line}".encode()) for i, line in enumerate(lines)]
    request = dict(kind=kind, count=count, document_ids=docs, source_versions=dict.fromkeys(docs))
    assert job.client.post(job.url, json={**request, "source_versions": {docs[0]: "old"}}).status_code == 409
    started = job.client.post(job.url, json=request)
    assert started.status_code == 202
    path = "/api/studio/jobs/" + started.json()["id"]
    assert job.client.get(path).json()["job"]["status"] == "completed"
    saved = job.client.post(path + "/save?revision=2").json()
    assert "data" not in saved and "job" not in saved
    assert saved["sources"] == [{"title": f"{i}.txt", "document_id": doc, "quote": lines[i]}
                                for i, doc in enumerate(docs)]
    assert job.client.get("/api/library").json()["items"] == [saved]
    grant = job.client.post(f"/api/library/{saved['id']}/share?revision=3").json()
    job.identity["uid"] = "other"
    assert job.client.post(job.url, json=request).status_code == 404
    assert job.client.get("/api/library").json()["items"] == []
    assert job.client.post("/api/library/shared", json=grant).json() == {
        "kind": kind, "title": title, "body": "\n\n".join(lines),
    }
    assert not job.prompts


@pytest.mark.parametrize("kind,count,example", [("venn", 2, "North: {Oak, Ash}"), ("scientific", 1, PROCESS[0])])
def test_diagram_job_explains_missing_evidence(job, kind, count, example):
    started = job.client.post(job.url, json={**job.request, "kind": kind, "count": count})
    assert started.status_code == 202
    preview = job.client.get("/api/studio/jobs/" + started.json()["id"]).json()
    assert preview["job"]["status"] == "failed"
    assert example in preview["job"]["error"]
    assert not job.prompts


def test_table_job_keeps_signed_decimals_and_compacts_citations(job):
    doc = upload_text(job.client, "change.txt", b"Willow: -3.20 g\nOak: 0 g")
    job.request["document_ids"].append(doc)
    job.request["source_versions"][doc] = None
    job.output = [{"heading": "Willow", "value": "-3.20", "unit": "g", "evidence": [1]},
                  {"heading": "Oak", "value": "0", "unit": "g", "evidence": [1]}]
    started = job.client.post(job.url, json={**job.request, "kind": "table", "count": 2})
    assert started.status_code == 202
    path = f"/api/studio/jobs/{started.json()['id']}"
    assert "unit" in job.prompts[-1]
    assert job.client.get(path).json()["job"]["status"] == "completed", job.prompts[-1]
    saved = job.client.post(path + "/save?revision=2").json()
    assert saved["body"] == "Willow: -3.20 g\n\nOak: 0 g"
    assert saved["sources"][0]["document_id"] == doc
    assert saved["data"]["rows"][0]["sourceIndexes"] == [0]
    assert job.client.get("/api/library").json()["items"][0]["data"] == saved["data"]
    job.identity["uid"] = "other"
    assert job.client.get("/api/library").json()["items"] == []


@pytest.mark.parametrize("key,options,output", [
    ("essay", {"essay": True}, ESSAY), ("coding", {"code_language": "Python"}, CODING),
])
def test_written_job_persists_private_rubric_and_references(job, key, options, output):
    job.output = [output]
    created = job.client.post(job.url, json={**job.request, "kind": "quiz", **options})
    assert created.status_code == 202
    path = f"/api/studio/jobs/{created.json()['id']}"
    preview = job.client.get(path).json()
    assert preview["job"]["status"] == "completed"
    item = job.client.post(path + "/save?revision=2").json()
    assert item["data"][key]["rubric"] == output["rubric"]
    assert job.client.post(f"/api/library/{item['id']}/share?revision=3").status_code == 422
    writing = dict(kind="exam", title="Writing", sources=item["sources"], body="",
                   data={**item["data"], "response": "", "started": 1, "deadline": 60001})
    exam = job.client.post("/api/library", json=writing).json()
    url = f"/api/library/{exam['id']}"
    writing["data"]["response"] = "def energy():\n    return 'sunlight'\n" if key == "coding" else "Plants capture sunlight."
    saved = job.client.put(url, json={**writing, "revision": 1}).json()
    assert saved["data"]["deadline"] == 60001
    result = {**writing, "kind": "attempt", "revision": 2, "body": writing["data"]["response"]}
    assert job.client.put(url, json=result).status_code == 200
    assert job.client.put(url, json=result).status_code == 409
    result["data"]["marks"] = [0]
    assert job.client.put(url, json={**result, "revision": 3}).status_code == 200
    assert job.client.get("/api/library").json()["items"][0]["data"] == result["data"]
    assert job.client.post(url + "/share?revision=4").status_code == 422
    job.identity["uid"] = "other"
    assert job.client.get("/api/library").json()["items"] == []


def test_job_recovers_preview_once_and_prevents_foreign_reads_or_mutations(job):
    client, url = job.client, job.url
    started = client.post(url, json=job.request)
    assert started.status_code == 202
    assert started.json()["job"]["status"] == "running"
    url = "/api/studio/jobs/" + started.json()["id"]
    result = client.get(url)
    assert result.headers["cache-control"] == "no-store"
    preview = result.json()
    assert preview["job"]["status"] == "completed"
    assert preview["data"]["cards"][0]["back"] == "Sunlight"
    assert client.get("/api/library").json()["items"] == [preview]
    assert client.post(job.url, json=job.request).json() == preview
    assert client.post(job.url, json={**job.request, "count": 3}).status_code == 409
    assert len(job.prompts) == 1
    path = f"/api/library/{preview['id']}"
    assert client.post(f"{path}/share?revision=2").status_code == 422
    assert client.put(path, json={"kind": "note", "title": "X", "body": "", "sources": [], "revision": 2}).status_code == 409
    job.identity["uid"] = "other"
    assert client.get(url).status_code == 404
    for action in ("retry", "cancel", "save"):
        assert client.post(f"{url}/{action}?revision=2").status_code == 404
    job.identity["uid"] = "learner-a"
    saved = client.post(f"{url}/save?revision=2").json()
    assert "job" not in saved and saved["revision"] == 3
    assert client.get("/api/library").json()["items"] == [saved]
    assert client.post(job.url, json=job.request).status_code == 409
    assert len(job.prompts) == 1


def test_deleted_job_id_never_targets_replacement(job):
    first = job.client.post(job.url, json=job.request).json()
    path = f"/api/library/{first['id']}?revision=2"
    assert job.client.delete(path).status_code == 204
    second = job.client.post(job.url, json=job.request).json()
    assert second["id"] != first["id"]
    assert job.client.delete(path).status_code == 404


def test_generation_requires_authentication_and_pinned_sources(job):
    request = dict(job.request)
    del request["source_versions"]
    assert job.client.post(job.url, json=request).status_code == 422
    job.identity["uid"] = "other"
    assert job.client.post(job.url, json=job.request).status_code == 404
    assert not job.prompts
    job.app.dependency_overrides.clear()
    assert job.client.get(job.url).status_code in (401, 403)
    assert job.client.post(job.url, json=job.request).status_code in (401, 403)


def test_clear_during_generation_prevents_result_reappearing(job, monkeypatch):
    started, release = Event(), Event()
    original = study_tools.generate_text_response

    async def delayed(*args, **kwargs):
        started.set()
        await asyncio.to_thread(release.wait, 5)
        return await original(*args, **kwargs)

    monkeypatch.setattr(study_tools, "generate_text_response", delayed)
    with ThreadPoolExecutor() as pool:
        pending = pool.submit(job.client.post, job.url, json=job.request)
        try:
            assert started.wait(2)
            running = job.client.get("/api/library").json()["items"][0]
            assert job.client.post("/api/library/clear", json={"revisions": {running["id"]: 1}}).status_code == 204
        finally:
            release.set()
        assert pending.result().status_code == 202
    assert job.client.get("/api/library").json()["items"] == []


def test_public_preview_requires_explicit_save_and_retains_version_checks(job):
    job.output = [{"heading": "Plants", "text": "Need sunlight", "evidence": [0]}]
    started = job.client.post(job.url, json={**job.request, "kind": "guide"}).json()
    path = f"/api/library/{started['id']}/share?revision=2"
    assert job.client.post(path).status_code == 422
    assert job.client.delete(f"/api/documents/{job.request['document_ids'][0]}").status_code == 200
    assert job.client.post(f"/api/studio/jobs/{started['id']}/save?revision=2").status_code == 404
    assert job.client.post(path).status_code == 422


def test_source_deletion_and_promotion_share_owner_gate(job, monkeypatch):
    first = job.client.post(job.url, json=job.request).json()
    gate = upload.source_gate(job.identity["uid"])
    original = upload.list_documents
    original_delete = job.service.delete_document

    async def listing(user):
        assert gate.locked()
        return await original(user)

    async def delete(*args, **kwargs):
        assert gate.locked()
        return await original_delete(*args, **kwargs)

    monkeypatch.setattr(upload, "list_documents", listing)
    monkeypatch.setattr(job.service, "delete_document", delete)
    assert job.client.post(f"/api/studio/jobs/{first['id']}/save?revision=2").status_code == 200
    assert job.client.delete(f"/api/documents/{job.request['document_ids'][0]}").status_code == 200


def test_failed_job_redacts_provider_errors_and_caps_retries(job, monkeypatch):
    async def broken(*args, **kwargs):
        raise RuntimeError("private provider message")

    monkeypatch.setattr(study_tools, "generate_text_response", broken)
    client, url = job.client, job.url
    started = client.post(url, json=job.request)
    assert started.status_code == 202
    url = "/api/studio/jobs/" + started.json()["id"]
    failed = client.get(url).json()
    assert failed["job"]["status"] == "failed" and "private provider" not in str(failed)
    for revision in (2, 4):
        assert client.post(f"{url}/retry?revision={revision}").status_code == 202
        assert client.post(f"{url}/retry?revision={revision}").status_code == 409
    assert client.post(f"{url}/retry?revision=6").status_code == 409
    assert client.get(url).json()["job"]["attempt"] == 3


def test_cancel_fences_late_completion_and_retry(job, monkeypatch):
    started, release = Event(), Event()
    original = study_tools.generate_text_response

    async def delayed(*args, **kwargs):
        started.set()
        try:
            await asyncio.to_thread(release.wait, 5)
        except asyncio.CancelledError:
            pass
        return await original(*args, **kwargs)

    monkeypatch.setattr(study_tools, "generate_text_response", delayed)
    client, url = job.client, job.url
    with ThreadPoolExecutor() as pool:
        pending = pool.submit(client.post, url, json=job.request)
        try:
            assert started.wait(2)
            url = "/api/studio/jobs/" + client.get("/api/library").json()["items"][0]["id"]
            assert client.get(url).json()["job"]["status"] == "running"
            assert client.post(f"/api/studio/jobs/{uuid4()}", json=job.request).status_code == 409
            cancelled = client.post(f"{url}/cancel?revision=1").json()
            assert cancelled["job"]["status"] == "cancelled"
        finally:
            release.set()
        assert pending.result().status_code == 202
    assert client.get(url).json() == cancelled
    assert client.post(f"{url}/retry?revision=2").status_code == 202
    assert client.get(url).json()["job"]["status"] == "completed"


def test_interrupted_job_recovery_and_stale_source_denial(job, monkeypatch):
    from fastapi import BackgroundTasks
    client, url = job.client, job.url
    monkeypatch.setattr(BackgroundTasks, "add_task", lambda *args, **kwargs: None)
    assert client.post(url, json={**job.request, "source_versions": {}}).status_code == 409
    started = client.post(url, json=job.request)
    assert started.status_code == 202
    url = "/api/studio/jobs/" + started.json()["id"]
    monkeypatch.setattr(library, "JOB_TIMEOUT", -1)
    assert client.get(url).json()["job"]["status"] == "failed"
    assert client.get("/api/library").json()["items"][0]["job"]["status"] == "failed"
    assert client.delete(f"/api/documents/{job.request['document_ids'][0]}").status_code == 200
    assert client.post(f"{url}/retry?revision=1").status_code == 404
    assert not job.prompts
