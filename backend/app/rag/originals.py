"""Private immutable originals; database jobs reference only fully finalized blobs.

The configured root must be a durable volume writable only by the worker user.
Filesystem/DB commits are separate: an orphan blob is safer than deleting a blob
after an unknown database-commit outcome. Registered deletions use durable DB intents.
"""

import hashlib
import json
import logging
import os
from pathlib import Path
import stat
import uuid

from app.rag.contracts import SourceRef

logger = logging.getLogger(__name__)


class FileOriginalStore:
    def __init__(self, root):
        self.root = Path(root).resolve()
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        self._private_directory(self.root)

    @staticmethod
    def _hash(value):
        return hashlib.sha256(value.encode()).hexdigest()

    @staticmethod
    def _private_directory(path):
        info = path.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise ValueError("original_root_not_private")

    def _reference(self, owner_id, source):
        return "/".join(self._hash(value) for value in (
            owner_id, source.document_id, source.source_version,
        ))

    def _path(self, owner_id, source, storage_ref):
        if storage_ref != self._reference(owner_id, source):
            logger.warning("original_reference_rejected digest=%s", self._hash(storage_ref))
            raise ValueError("original_reference_outside_scope")
        path = self.root / storage_ref
        resolved = path.resolve()
        if path.is_symlink() or resolved == self.root or self.root not in resolved.parents:
            logger.warning("original_target_rejected digest=%s", self._hash(storage_ref))
            raise ValueError("original_reference_outside_root")
        return path

    @staticmethod
    def _manifest(owner_id, source, digest):
        return dict(owner_id=owner_id, document_id=source.document_id,
                    source_version=source.source_version, content_sha256=digest)

    def _ownership(self, owner_id, source, path, expected_sha256=None):
        try:
            marker = path.with_suffix(".json")
            if marker.is_symlink():
                raise ValueError("original_ownership_invalid")
            data = json.loads(marker.read_bytes())
        except (FileNotFoundError, json.JSONDecodeError):
            raise ValueError("original_ownership_missing") from None
        digest = data.get("content_sha256") if isinstance(data, dict) else None
        if not isinstance(digest, str) or len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
            raise ValueError("original_ownership_invalid")
        if data != self._manifest(owner_id, source, digest):
            raise ValueError("original_ownership_invalid")
        if expected_sha256 is not None and digest != expected_sha256:
            raise ValueError("original_integrity_mismatch")
        return data

    @staticmethod
    def _sync_directory(path):
        descriptor = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)

    def _create(self, path, data):
        """Link-if-absent avoids overwriting an immutable version under concurrent puts."""
        temporary = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
        try:
            with open(temporary, "xb") as stream:
                os.chmod(temporary, 0o600)
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            try:
                os.link(temporary, path)
            except FileExistsError:
                if path.is_symlink() or path.read_bytes() != data:
                    raise ValueError("original_version_collision") from None
        finally:
            temporary.unlink(missing_ok=True)
        self._sync_directory(path.parent)

    def put(self, owner_id: str, source: SourceRef, data: bytes, expected_sha256: str) -> str:
        if hashlib.sha256(data).hexdigest() != expected_sha256:
            raise ValueError("original_integrity_mismatch")
        reference = self._reference(owner_id, source)
        path = self._path(owner_id, source, reference)
        directory = self.root
        for part in Path(reference).parts[:-1]:
            directory /= part
            directory.mkdir(mode=0o700, exist_ok=True)
            self._private_directory(directory)
        self._create(path, data)
        marker = json.dumps(self._manifest(owner_id, source, expected_sha256),
                            sort_keys=True).encode()
        self._create(path.with_suffix(".json"), marker)
        return reference

    def path(self, owner_id: str, source: SourceRef, storage_ref: str, expected_sha256: str) -> Path:
        path = self._path(owner_id, source, storage_ref)
        self._ownership(owner_id, source, path, expected_sha256)
        if not path.is_file() or path.is_symlink():
            raise FileNotFoundError("original_unavailable")
        return path

    def read(self, owner_id: str, source: SourceRef, storage_ref: str, expected_sha256: str) -> bytes:
        path = self.path(owner_id, source, storage_ref, expected_sha256)
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != expected_sha256:
            raise ValueError("original_integrity_mismatch")
        return data

    def delete(self, owner_id: str, source: SourceRef, storage_ref: str) -> None:
        path = self._path(owner_id, source, storage_ref)
        marker = path.with_suffix(".json")
        if not path.exists() and not marker.exists():
            return
        self._ownership(owner_id, source, path)
        path.unlink(missing_ok=True)
        marker.unlink(missing_ok=True)
        self._sync_directory(path.parent)
