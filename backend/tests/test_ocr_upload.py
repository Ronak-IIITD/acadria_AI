"""Upload/API checks for local OCR coverage, ownership, and citations."""

import asyncio
import io
import os
import shutil
from pathlib import Path
from types import SimpleNamespace

import fitz
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import config
from app.middleware.auth import get_current_user
from app.routes import upload
from app.services.document_service import DocumentService
from app.services.rag_storage import LocalJSONStorage


@pytest.fixture
def ocr_ready():
    binary = config.OCR_BIN
    resolved = binary and (binary if Path(binary).is_file() else shutil.which(binary))
    if not resolved or not os.access(resolved, os.X_OK):
        pytest.skip("Local Tesseract OCR engine is not installed")
    return resolved


def text_png(lines, width=600, height=300, fontsize=26):
    with fitz.open() as doc:
        page = doc.new_page(width=width, height=height)
        for index, line in enumerate(lines):
            page.insert_text((40, 90 + index * 70), line, fontsize=fontsize)
        pixmap = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
        return pixmap.tobytes("png")


def blank_png(width=600, height=300):
    from PIL import Image
    stream = io.BytesIO()
    Image.new("RGB", (width * 2, height * 2), "white").save(stream, "PNG")
    return stream.getvalue()


def image_page(document, png):
    document.new_page(width=600, height=300).insert_image(fitz.Rect(0, 0, 600, 300), stream=png)


def mixed_scanned_pdf():
    with fitz.open() as doc:
        doc.new_page(width=600, height=300).insert_text((40, 90), "Native page marker 1144.", fontsize=24)
        image_page(doc, text_png(["Scanned page marker 7723."]))
        image_page(doc, blank_png())
        return doc.tobytes()


def legacy_app(tmp_path, monkeypatch):
    service = DocumentService(
        storage=LocalJSONStorage(str(tmp_path / "rag.json")), upload_dir=tmp_path / "originals",
        embedding_service=SimpleNamespace(batch_generate_embeddings=lambda texts: [None] * len(texts)),
    )
    monkeypatch.setattr(upload, "document_service", service)
    monkeypatch.setattr(upload, "_v2_runtime", lambda: None)
    app = FastAPI()
    app.include_router(upload.router, prefix="/api")
    app.dependency_overrides[get_current_user] = lambda: {"uid": "scan-owner"}
    return app, service


def owner_files(directory):
    return [path for path in Path(directory).rglob("*") if path.is_file()]


def test_legacy_image_upload_exposes_ocr_coverage_preview_and_owner_isolation(tmp_path, monkeypatch, ocr_ready):
    app, service = legacy_app(tmp_path, monkeypatch)
    png = text_png(["Image marker 4152.", "Field sample code 9031."])
    with TestClient(app) as client:
        app.dependency_overrides.pop(get_current_user, None)
        assert client.get("/api/documents").status_code in (401, 403)
        app.dependency_overrides[get_current_user] = lambda: {"uid": "scan-owner"}
        response = client.post("/api/upload", files=[("files", ("scan.png", png, "image/png"))])
        assert response.status_code == 200, response.text
        batch = response.json()
        assert (batch["successful"], batch["failed"]) == (1, 0)
        result = batch["documents"][0]
        assert result["document_status"] == "partial"
        coverage = result["coverage"]
        assert coverage["unit_type"] == "document" and coverage["extracted_units"] == [0]
        assert coverage["unsupported_units"] == [] and coverage["limitations"]
        document_id = result["document_id"]

        listed = client.get("/api/documents").json()["documents"][0]
        assert listed["filename"] == "scan.png" and listed["status"] == "partial"
        assert listed["coverage"] == coverage and listed["error"] is None
        preview = client.get(f"/api/documents/{document_id}/preview")
        assert preview.status_code == 200
        assert preview.json()["source_version"] == "original"
        assert "4152" in preview.json()["text"] and "9031" in preview.json()["text"]
        assert client.get(f"/api/documents/{document_id}/preview?source_version=v2").status_code == 404
        content = client.get(f"/api/documents/{document_id}/content")
        assert content.status_code == 200 and content.content == png
        assert content.headers["content-type"].startswith("image/png")
        assert "no-store" in content.headers["cache-control"]

        app.dependency_overrides[get_current_user] = lambda: {"uid": "other-scan-owner"}
        assert client.get(f"/api/documents/{document_id}/preview").status_code == 404
        assert client.get(f"/api/documents/{document_id}/content").status_code == 404
        assert client.get("/api/documents").json()["total"] == 0
        app.dependency_overrides[get_current_user] = lambda: {"uid": "scan-owner"}
        assert client.delete(f"/api/documents/{document_id}").status_code == 200
        assert client.get("/api/documents").json()["total"] == 0
        assert owner_files(service.upload_dir) == []
    assert asyncio.run(service.get_document_coverage(document_id, "scan-owner")) is None


