"""Authenticated, owner-scoped study library and revocable text links."""
import asyncio
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute

from app.middleware.auth import get_current_user
from app.middleware.rate_limit import enforce_account_limit
from app.routes import upload
from app.services import library


class LibraryRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def bounded(request: Request):
            # Bound chunked requests before FastAPI buffers and parses the JSON.
            remaining = 256 * 1024

            async def receive():
                nonlocal remaining
                event = await request.receive()
                remaining -= len(event.get("body", b""))
                if remaining < 0:
                    raise HTTPException(413, "Library request too large")
                return event

            try:
                response = await handler(Request(request.scope, receive))
            except RequestValidationError:
                # Avoid echoing private content or invalid Unicode/non-finite JSON.
                raise HTTPException(422, "Invalid library request") from None
            except OSError:
                raise HTTPException(503, "Library storage unavailable") from None
            response.headers["Cache-Control"] = "no-store"
            return response

        return bounded


async def _user(current_user: dict = Depends(get_current_user)):
    uid = current_user.get("uid")
    if not isinstance(uid, str) or not uid.strip():
        raise HTTPException(401, "Authentication required")
    return current_user


router = APIRouter(prefix="/library", route_class=LibraryRoute,
                   dependencies=[Depends(_user), Depends(enforce_account_limit)])
User = Annotated[dict, Depends(_user)]
Revision = Annotated[int, Query(ge=1)]


async def _save(user: dict, draft: library.Draft, item_id: str | None = None):
    if draft.sources:
        listing = await upload.list_documents(user)
        available = {doc.id: doc.source_version for doc in listing["documents"]
                     if doc.status in {"ready", "partial"}}
        for source in draft.sources:
            if source.document_id not in available or available[source.document_id] != source.source_version:
                raise HTTPException(404, "Source unavailable")
    return await asyncio.to_thread(library.save, user["uid"], draft, item_id)


@router.get("", response_model=dict[str, list[library.Item]], response_model_exclude_none=True)
def list_items(user: User):
    return {"items": library.list_items(user["uid"])}


@router.post("", response_model=library.Item, response_model_exclude_none=True)
async def create(draft: library.Draft, user: User):
    return await _save(user, draft)


@router.post("/clear", status_code=204)
def clear(expected: library.Clear, user: User):
    library.clear(user["uid"], expected)
    return Response(status_code=204)


@router.post("/{id}/edit-code", response_model=library.EditCode)
def create_edit_code(id: UUID, revision: Revision, user: User):
    return library.edit_code(user["uid"], str(id), revision)


@router.delete("/{id}/edit-code", status_code=204)
def revoke_edit_code(id: UUID, user: User):
    library.edit_code(user["uid"], str(id), None)
    return Response(status_code=204)


@router.post("/collaboration", response_model=library.CollaborativeNote)
def open_note(payload: library.EditCode):
    return library.collaborative_note(payload)


@router.put("/collaboration", response_model=library.CollaborativeNote)
def edit_note(payload: library.CollaborativeEdit):
    return library.collaborative_note(payload)


@router.put("/{id}", response_model=library.Item, response_model_exclude_none=True)
async def update(id: UUID, draft: library.Edit, user: User):
    return await _save(user, draft, str(id))


@router.delete("/{id}", status_code=204)
def delete(id: UUID, revision: Revision, user: User):
    library.delete(user["uid"], str(id), revision)
    return Response(status_code=204)


@router.post("/{id}/share", response_model=dict[str, str])
def share(id: UUID, revision: Revision, user: User):
    return library.share(user["uid"], str(id), revision)


@router.delete("/{id}/share", status_code=204)
def revoke(id: UUID, revision: Revision, user: User):
    library.share(user["uid"], str(id), revision, revoke=True)
    return Response(status_code=204)


@router.post("/shared", response_model=library.Text)
def read_shared(payload: dict[str, str]):
    # Bearer links must stay out of server and proxy access logs.
    return library.shared_text(payload.get("token", ""))
