"""Owner snapshots for small deployments on a shared, lock-capable filesystem."""
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import tempfile
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from app.services.rag_storage import _writer_lock, get_data_dir, sync_directory


MAX_ITEMS = 500
JOB_TIMEOUT = 150
MAX_ATTEMPTS = 3
MAX_ACCOUNT_BYTES = 8 * 1024 * 1024
PRIVATE_KINDS = {"attempt", "quiz", "cards", "task", "exam", "space"}
Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
Identifier = Annotated[str, Field(max_length=256, pattern=r"^[A-Za-z0-9_-][A-Za-z0-9_.:-]*$")]


class Source(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    document_id: Identifier
    source_version: Identifier | None = None
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=512)]
    page_index: int | None = Field(None, ge=0, le=1_000_000)
    quote: str | None = Field(None, max_length=2000)


class NoteFields(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    body: str = Field(max_length=64_000)


class CollaborativeNote(NoteFields):
    revision: int = Field(ge=1)


class EditCode(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    token: str = Field(max_length=43)


class CollaborativeEdit(CollaborativeNote, EditCode):
    pass


class Text(NoteFields):
    kind: Literal[
        "note", "summary", "takeaways", "quiz", "attempt", "exam", "plan", "guide", "glossary",
        "faq", "outline", "timeline", "comparison", "slides", "mindmap", "podcast", "cards", "task", "space", "table", "venn",
        "scientific",
    ]


class Draft(Text):
    sources: list[Source] = Field(max_length=100)
    data: dict | None = None

    @field_validator("data")
    @classmethod
    def bounded_json(cls, value):
        if value is None:
            raise ValueError("Expected an object")
        stack = [(value, 1)]
        count = 0
        while stack:
            node, depth = stack.pop()
            count += 1
            if depth > 12 or count > 4096:
                raise ValueError("Data too complex")
            if isinstance(node, dict):
                if node.keys() & {"__proto__", "prototype", "constructor"}:
                    raise ValueError("Unsafe key")
                node = node.values()
            elif not isinstance(node, list):
                continue
            if len(node) + count + len(stack) > 4096:
                raise ValueError("Data too complex")
            stack.extend((child, depth + 1) for child in node)
        if len(json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()) > 65_536:
            raise ValueError("Data too large")
        return value

    @model_validator(mode="after")
    def check_sources(self):
        if not self.sources and self.kind not in {"note", "task"}:
            raise ValueError("A source is required")
        return self


class Edit(Draft):
    revision: int = Field(ge=1)


class Clear(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    revisions: dict[Identifier, int] = Field(max_length=MAX_ITEMS)


class Generation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    request: dict
    status: Literal["running", "failed", "cancelled", "completed"] = "running"
    attempt: int = Field(default=1, ge=1, le=MAX_ATTEMPTS)
    error: str | None = None


class Saved(Edit):
    id: str = Field(pattern=r"^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$")
    created_at: str
    updated_at: str
    job: Generation | None = None


class Item(Saved):
    shared: bool
    edit_shared: bool | None = None


class Record(Saved):
    grant: Digest | None = None
    edit_grant: Digest | None = None
    submission: str | None = None

    def plain_note(self):
        return self.kind == "note" and self.job is None and self.data is None

    def public(self):
        result = self.model_dump(exclude={"grant", "edit_grant", "submission"}, exclude_none=True)
        if self.edit_grant:
            result["edit_shared"] = True
        return {**result, "shared": bool(self.grant)}


class Snapshot(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    owner: Digest
    items: list[Record]

    def find(self, item_id: str) -> Record:
        for item in self.items:
            if item.id == item_id:
                return item
        raise HTTPException(404, "Item not found")

    def require(self, item_id: str, revision: int) -> Record:
        item = self.find(item_id)
        if item.revision != revision:
            raise HTTPException(409, "Item changed. Reload the library and try again.")
        return item

    def grants(self):
        return {grant for item in self.items for grant in (item.grant, item.edit_grant) if grant}


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _path(name: str) -> Path:
    root = get_data_dir() / "library"
    path = root / name
    if root.is_symlink() or path.is_symlink():
        raise OSError("Invalid library path")
    return path


def _read(owner: str) -> Snapshot:
    try:
        with _path(f"{owner}.json").open("rb") as stream:
            raw = stream.read(MAX_ACCOUNT_BYTES + 1)
        if len(raw) > MAX_ACCOUNT_BYTES:
            raise ValueError
        snapshot = Snapshot.model_validate_json(raw)
        if snapshot.owner != owner or len({item.id for item in snapshot.items}) != len(snapshot.items):
            raise ValueError
        now = datetime.now(timezone.utc)
        for item in snapshot.items:
            if item.job and item.job.status == "running":
                if (now - datetime.fromisoformat(item.updated_at)).total_seconds() > JOB_TIMEOUT:
                    item.job.status = "failed"
                    item.job.error = "Generation interrupted. Check your sources before retrying."
        return snapshot
    except FileNotFoundError:
        return Snapshot(owner=owner, items=[])
    except ValueError:
        raise HTTPException(503, "Library storage unavailable") from None


def _replace(path: Path, content: bytes):
    descriptor, temp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    try:
        with os.fdopen(descriptor, "wb") as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
        sync_directory(path.parent)
    finally:
        Path(temp).unlink(missing_ok=True)


def _edit(uid: str):
    return _edit_owner(_digest(uid))


@contextmanager
def _edit_owner(owner: str):
    path = _path(f"{owner}.json")
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with _writer_lock(_path(f"{owner}.lock")):
        snapshot = _read(owner)
        before = snapshot.grants()
        yield snapshot
        payload = snapshot.model_dump_json(exclude_none=True).encode()
        if len(snapshot.items) > MAX_ITEMS or len(payload) > MAX_ACCOUNT_BYTES:
            raise HTTPException(413, "Library full. Remove items or shorten the content.")

        # References only locate the snapshot. Its atomic replacement commits all grant changes.
        after = snapshot.grants()
        for grant in after - before:
            _replace(_path(f"{grant}.ref"), owner.encode())
        _replace(path, payload)
        for grant in before - after:
            _path(f"{grant}.ref").unlink(missing_ok=True)


def list_items(uid: str):
    return [item.public() for item in _read(_digest(uid)).items]


def get_job(uid: str, item_id: str) -> Record:
    for item in _read(_digest(uid)).items:
        if item.id == item_id and item.job:
            return item
    raise HTTPException(404, "Generation not found")


def start_job(uid: str, item_id: str, request: dict, sources: list[Source], revision: int | None):
    with _edit(uid) as snapshot:
        now = datetime.now(timezone.utc).isoformat()
        job = Generation(request=request)
        created = now
        if revision is None:
            for existing in snapshot.items:
                if existing.submission == item_id:
                    if existing.job and existing.job.request == request:
                        return existing, False
                    raise HTTPException(409, "This generation ID is already in use.")
            submission, item_id = item_id, str(uuid4())
        else:
            old = snapshot.require(item_id, revision)
            if (not old.job or old.job.status not in {"cancelled", "failed"}
                    or old.job.attempt >= MAX_ATTEMPTS or old.job.request != request):
                raise HTTPException(409, "This generation cannot be retried.")
            created = old.created_at
            submission = old.submission
            job.attempt = old.job.attempt + 1
            snapshot.items.remove(old)
        if any(i.job and i.job.status == "running" for i in snapshot.items):
            raise HTTPException(409, "Another generation is running. Check your Studio library.")
        item = Record(id=item_id, submission=submission, kind=request["kind"],
                      title=f'{request["kind"].capitalize()}: {sources[0].title}'[:200],
                      sources=sources, body="", job=job, created_at=created, updated_at=now, revision=(revision or 0) + 1)
        snapshot.items.insert(0, item)
        return item, True


def finish_job(uid: str, item_id: str, revision: int, status: Literal["failed", "cancelled", "completed", "save"],
               *, result: Draft | None = None, error: str | None = None, started: str | None = None):
    with _edit(uid) as snapshot:
        item = snapshot.require(item_id, revision)
        expected = "completed" if status == "save" else "running"
        if not item.job or item.job.status != expected or (started and item.updated_at != started):
            raise HTTPException(409, "Generation changed. Reload the library.")
        if status == "save":
            item.job = None
        else:
            item.job.status = status
            item.job.error = error
            if result:
                item.title, item.body, item.sources, item.data = result.title, result.body, result.sources, result.data
        item.revision += 1
        item.updated_at = datetime.now(timezone.utc).isoformat()
        return item.public()


def save(uid: str, draft: Draft, item_id: str | None = None):
    with _edit(uid) as snapshot:
        now = datetime.now(timezone.utc).isoformat()
        submission = None
        if isinstance(draft, Edit):
            old = snapshot.require(item_id, draft.revision)
            if old.job:
                raise HTTPException(409, "Finish generation before editing.")
            submission = old.submission
            snapshot.items.remove(old)
            created, revision = old.created_at, old.revision + 1
        else:
            item_id, created, revision = str(uuid4()), now, 1
        item = Record(**draft.model_dump(exclude={"revision"}, exclude_none=True),
                      submission=submission,
                      id=item_id, created_at=created, updated_at=now, revision=revision)
        snapshot.items.insert(0, item)
        return item.public()


def delete(uid: str, item_id: str, revision: int):
    with _edit(uid) as snapshot:
        snapshot.items.remove(snapshot.require(item_id, revision))


def clear(uid: str, expected: Clear):
    with _edit(uid) as snapshot:
        if expected.revisions != {item.id: item.revision for item in snapshot.items}:
            raise HTTPException(409, "Library changed. Review the current library before deleting it.")
        snapshot.items.clear()


def share(uid: str, item_id: str, revision: int, *, revoke: bool = False):
    with _edit(uid) as snapshot:
        item = snapshot.require(item_id, revision)
        if revoke:
            item.grant = None
            return
        if item.job or item.kind in PRIVATE_KINDS:
            raise HTTPException(422, "This item cannot be shared")
        token = secrets.token_urlsafe(32)
        item.grant = _digest(token)
        return {"token": token}


def _locate(token: str):
    if re.fullmatch(r"[\w-]{43}", token, re.ASCII):
        grant = _digest(token)
        try:
            with _path(f"{grant}.ref").open("rb") as stream:
                owner = stream.read(65)
        except FileNotFoundError:
            owner = b""
        if re.fullmatch(rb"[a-f0-9]{64}", owner):
            return owner.decode(), grant
    raise HTTPException(404, "Shared item not found")


def shared_text(token: str):
    owner, grant = _locate(token)
    for item in _read(owner).items:
        if item.grant == grant and item.kind not in PRIVATE_KINDS:
            return Text(title=item.title, body=item.body, kind=item.kind)
    raise HTTPException(404, "Shared item not found")


def edit_code(uid: str, item_id: str, revision: int | None):
    with _edit(uid) as snapshot:
        # An editor advancing the revision must never prevent owner revocation.
        if revision is None:
            snapshot.find(item_id).edit_grant = None
            return
        item = snapshot.require(item_id, revision)
        if not item.plain_note():
            raise HTTPException(422, "Only plain notes allow collaborative editing")
        token = secrets.token_urlsafe(32)
        item.edit_grant = _digest(token)
        return EditCode(token=token)


def _editable(snapshot: Snapshot, grant: str):
    for item in snapshot.items:
        if item.edit_grant == grant and item.plain_note():
            return item
    raise HTTPException(404, "Edit code unavailable or revoked")


def collaborative_note(payload: EditCode):
    owner, grant = _locate(payload.token)
    if isinstance(payload, CollaborativeEdit):
        with _edit_owner(owner) as snapshot:
            item = _editable(snapshot, grant)
            if item.revision != payload.revision:
                raise HTTPException(409, "Note changed. Copy your edits before reloading the latest revision.")
            item.title, item.body = payload.title, payload.body
            item.revision += 1
            item.updated_at = datetime.now(timezone.utc).isoformat()
            item.grant = None
    else:
        item = _editable(_read(owner), grant)
    return CollaborativeNote(title=item.title, body=item.body, revision=item.revision)
