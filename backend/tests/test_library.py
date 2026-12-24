from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from uuid import UUID

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.middleware.auth import get_current_user
from app.middleware.rate_limit import enforce_account_limit
from app.models.schemas import DocumentResponse
from app.services import rag_storage


URL = "/api/library"
NOTE = {"kind": "note", "title": "Energy", "body": "Light → sugar", "sources": []}
SOURCE = {"document_id": "doc-a", "source_version": "v1", "title": "Private.pdf",
          "page_index": 0, "quote": "Private excerpt"}
SUMMARY = {**NOTE, "kind": "summary", "sources": [SOURCE], "data": {"private": [True, None]}}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(rag_storage, "get_data_dir", lambda: tmp_path)
    from app.routes import library, upload
    from app.services import library as store

    monkeypatch.setattr(store, "get_data_dir", lambda: tmp_path)
    app = FastAPI()
    app.include_router(library.router, prefix="/api")
    app.state.uid = "learner-a"
    app.state.documents = {"learner-a": [DocumentResponse(
        id="doc-a", filename="Private.pdf", source_version="v1", status="ready",
        chunks=1, highlights=0, size=10,
    )]}

    async def documents(user):
        return {"documents": app.state.documents.get(user["uid"], [])}

    monkeypatch.setattr(upload, "list_documents", documents)
    app.dependency_overrides[get_current_user] = lambda: {"uid": app.state.uid}
    with TestClient(app) as session:
        yield session


def test_authentication_and_account_guard(client):
    path = f"{URL}/cc907361-cf63-4b42-916f-d64ecba00eca"

    def denied():
        raise HTTPException(429)

    for method, url, body in [
        ("POST", f"{URL}/clear", {"revisions": {}}),
        ("GET", URL, None), ("POST", URL, NOTE), ("PUT", path, {**NOTE, "revision": 1}),
        ("DELETE", f"{path}?revision=1", None), ("POST", f"{path}/share?revision=1", None),
        ("DELETE", f"{path}/share?revision=1", None), ("POST", f"{URL}/shared", {"token": 'a' * 43}),
        ("POST", f"{path}/edit-code?revision=1", None), ("DELETE", f"{path}/edit-code", None),
        ("POST", f"{URL}/collaboration", {"token": "a" * 43}),
        ("PUT", f"{URL}/collaboration", {"token": "a" * 43, "revision": 1, "title": "T", "body": ""}),
    ]:
        overrides = client.app.dependency_overrides
        user = overrides.pop(get_current_user)
        assert client.request(method, url, json=body).status_code in (401, 403)
        overrides[get_current_user] = user
        overrides[enforce_account_limit] = denied
        assert client.request(method, url, json=body).status_code == 429
        overrides.pop(enforce_account_limit)


def test_edit_code_is_separate_scoped_and_revocable(client, tmp_path):
    item = client.post(URL, json={**NOTE, "sources": [SOURCE]}).json()
    path = f"{URL}/{item['id']}"
    collab = f"{URL}/collaboration"
    read = client.post(f"{path}/share?revision=1").json()
    # Existing snapshots have no edit grant.
    snapshot = next((tmp_path / "library").glob("*.json"))
    assert "edit_grant" not in snapshot.read_text()
    assert client.post(collab, json=read).status_code == 404
    old = client.post(f"{path}/edit-code?revision=1").json()
    grant = client.post(f"{path}/edit-code?revision=1").json()
    assert grant != old and grant["token"] not in snapshot.read_text()
    assert client.post(collab, json=old).status_code == 404
    assert client.post(f"{URL}/shared", json=grant).status_code == 404
    client.app.state.uid = "learner-b"
    assert client.post(f"{path}/edit-code?revision=1").status_code == 404
    assert client.delete(f"{path}/edit-code").status_code == 404
    text = {"title": NOTE["title"], "body": NOTE["body"], "revision": 1}
    assert client.post(collab, json=grant).json() == text
    change = {**text, "body": "Edited"}
    assert client.put(collab, json={**read, **change}).status_code == 404
    for bad in [{"sources": []}, {"data": {}}, {"kind": "task"}, {"revision": True}, {"title": " "}]:
        assert client.put(collab, json={**grant, **change, **bad}).status_code == 422
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda _: client.put(collab, json={**grant, **change}), range(2)))
    assert sorted(r.status_code for r in results) == [200, 409]
    assert next(r.json() for r in results if r.is_success) == {**change, "revision": 2}
    assert client.post(f"{URL}/shared", json=read).status_code == 404
    assert client.get(URL).json() == {"items": []}
    client.app.state.uid = "learner-a"
    saved, = client.get(URL).json()["items"]
    assert saved == {**item, "body": "Edited", "revision": 2, "edit_shared": True, "updated_at": saved["updated_at"]}
    assert client.put(path, json={**NOTE, "revision": 1}).status_code == 409
    assert client.delete(f"{path}/edit-code").status_code == 204
    assert client.post(collab, json=grant).status_code == 404
    assert client.put(collab, json={**grant, **change, "revision": 2}).status_code == 404


