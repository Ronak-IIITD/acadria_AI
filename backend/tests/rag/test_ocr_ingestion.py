"""Synthetic local-OCR acceptance checks for scanned PDFs and images."""

import io
import os
import shutil
import socket
import sqlite3
import tempfile
from pathlib import Path

import fitz
import pytest

from app import config
from app.rag.contracts import (
    ChunkSpan, EvidencePack, EvidencePassage, RetrievalPlan, Scope, SourceRef,
)
from app.rag.ingestion import parse_document


SOURCE = SourceRef(document_id="synthetic-scan", source_version="original-sha256")
ARTIFACTS = Path(tempfile.gettempdir()) / "opencode/rag-v2-ocr-artifacts"


@pytest.fixture(autouse=True)
def offline(request, monkeypatch):
    # The persistence test uses the explicit guarded disposable PostgreSQL fixture.
    if "rag_v2_dsn" in request.fixturenames:
        return

    def forbidden(*args, **kwargs):
        raise AssertionError("Pure ingestion attempted network/SQL")
    monkeypatch.setattr(socket.socket, "connect", forbidden)
    monkeypatch.setattr(socket, "create_connection", forbidden)
    monkeypatch.setattr(sqlite3, "connect", forbidden)


@pytest.fixture
def ocr_ready():
    binary = config.OCR_BIN
    resolved = binary if binary and Path(binary).is_file() else shutil.which(binary or "")
    if not resolved or not os.access(resolved, os.X_OK):
        pytest.skip("Local Tesseract OCR engine is not installed")
    return resolved


def parse(data, filename):
    return parse_document(data, filename, SOURCE, "synthetic-owner")


def artifact(name, data):
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    (ARTIFACTS / name).write_bytes(data)
    return data


def text_png(lines, width=600, height=300, fontsize=26):
    with fitz.open() as doc:
        page = doc.new_page(width=width, height=height)
        for index, line in enumerate(lines):
            page.insert_text((40, 90 + index * 70), line, fontsize=fontsize)
        pixmap = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
        return pixmap.tobytes("png"), pixmap.width, pixmap.height


def blank_png(width=600, height=300):
    from PIL import Image
    stream = io.BytesIO()
    Image.new("RGB", (width * 2, height * 2), "white").save(stream, "PNG")
    return stream.getvalue()


def png_to_jpeg(data):
    from PIL import Image
    with Image.open(io.BytesIO(data)) as image:
        stream = io.BytesIO()
        image.convert("RGB").save(stream, "JPEG", quality=92)
        return stream.getvalue()


def image_page(document, png):
    page = document.new_page(width=600, height=300)
    page.insert_image(fitz.Rect(0, 0, 600, 300), stream=png)


def mixed_scanned_pdf():
    scanned, _, _ = text_png(["Page two scanned marker 7723.", "Chloroplast captures sunlight."])
    with fitz.open() as doc:
        page = doc.new_page(width=600, height=300)
        page.insert_text((40, 90), "Native page marker 1144.", fontsize=24)
        image_page(doc, scanned)
        image_page(doc, blank_png())
        return artifact("mixed-native-ocr-unreadable.pdf", doc.tobytes())


def test_scanned_pdf_mixed_native_ocr_and_unreadable_coverage(ocr_ready):
    result = parse(mixed_scanned_pdf(), "mixed-scan.pdf")
    native = [block for block in result.blocks if block.page_index == 0]
    ocr = [block for block in result.blocks if block.page_index == 1]
    assert native and all(block.extraction_method == "native" for block in native)
    assert "1144" in " ".join(block.raw_text for block in native)
    assert ocr and all(block.extraction_method == "ocr" for block in ocr)
    text = " ".join(block.raw_text for block in ocr)
    assert "7723" in text and "Chloroplast" in text
    assert all(block.page_size == (600, 300) and block.rotation == 0 for block in ocr)
    assert all(block.page_label == "2" and block.bbox and 0 <= block.bbox[0] < block.bbox[2] <= 600
               and 0 <= block.bbox[1] < block.bbox[3] <= 300 for block in ocr)
    assert not [block for block in result.blocks if block.page_index == 2]
    coverage = result.coverage
    assert coverage.unit_type == "page" and coverage.unit_count == 3
    assert coverage.extracted_units == (0, 1)
    assert coverage.unsupported_units == (2,)
    assert coverage.empty_units == ()
    assert any("Page 3" in note and "OCR" in note for note in coverage.limitations)
    assert any("OCR" in note and "extracted" in note for note in coverage.limitations)
    artifact("mixed-native-ocr-unreadable.parsed.json", result.model_dump_json(indent=2).encode())


