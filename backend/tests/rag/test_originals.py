import hashlib
from concurrent.futures import ThreadPoolExecutor

import pytest

from app.rag.contracts import SourceRef
from app.rag.originals import FileOriginalStore


def sha(data):
    return hashlib.sha256(data).hexdigest()


def test_original_is_immutable_private_and_tenant_scoped(tmp_path):
    store = FileOriginalStore(tmp_path / "originals")
    source = SourceRef(document_id="../../doc", source_version="v1")
    data = b"Academic source bytes."
    first = store.put("owner-a", source, data, sha(data))
    assert store.put("owner-a", source, data, sha(data)) == first
    second = store.put("owner-b", source, data, sha(data))
    assert first != second
    assert store.read("owner-a", source, first, sha(data)) == data
    assert (store.root / first).stat().st_mode & 0o077 == 0
    with pytest.raises(ValueError):
        store.read("owner-b", source, first, sha(data))
    with pytest.raises(ValueError):
        store.put("owner-a", source, b"different", sha(b"different"))
    assert store.read("owner-a", source, first, sha(data)) == data


def test_concurrent_idempotent_original_creation(tmp_path):
    store = FileOriginalStore(tmp_path / "originals")
    source = SourceRef(document_id="doc", source_version="version")
    data = b"The same immutable original."
    with ThreadPoolExecutor(max_workers=4) as executor:
        refs = list(executor.map(lambda _: store.put("owner", source, data, sha(data)), range(4)))
    assert len(set(refs)) == 1
    assert store.read("owner", source, refs[0], sha(data)) == data


def test_original_integrity_and_owned_cleanup(tmp_path):
    store = FileOriginalStore(tmp_path / "originals")
    source = SourceRef(document_id="doc", source_version="v1")
    data = b"Known source."
    ref = store.put("owner", source, data, sha(data))
    (store.root / ref).write_bytes(b"corrupted")
    with pytest.raises(ValueError, match="integrity"):
        store.read("owner", source, ref, sha(data))
    store.delete("owner", source, ref)
    store.delete("owner", source, ref)
    assert not (store.root / ref).exists()


def test_cleanup_rejects_forged_reference_or_missing_ownership_marker(tmp_path):
    store = FileOriginalStore(tmp_path / "originals")
    source = SourceRef(document_id="doc", source_version="v1")
    data = b"Preserve me."
    ref = store.put("owner", source, data, sha(data))
    outside = tmp_path / "outside"
    outside.write_bytes(b"untouched")
    for forged in ("../outside", str(outside), "."):
        with pytest.raises(ValueError):
            store.delete("owner", source, forged)
    marker = (store.root / ref).with_suffix(".json")
    marker.unlink()
    with pytest.raises(ValueError, match="ownership"):
        store.delete("owner", source, ref)
    assert outside.read_bytes() == b"untouched"
    assert (store.root / ref).read_bytes() == data


def test_original_symlink_cannot_escape_the_allowed_root(tmp_path):
    store = FileOriginalStore(tmp_path / "originals")
    source = SourceRef(document_id="doc", source_version="v1")
    data = b"Owned original."
    ref = store.put("owner", source, data, sha(data))
    outside = tmp_path / "outside"
    outside.write_bytes(b"external")
    (store.root / ref).unlink()
    (store.root / ref).symlink_to(outside)
    with pytest.raises(ValueError):
        store.read("owner", source, ref, sha(data))
    with pytest.raises(ValueError):
        store.delete("owner", source, ref)
    assert outside.read_bytes() == b"external"