@pytest.mark.parametrize("draft", [SUMMARY, {**NOTE, "data": {}}, {**NOTE, "kind": "task"}])
def test_only_plain_notes_allow_edit_codes(client, draft):
    item = client.post(URL, json=draft).json()
    assert client.post(f"{URL}/{item['id']}/edit-code?revision=1").status_code == 422


def test_owner_save_revokes_edit_code(client, tmp_path):
    item = client.post(URL, json=NOTE).json()
    path = f"{URL}/{item['id']}"
    grant = client.post(f"{path}/edit-code?revision=1").json()
    ref, = (tmp_path / "library").glob("*.ref")
    locator = ref.read_bytes()
    assert client.put(path, json={**NOTE, "revision": 1}).status_code == 200
    assert not ref.exists()
    # A reference read before revocation cannot authorize the subsequent write.
    ref.write_bytes(locator)
    assert client.post(f"{URL}/collaboration", json=grant).status_code == 404
    assert client.put(f"{URL}/collaboration", json={**grant, "revision": 2, "title": "New", "body": ""}).status_code == 404
    assert client.get(URL).json()["items"][0]["title"] == NOTE["title"]


def test_owner_library_reads_and_mutations_share_a_quota(client, monkeypatch):
    from app.middleware.rate_limit import ACCOUNT_LIMITS
    monkeypatch.setitem(ACCOUNT_LIMITS, "library", 2)
    item = client.post(URL, json=NOTE).json()
    assert client.get(URL).status_code == 200
    assert client.delete(f"{URL}/{item['id']}?revision=1").status_code == 429
    client.app.state.uid = 'learner-b'
    assert client.get(URL).json() == {"items": []}


def test_owner_isolation_and_revisions(client):
    created = client.post(URL, json=NOTE).json()
    assert UUID(created["id"]).version == 4
    assert datetime.fromisoformat(created["created_at"]).tzinfo
    assert created == {**NOTE, "revision": 1, "shared": False, "id": created["id"],
                       "created_at": created["created_at"], "updated_at": created["created_at"]}
    path = f"{URL}/{created['id']}"
    edit = {**NOTE, "revision": 1, "body": "Updated"}
    client.app.state.uid = "learner-b"
    assert client.get(URL).json() == {"items": []}
    assert client.put(path, json=edit).status_code == 404
    assert client.delete(f"{path}?revision=1").status_code == 404
    assert client.post(f"{path}/share?revision=1").status_code == 404
    assert client.delete(f"{path}/share?revision=1").status_code == 404
    client.app.state.uid = "learner-a"
    updated = client.put(path, json=edit).json()
    assert updated == {**created, "revision": 2, "body": "Updated", "updated_at": updated["updated_at"]}
    assert client.put(path, json=edit).status_code == 409
    assert client.delete(f"{path}?revision=1").status_code == 409
    assert client.post(f"{path}/share?revision=1").status_code == 409
    assert client.delete(f"{path}/share?revision=1").status_code == 409
    assert client.get(URL).json() == {"items": [updated]}
    assert client.delete(f"{path}?revision=2").status_code == 204
    assert client.get(URL).json() == {"items": []}


def test_source_ownership_and_version_checked_on_each_write(client):
    client.app.state.uid = "learner-b"
    assert client.post(URL, json=SUMMARY).status_code == 404
    client.app.state.uid = "learner-a"
    wrong = {**SOURCE, "source_version": "v2"}
    assert client.post(URL, json={**SUMMARY, "sources": [{"document_id": "doc-a", "title": "A"}]}).status_code == 404
    assert client.post(URL, json={**SUMMARY, "sources": [SOURCE, wrong]}).status_code == 404
    item = client.post(URL, json=SUMMARY).json()
    assert item["data"] == SUMMARY["data"] and item["sources"] == [SOURCE]
    client.app.state.documents.clear()
    assert client.put(f"{URL}/{item['id']}", json={**SUMMARY, "revision": 1}).status_code == 404
    assert client.get(URL).json() == {"items": [item]}
    assert client.delete(f"{URL}/{item['id']}?revision=1").status_code == 204


def test_account_clear_checks_snapshot_and_revokes_only_own_grants(client):
    item = client.post(URL, json=NOTE).json()
    grant = client.post(f"{URL}/{item['id']}/share?revision=1").json()
    payload = {"revisions": {item["id"]: 1}}
    client.app.state.uid = "learner-b"
    other = client.post(URL, json=SUMMARY | {"kind": "note", "sources": []}).json()
    assert client.post(f"{URL}/clear", json=payload).status_code == 409
    client.app.state.uid = "learner-a"
    second = client.post(URL, json=NOTE).json()
    assert client.post(f"{URL}/clear", json=payload).status_code == 409
    assert client.post(f"{URL}/shared", json=grant).status_code == 200
    payload["revisions"][second["id"]] = 1
    assert client.post(f"{URL}/clear", json=payload).status_code == 204
    assert client.get(URL).json() == {"items": []}
    client.app.state.uid = "learner-b"
    assert client.post(f"{URL}/shared", json=grant).status_code == 404
    assert client.get(URL).json() == {"items": [other]}