def test_legacy_scanned_pdf_keeps_mixed_coverage_and_unreadable_warning(tmp_path, monkeypatch, ocr_ready):
    app, service = legacy_app(tmp_path, monkeypatch)
    data = mixed_scanned_pdf()
    with TestClient(app) as client:
        response = client.post("/api/upload", files=[("files", ("mixed-scan.pdf", data, "application/pdf"))])
        assert response.status_code == 200, response.text
        result = response.json()["documents"][0]
        assert result["status"] == "success" and result["document_status"] == "partial"
        coverage = result["coverage"]
        assert coverage["unit_type"] == "page" and coverage["unit_count"] == 3
        assert coverage["extracted_units"] == [0, 1] and coverage["unsupported_units"] == [2]
        assert any("Page 3" in note and "OCR" in note for note in coverage["limitations"])
        preview = client.get(f"/api/documents/{result['document_id']}/preview").json()["text"]
        assert "1144" in preview and "7723" in preview
        listed = client.get("/api/documents").json()["documents"][0]
        assert listed["status"] == "partial" and listed["coverage"] == coverage
        document_id = result["document_id"]
        assert client.delete(f"/api/documents/{document_id}").status_code == 200
        assert owner_files(service.upload_dir) == []


def test_legacy_native_text_page_with_image_reports_unsupported_visuals(tmp_path, monkeypatch, ocr_ready):
    app, service = legacy_app(tmp_path, monkeypatch)
    with fitz.open() as doc:
        page = doc.new_page(width=600, height=300)
        page.insert_text((40, 90), "Native marker 5150.", fontsize=24)
        page.insert_image(fitz.Rect(300, 40, 560, 260), stream=blank_png())
        data = doc.tobytes()
    with TestClient(app) as client:
        response = client.post("/api/upload", files=[("files", ("hybrid.pdf", data, "application/pdf"))])
        assert response.status_code == 200, response.text
        result = response.json()["documents"][0]
        assert result["document_status"] == "partial"
        coverage = result["coverage"]
        assert coverage["extracted_units"] == [0] and coverage["unsupported_units"] == [0]
        assert any("Page 1" in note and "could not be read" in note for note in coverage["limitations"])
        assert client.delete(f"/api/documents/{result['document_id']}").status_code == 200
        assert owner_files(service.upload_dir) == []


def test_legacy_all_unreadable_pdf_reports_pages_and_persists_nothing(tmp_path, monkeypatch, ocr_ready):
    app, service = legacy_app(tmp_path, monkeypatch)
    with fitz.open() as doc:
        image_page(doc, blank_png())
        data = doc.tobytes()
    with TestClient(app) as client:
        response = client.post("/api/upload", files=[("files", ("blank-scan.pdf", data, "application/pdf"))])
        assert response.status_code == 200
        batch = response.json()
        assert (batch["successful"], batch["failed"]) == (0, 1)
        error = batch["documents"][0]["error"]
        assert "No readable text" in error and "Page 1" in error and "OCR" in error
        assert client.get("/api/documents").json()["total"] == 0
        assert owner_files(service.upload_dir) == []


def test_legacy_rejects_corrupt_or_mismatched_images(tmp_path, monkeypatch, ocr_ready):
    app, _ = legacy_app(tmp_path, monkeypatch)
    png = text_png(["Mismatch marker."])
    with TestClient(app) as client:
        mismatch = client.post("/api/upload", files=[("files", ("scan.jpg", png, "image/jpeg"))])
        assert mismatch.status_code == 400 and "signature" in mismatch.json()["detail"]
        corrupt = b"\x89PNG\r\n\x1a\nnot-a-real-png"
        rejected = client.post("/api/upload", files=[("files", ("scan.png", corrupt, "image/png"))])
        assert rejected.status_code == 200
        assert rejected.json()["failed"] == 1
        assert "image" in rejected.json()["documents"][0]["error"].lower()
        assert client.get("/api/documents").json()["total"] == 0