def test_rotated_scanned_pdf_maps_ocr_boxes_to_unrotated_page_space(ocr_ready):
    from PIL import Image
    upright, _, _ = text_png(["Whale marker 8842."])
    with Image.open(io.BytesIO(upright)) as image:
        stored = io.BytesIO()
        image.rotate(90, expand=True).save(stored, "PNG")
    with fitz.open() as doc:
        page = doc.new_page(width=300, height=600)
        page.insert_image(fitz.Rect(0, 0, 300, 600), stream=stored.getvalue())
        page.set_rotation(90)
        data = artifact("rotated-scan.pdf", doc.tobytes())
    result = parse(data, "rotated-scan.pdf")
    block = next(block for block in result.blocks if "8842" in block.raw_text)
    assert block.extraction_method == "ocr" and block.rotation == 90
    assert block.page_size == (300, 600)
    x0, y0, x1, y1 = block.bbox
    # Upright display text at the top-left maps to narrow, left-hand unrotated points.
    assert 0 <= x0 < x1 <= 300 and 0 <= y0 < y1 <= 600
    assert x1 < 200 and y0 > 150 and y1 > 350


@pytest.mark.parametrize(("filename", "convert"), [("scan.png", lambda data: data),
                                                   ("scan.jpg", png_to_jpeg), ("scan.jpeg", png_to_jpeg)])
def test_image_ocr_blocks_geometry_and_coverage(ocr_ready, filename, convert):
    png, width, height = text_png(["Image marker 4152.", "Field sample code 9031."])
    data = artifact(filename, convert(png))
    result = parse(data, filename)
    assert result.blocks
    assert all(block.extraction_method == "ocr" and block.page_index == 0 for block in result.blocks)
    assert all(block.page_size == (width, height) and block.bbox and block.rotation == 0
               and 0 <= block.bbox[0] < block.bbox[2] <= width
               and 0 <= block.bbox[1] < block.bbox[3] <= height for block in result.blocks)
    text = " ".join(block.raw_text for block in result.blocks)
    assert "4152" in text and "9031" in text
    coverage = result.coverage
    assert coverage.unit_type == "document" and coverage.unit_count == 1
    assert coverage.extracted_units == (0,)
    assert coverage.unsupported_units == () and coverage.empty_units == ()
    assert any("OCR" in note for note in coverage.limitations)


def test_ocr_block_geometry_resolves_into_server_citations(ocr_ready):
    png, _, _ = text_png(["Citation marker 6208."])
    result = parse(png, "image.png")
    block = next(block for block in result.blocks if "6208" in block.raw_text)
    span = ChunkSpan(source=result.source, block_id=block.block_id, char_start=0, char_end=len(block.raw_text))
    pack = EvidencePack(
        scope=Scope(user_id=result.owner_id, sources=(result.source,)),
        plan=RetrievalPlan(original_query="marker", intent="lookup"),
        passages=(EvidencePassage(evidence_id="E1", block=block, span=span, quote=block.raw_text),),
    )
    citation = pack.citation_for("E1")
    assert (citation.page_index, citation.page_size, citation.bbox) == (0, block.page_size, block.bbox)


def test_image_validation_rejects_malformed_mismatched_and_oversized_files(ocr_ready, monkeypatch):
    png, _, _ = text_png(["Mismatch marker."])
    with pytest.raises(ValueError):
        parse(png, "scan.jpg")
    with pytest.raises(ValueError):
        parse(b"not an image", "scan.png")
    with pytest.raises(ValueError):
        parse(png, "scan.gif")
    monkeypatch.setattr(config, "OCR_MAX_IMAGE_PIXELS", 100)
    with pytest.raises(ValueError, match="pixel"):
        parse(png, "scan.png")


def test_ocr_extraction_caps_are_enforced(ocr_ready, monkeypatch):
    from app.rag.ingestion import parsing
    png, _, _ = text_png(["Long OCR text for the limit."])
    monkeypatch.setattr(parsing, "MAX_EXTRACTION_CHARS_PER_PAGE", 5)
    with pytest.raises(ValueError, match="text extraction limit"):
        parse(png, "scan.png")
    with pytest.raises(ValueError, match="text extraction limit"):
        parse(mixed_scanned_pdf(), "scan.pdf")