def test_sharing_exposes_only_text_and_grants_expire(client):
    item = client.post(URL, json=SUMMARY).json()
    path = f"{URL}/{item['id']}"
    share = f"{path}/share?revision=1"

    def grant():
        response = client.post(share)
        assert set(response.json()) == {"token"}
        token = response.json()["token"]
        assert len(token) >= 43 and "learner-a" not in token
        return token

    def read(token):
        return client.post(f"{URL}/shared", json={"token": token})

    first = grant()
    active = grant()
    assert read(first).status_code == 404
    assert client.get(URL).json() == {"items": [{**item, "shared": True}]}
    client.app.state.uid = "learner-b"
    response = read(active)
    assert response.json() == {k: SUMMARY[k] for k in ("title", "kind", "body")}
    assert response.headers["cache-control"] == "no-store"
    assert client.get(URL).json() == {"items": []}
    assert client.delete(share).status_code == 404
    client.app.state.uid = "learner-a"
    assert client.delete(share).status_code == 204
    assert read(active).status_code == 404
    assert client.get(URL).json() == {"items": [item]}
    old = grant()
    updated = client.put(path, json={**NOTE, "revision": 1}).json()
    assert updated["revision"] == 2 and not updated["shared"]
    assert read(old).status_code == 404
    share = f"{path}/share?revision=2"
    last = grant()
    assert client.delete(f"{path}?revision=2").status_code == 204
    assert read(last).status_code == 404


@pytest.mark.parametrize("kind", ["quiz", "cards", "attempt", "task", "space"])
def test_private_kinds_cannot_be_shared(client, kind):
    draft = NOTE if kind == "task" else SUMMARY
    item = client.post(URL, json={**draft, "kind": kind}).json()
    assert client.post(f"{URL}/{item['id']}/share?revision=1").status_code == 422


@pytest.mark.parametrize("fields", [
    {"title": " "}, {"body": "x" * 64_001}, {"kind": "other"}, {"owner": "learner-b"},
    {"kind": "summary"}, {"sources": [SOURCE] * 101}, {"sources": [{**SOURCE, "page_index": -1}]},
    {"sources": [{**SOURCE, "document_id": "../escape"}]}, {"data": []},
    {"data": {"x": "x" * 65_536}}, {"data": {"x": [0] * 5000}},
])
def test_invalid_inputs_do_not_write(client, fields):
    assert client.post(URL, json={**NOTE, **fields}).status_code == 422
    assert client.get(URL).json() == {"items": []}


def test_malformed_json_size_and_traversal(client):
    headers = {"content-type": "application/json"}
    for value in [b"NaN", b"1e999", b'"\\ud800"', b"[" * 20 + b"]" * 20]:
        payload = b'{"kind":"note","title":"x","body":"","sources":[],"data":{"x":' + value + b"}}"
        assert client.post(URL, content=payload, headers=headers).status_code == 422
    assert client.post(URL, content=iter([b" " * 150_000] * 2), headers=headers).status_code == 413
    assert client.delete(f"{URL}/..%5Cescape?revision=1").status_code == 422
    assert client.post(f"{URL}/shared", json={"token": "..\\escape"}).status_code == 404
    assert client.get(URL).json() == {"items": []}


def test_exam_submission_cannot_be_replayed_or_shared(client):
    exam = client.post(URL, json={**SUMMARY, "kind": "exam"}).json()
    path = f"{URL}/{exam['id']}"
    assert client.post(f"{path}/share?revision=1").status_code == 422
    result = {**SUMMARY, "kind": "attempt", "revision": 1}
    assert client.put(path, json=result).status_code == 200
    assert client.put(path, json=result).status_code == 409
    assert len(client.get(URL).json()["items"]) == 1


def test_concurrent_edits_and_account_limits(client, monkeypatch):
    from app.services import library as store

    item = client.post(URL, json=NOTE).json()
    path = f"{URL}/{item['id']}"

    def edit(body):
        return client.put(path, json={**NOTE, "body": body, "revision": 1})

    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(edit, ["first", "second"]))
    assert sorted(r.status_code for r in results) == [200, 409]
    winner = next(r.json() for r in results if r.status_code == 200)
    monkeypatch.setattr(store, "MAX_ITEMS", 1)
    assert client.post(URL, json=NOTE).status_code == 413
    monkeypatch.setattr(store, "MAX_ACCOUNT_BYTES", 2048)
    assert client.put(path, json={**NOTE, "revision": 2, "body": "a" * 3000}).status_code == 413
    assert client.get(URL).json() == {"items": [winner]}


def test_corrupt_store_fails_closed(client, tmp_path):
    client.post(URL, json=NOTE).raise_for_status()
    snapshot, = tmp_path.rglob("*.json")
    snapshot.write_text('{"invalid":true}')
    response = client.post(URL, json=NOTE)
    assert response.status_code == 503
    assert str(tmp_path) not in response.text
    assert snapshot.read_text() == '{"invalid":true}'