def test_missing_ocr_engine_is_reported_as_coverage_not_crash(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "OCR_BIN", str(tmp_path / "missing-tesseract"))
    png, _, _ = text_png(["Unavailable engine marker."])
    image = parse(png, "scan.png")
    assert image.blocks == ()
    assert image.coverage.extracted_units == () and image.coverage.unsupported_units == (0,)
    assert any("unavailable" in note.lower() and "OCR" in note for note in image.coverage.limitations)
    scanned, _, _ = text_png(["Scanned page marker."])
    with fitz.open() as doc:
        doc.new_page(width=600, height=300).insert_text((40, 90), "Native page.", fontsize=24)
        image_page(doc, scanned)
        pdf = parse(doc.tobytes(), "scan.pdf")
    assert pdf.coverage.extracted_units == (0,)
    assert pdf.coverage.unsupported_units == (1,)
    assert any("unavailable" in note.lower() and "page 2" in note.lower() for note in pdf.coverage.limitations)


def test_ocr_timeout_and_output_limit_are_bounded(monkeypatch, tmp_path, ocr_ready):
    png, _, _ = text_png(["Timeout marker."])
    script = tmp_path / "slow-ocr"
    script.write_text("#!/bin/sh\nexec sleep 2\n")
    script.chmod(0o755)
    monkeypatch.setattr(config, "OCR_BIN", str(script))
    monkeypatch.setattr(config, "OCR_TIMEOUT_SECONDS", 0.1)
    timed_out = parse(png, "scan.png")
    assert timed_out.blocks == () and timed_out.coverage.unsupported_units == (0,)
    assert any("could not be read" in note and "timed out" in note for note in timed_out.coverage.limitations)
    monkeypatch.setattr(config, "OCR_BIN", ocr_ready)
    monkeypatch.setattr(config, "OCR_TIMEOUT_SECONDS", 20)
    monkeypatch.setattr(config, "OCR_MAX_OUTPUT_BYTES", 16)
    limited = parse(png, "scan.png")
    assert limited.blocks == () and limited.coverage.unsupported_units == (0,)
    assert any("could not be read" in note and "output" in note for note in limited.coverage.limitations)


def test_v2_scanned_pdf_persists_ocr_coverage_and_owner_isolation(rag_v2_dsn, tmp_path, ocr_ready):
    import asyncio
    from app.rag import runtime as runtime_module
    from app.rag.contracts import ChunkEmbedding
    from app.rag.migrations import apply_migrations
    from app.rag.originals import FileOriginalStore
    from app.rag.storage import PostgresRAGStorage

    class Embeddings:
        revision = "synthetic-ocr-embedding-v1"

        async def embed_chunks(self, children, metadata):
            return tuple(ChunkEmbedding(
                chunk_id=child.chunk_id, model_id=metadata.embedding_model,
                revision=metadata.embedding_revision, vector=(1.0,) + (0.0,) * 767,
            ) for child in children)

        async def embed_query(self, query, metadata):
            return None

    data = mixed_scanned_pdf()

    async def run():
        await apply_migrations(rag_v2_dsn)
        storage = PostgresRAGStorage(rag_v2_dsn)
        runtime = runtime_module.RAGv2Runtime(
            storage, FileOriginalStore(tmp_path / "originals"), Embeddings(), None,
            embedding_revision=Embeddings.revision,
        )
        try:
            info = await runtime.ingest_document("alice", "mixed-scan.pdf", "application/pdf", data)
            assert info.state == "partial"
            assert info.coverage.extracted_units == (0, 1)
            assert info.coverage.unsupported_units == (2,)
            assert any("Page 3" in note for note in info.coverage.limitations)
            listed = await runtime.list_documents("alice")
            assert [(source.document_id, source.state, source.coverage) for source in listed] == [
                (info.document_id, "partial", info.coverage),
            ]
            scope = await storage.resolve_scope("alice", None, [info.document_id])
            blocks = await storage.fetch_source_blocks(scope, info.document_id)
            ocr_blocks = [block for block in blocks if block.extraction_method == "ocr"]
            assert ocr_blocks and any("7723" in block.raw_text for block in ocr_blocks)
            assert all(block.page_index == 1 and block.bbox and block.page_size == (600, 300)
                       for block in ocr_blocks)
            assert await runtime.list_documents("bob") == ()
            with pytest.raises(LookupError):
                await runtime.original_path("bob", info.document_id)
            path, downloaded = await runtime.original_path("alice", info.document_id)
            assert path.read_bytes() == data and downloaded.metadata.filename == "mixed-scan.pdf"
            await runtime.delete_document("alice", info.document_id)
            assert await runtime.list_documents("alice") == ()
        finally:
            await storage.close()

    asyncio.run(run())
