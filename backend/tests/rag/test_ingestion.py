"""Synthetic, offline acceptance checks for canonical native ingestion."""

import io
import socket
import sqlite3
import zipfile
import tempfile
from pathlib import Path

import fitz
import pytest
import tiktoken

from app.rag.contracts import CoverageReport, ParsedDocument, SourceBlock, SourceRef
from app.rag.ingestion import CHUNKER_VERSION, PARSER_VERSION, chunk_document, parse_document


SOURCE = SourceRef(document_id="synthetic", source_version="original-sha256")
ARTIFACTS = Path(tempfile.gettempdir()) / "opencode/rag-v2-ingestion-artifacts"


@pytest.fixture(scope="module")
def encoding():
    # Load already-cached BPE assets before the network guard.
    return tiktoken.get_encoding("cl100k_base")


@pytest.fixture(autouse=True)
def offline(monkeypatch, encoding):
    def forbidden(*args, **kwargs):
        raise AssertionError("Pure ingestion attempted network/SQL")
    monkeypatch.setattr(socket.socket, "connect", forbidden)
    monkeypatch.setattr(socket, "create_connection", forbidden)
    monkeypatch.setattr(sqlite3, "connect", forbidden)


def parse(data, filename):
    return parse_document(data, filename, SOURCE, "synthetic-owner")


def artifact(name, data):
    ARTIFACTS.mkdir(parents=True, exist_ok=True)
    (ARTIFACTS / name).write_bytes(data)
    return data


def office(parts):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, text in parts.items():
            archive.writestr(name, text)
    return stream.getvalue()


def native_pdf():
    with fitz.open() as doc:
        page = doc.new_page(width=600, height=800)
        page.insert_text((40, 40), "Wide heading", fontsize=22)
        page.insert_text((40, 100), "Left first\nLeft second", fontsize=11)
        page.insert_text((340, 100), "Right first\nRight second", fontsize=11)
        page.insert_text((40, 220), "E = mc^2", fontsize=11)
        page.set_rotation(90)
        doc.new_page(width=600, height=800)
        doc.set_page_labels([{"startpage": 0, "prefix": "A-", "style": "D", "firstpagenum": 7}])
        return doc.tobytes()


def test_pdf_physical_labels_geometry_order_formula_blank():
    data = artifact("native-two-column-rotated.pdf", native_pdf())
    result = parse(data, "synthetic.pdf")
    artifact("native-two-column-rotated.parsed.json", result.model_dump_json(indent=2).encode())
    blocks = result.blocks
    text = "\n".join(b.raw_text for b in blocks)
    assert text.index("Wide heading") < text.index("Left first") < text.index("Right first")
    assert text.index("Left second") < text.index("Right first")
    assert "E = mc^2" in text
    assert all(b.page_index == 0 and b.page_label == "A-7" for b in blocks)
    assert all(b.page_size == (600, 800) and b.rotation == 90 for b in blocks)
    assert all(b.bbox and b.section_path == ("Wide heading",) for b in blocks)
    assert blocks[0].content_type == "heading"
    assert result.coverage.extracted_units == (0,)
    assert result.coverage.empty_units == (1,)
    assert parse(data, "synthetic.pdf") == result


def test_complete_native_pdf_has_no_extraction_gaps():
    result = parse(native_pdf(), "complete.pdf")
    assert result.coverage.extracted_units == (0,)
    assert result.coverage.empty_units == (1,)
    assert result.coverage.unsupported_units == ()
    assert result.coverage.limitations == ()


@pytest.mark.parametrize("native_bbox", [(-5, 20, 100, 45), (450, 20, 550, 45)])
def test_out_of_page_native_box_keeps_formula_without_precise_anchor(monkeypatch, native_bbox):
    with fitz.open() as doc:
        page = doc.new_page(width=600, height=800)
        page.insert_text((60, 80), "E = mc^2")
        page.set_cropbox(fitz.Rect(20, 20, 420, 620))
        doc.set_page_labels([{"startpage": 0, "prefix": "Formula-", "style": "D"}])
        data = doc.tobytes()
    get_text = fitz.Page.get_text

    def out_of_page_text(page, option="text", *args, **kwargs):
        native = get_text(page, option, *args, **kwargs)
        if option == "dict":
            # Inject native geometry edge cases, including a wholly outside box.
            # Text itself is still extracted from the generated cropped PDF.
            native["blocks"][0]["bbox"] = native_bbox
        return native

    monkeypatch.setattr(fitz.Page, "get_text", out_of_page_text)
    result = parse(data, "cropped-formula.pdf")
    assert len(result.blocks) == 1
    block = result.blocks[0]
    assert block.raw_text == "E = mc^2\n"
    assert block.page_index == 0 and block.page_label == "Formula-1"
    assert block.page_size == (400, 600)
    assert block.bbox is None
    assert result.coverage.extracted_units == (0,)
    assert result.coverage.unsupported_units == (0,)
    assert result.coverage.empty_units == ()
    assert result.coverage.limitations


def test_pdf_image_coverage_and_no_fake_ready():
    with fitz.open() as doc:
        for text in ("", "Native caption"):
            page = doc.new_page()
            # A generated 2x2 RGB pixmap, never a real uploaded image.
            pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 2, 2), False)
            pix.clear_with(120)
            page.insert_image(fitz.Rect(30, 30, 130, 130), pixmap=pix)
            if text:
                page.insert_text((30, 170), text)
        data = artifact("scan-like-mixed.pdf", doc.tobytes())
    result = parse(data, "scan.pdf")
    assert result.coverage.unsupported_units == (0, 1)
    assert result.coverage.extracted_units == (1,)
    assert result.coverage.empty_units == ()
    assert result.coverage.limitations
    with fitz.open(stream=data, filetype="pdf") as doc:
        doc.delete_page(1)
        empty = parse(doc.tobytes(), "scan.pdf")
    assert not empty.blocks
    assert chunk_document(empty, "Scan", tiktoken.get_encoding("cl100k_base")) == ()


def test_native_pdf_table_rows_not_duplicated():
    with fitz.open() as doc:
        page = doc.new_page()
        for x in (50, 200, 350):
            page.draw_line((x, 50), (x, 150))
        for y in (50, 100, 150):
            page.draw_line((50, y), (350, y))
        for point, text in [((60, 75), "Name"), ((210, 75), "Value"),
                            ((60, 125), "Energy"), ((210, 125), "42")]:
            page.insert_text(point, text)
        data = artifact("native-table.pdf", doc.tobytes())
    result = parse(data, "table.pdf")
    tables = [b for b in result.blocks if b.content_type == "table"]
    assert len(tables) == 1
    assert tables[0].table_rows == (("Name", "Value"), ("Energy", "42"))
    assert sum(b.raw_text.count("Energy") for b in result.blocks) == 1
    assert tables[0].bbox == (50, 50, 350, 150)


def test_docx_heading_and_table_interleave():
    from docx import Document
    doc = Document()
    doc.add_heading("Chapter", 1)
    doc.add_paragraph("Before table")
    table = doc.add_table(rows=2, cols=2)
    for row, values in zip(table.rows, (("Symbol", "Meaning"), ("x", "Value"))):
        for cell, value in zip(row.cells, values):
            cell.text = value
    doc.add_heading("Detail", 2)
    doc.add_paragraph("After table")
    stream = io.BytesIO()
    doc.save(stream)
    result = parse(artifact("heading-table.docx", stream.getvalue()), "test.docx")
    assert [b.content_type for b in result.blocks] == ["heading", "text", "table", "heading", "text"]
    assert result.blocks[-1].section_path == ("Chapter", "Detail")
    assert result.blocks[2].table_rows == (("Symbol", "Meaning"), ("x", "Value"))
    assert all(b.paragraph_anchor and b.page_index is None for b in result.blocks)


def test_docx_custom_heading_style_and_unsupported_math_header():
    from docx import Document
    from docx.enum.style import WD_STYLE_TYPE
    from docx.oxml import OxmlElement
    doc = Document()
    doc.add_heading("Chapter", 1)
    style = doc.styles.add_style("Custom Detail", WD_STYLE_TYPE.PARAGRAPH)
    style.base_style = doc.styles["Heading 2"]
    style.paragraph_format.keep_with_next = True
    doc.add_paragraph("Detail", style=style)
    doc.add_paragraph("Body")
    doc.sections[0].header.paragraphs[0].text = "Header material"
    math = OxmlElement("m:oMath")
    doc.paragraphs[-1]._p.append(math)
    stream = io.BytesIO()
    doc.save(stream)
    parsed = parse(stream.getvalue(), "custom.docx")
    assert parsed.blocks[1].content_type == "heading"
    assert parsed.blocks[-1].section_path == ("Chapter", "Detail")
    assert parsed.coverage.unsupported_units == (0,)
    assert any("header" in limitation.lower() for limitation in parsed.coverage.limitations)
    assert any("math" in limitation.lower() for limitation in parsed.coverage.limitations)


def test_pptx_slides_shape_order_table_and_image_only():
    ns = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
    shape = lambda text, x, y: f'<p:sp><p:spPr><a:xfrm><a:off x="{x}" y="{y}"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:t>{text}</a:t></a:r></a:p></p:txBody></p:sp>'
    presentation = '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="r2"/><p:sldId id="257" r:id="r1"/></p:sldIdLst></p:presentation>'
    rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Target="slides/slide1.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide"/><Relationship Id="r2" Target="slides/slide2.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide"/></Relationships>'
    data = office({
        "ppt/presentation.xml": presentation,
        "ppt/_rels/presentation.xml.rels": rels,
        "ppt/slides/slide2.xml": f'<p:sld {ns}><p:cSld><p:spTree>{shape("Bottom", 0, 100)}{shape("Top", 0, 0)}<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr><a:tc><a:txBody><a:p><a:r><a:t>Cell</a:t></a:r></a:p></a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame></p:spTree></p:cSld></p:sld>',
        "ppt/slides/slide1.xml": f'<p:sld {ns}><p:cSld><p:spTree><p:pic/></p:spTree></p:cSld></p:sld>',
    })
    result = parse(artifact("slides-image-table.pptx", data), "test.pptx")
    assert all(b.slide_number == 1 and b.page_index is None for b in result.blocks)
    texts = [b.raw_text for b in result.blocks]
    assert texts.index("Top") < texts.index("Bottom")
    assert any(b.table_rows == (("Cell",),) for b in result.blocks)
    assert result.coverage.extracted_units == (0,)
    assert result.coverage.unsupported_units == (1,)


@pytest.mark.parametrize(("filename", "data", "expected"), [
    ("test.txt", b"First line\nsecond line\n\nNext paragraph\n", "First line\nsecond line\n\nNext paragraph\n"),
    ("test.md", b"# Chapter\n\nAlpha\n\n## Detail\n\nBeta\n", "# Chapter\n\nAlpha\n\n## Detail\n\nBeta\n"),
    ("test.rtf", br"{\rtf1\ansi Alpha\par Beta}", "Alpha\nBeta"),
])
def test_text_formats_exact_extraction_and_anchors(filename, data, expected):
    result = parse(data, filename)
    assert "".join(b.raw_text for b in result.blocks) == expected
    assert all(b.paragraph_anchor and b.page_index is None for b in result.blocks)
    if filename.endswith(".md"):
        assert result.blocks[-1].section_path == ("Chapter", "Detail")


@pytest.mark.parametrize(("data", "filename"), [(b"", "x.txt"), (b"data", "x.exe"),
    (b"not a pdf", "x.pdf"), (b"not a zip", "x.docx"), (b"garbage", "x.rtf"),
    (b"\xff", "x.txt"), (office({"word/document.xml": '<!DOCTYPE x [<!ENTITY x "oops">]><x>&x;</x>'}), "x.docx")])
def test_predictable_malformed_inputs(data, filename):
    with pytest.raises(ValueError):
        parse(data, filename)


def test_caps_and_encryption(monkeypatch):
    from app.rag.ingestion import parsing
    monkeypatch.setattr(parsing, "MAX_FILE_SIZE_BYTES", 3)
    with pytest.raises(ValueError, match="size"):
        parse(b"1234", "x.txt")
    monkeypatch.setattr(parsing, "MAX_FILE_SIZE_BYTES", 1000000)
    monkeypatch.setattr(parsing, "MAX_TOTAL_EXTRACTION_CHARS", 3)
    with pytest.raises(ValueError, match="text|extraction"):
        parse(b"1234", "x.txt")
    monkeypatch.setattr(parsing, "MAX_TOTAL_EXTRACTION_CHARS", 200000)
    monkeypatch.setattr(parsing, "MAX_PAGES_PER_DOCUMENT", 1)
    with pytest.raises(ValueError, match="page"):
        parse(native_pdf(), "x.pdf")
    with fitz.open() as doc:
        doc.new_page()
        encrypted = doc.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256, owner_pw="owner", user_pw="secret")
    with pytest.raises(ValueError, match="[Ee]ncrypted"):
        parse(encrypted, "x.pdf")


def test_office_archive_caps_and_external_slide_relationship(monkeypatch):
    from app.rag.ingestion import parsing
    monkeypatch.setattr(parsing, "MAX_ARCHIVE_BYTES", 50)
    with pytest.raises(ValueError, match="expan|size"):
        parse(office({"word/document.xml": " " * 100}), "x.docx")
    monkeypatch.setattr(parsing, "MAX_ARCHIVE_BYTES", 100000)
    monkeypatch.setattr(parsing, "MAX_ARCHIVE_MEMBERS", 1)
    with pytest.raises(ValueError, match="member"):
        parse(office({"a": "", "b": ""}), "x.docx")


def test_pptx_external_slide_fails_without_fetching():
    data = office({
        "ppt/presentation.xml": f'<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId r:id="r1"/></p:sldIdLst></p:presentation>',
        "ppt/_rels/presentation.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Target="https://example.invalid/slide.xml" TargetMode="External"/></Relationships>',
    })
    with pytest.raises(ValueError, match="external"):
        parse(data, "x.pptx")


def test_pptx_native_shape_only_is_not_a_blank_slide():
    data = office({
        "ppt/presentation.xml": '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId r:id="r1"/></p:sldIdLst></p:presentation>',
        "ppt/_rels/presentation.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Target="slides/slide1.xml"/></Relationships>',
        "ppt/slides/slide1.xml": '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:spPr><a:prstGeom prst="ellipse"/></p:spPr></p:sp></p:spTree></p:cSld></p:sld>',
    })
    parsed = parse(data, "x.pptx")
    assert parsed.coverage.unsupported_units == (0,)
    assert not parsed.coverage.empty_units
    assert not parsed.blocks


def test_text_leading_blank_and_anchors_match_extraction():
    text = "\n\n# Chapter\n\nBody\n"
    parsed = parse(text.encode(), "x.md")
    assert "".join(b.raw_text for b in parsed.blocks) == text
    for block in parsed.blocks:
        _, start, end = block.paragraph_anchor.split(":")
        assert text[int(start):int(end)] == block.raw_text


def test_markdown_fences_do_not_leak_sections_and_setext_headings():
    text = "# Chapter\n\n```python\n# Not a heading\n```\n\nDetail\n------\nBody\n"
    parsed = parse(text.encode(), "x.md")
    assert "".join(b.raw_text for b in parsed.blocks) == text
    code = next(b for b in parsed.blocks if "Not a heading" in b.raw_text)
    assert code.content_type == "text" and code.section_path == ("Chapter",)
    assert parsed.blocks[-1].section_path == ("Chapter", "Detail")
    detail = next(b for b in parsed.blocks if b.raw_text.startswith("Detail"))
    assert detail.content_type == "heading"


def test_pdf_wide_heading_bands_and_cross_page_sections():
    with fitz.open() as doc:
        page = doc.new_page(width=600, height=800)
        page.insert_text((40, 40), "A wide chapter heading that spans both columns", fontsize=20)
        page.insert_text((40, 100), "Left alpha")
        page.insert_text((340, 100), "Right alpha")
        page.insert_text((40, 200), "A wide second heading that spans both columns", fontsize=20)
        page.insert_text((40, 260), "Left beta")
        page.insert_text((340, 260), "Right beta")
        doc.new_page(width=600, height=800).insert_text((40, 50), "Continued on next page")
        data = artifact("wide-heading-bands.pdf", doc.tobytes())
    parsed = parse(data, "x.pdf")
    text = "\n".join(b.raw_text for b in parsed.blocks)
    assert text.index("Left alpha") < text.index("Right alpha") < text.index("second heading")
    assert text.index("second heading") < text.index("Left beta") < text.index("Right beta")
    assert parsed.blocks[-1].section_path == ("A wide second heading that spans both columns",)


def test_pdf_per_page_cap(monkeypatch):
    from app.rag.ingestion import parsing
    monkeypatch.setattr(parsing, "MAX_EXTRACTION_CHARS_PER_PAGE", 3)
    with pytest.raises(ValueError, match="page.*text|text.*page"):
        parse(native_pdf(), "x.pdf")


def document(blocks):
    return ParsedDocument(source=SOURCE, owner_id="synthetic-owner", blocks=tuple(
        SourceBlock(source=SOURCE, owner_id="synthetic-owner", block_id=f"block-{i}",
                    order=i, raw_text=text, section_path=section, content_type=kind)
        for i, (text, section, kind) in enumerate(blocks)
    ), coverage=CoverageReport(unit_type="document", unit_count=1, extracted_units=(0,)))


def original(chunk, parsed):
    blocks = {b.block_id: b.raw_text for b in parsed.blocks}
    return "\n\n".join(blocks[s.block_id][s.char_start:s.char_end] for s in chunk.spans)


def test_chunk_bpe_unicode_exact_spans_stable_parent_links_and_overlap(encoding):
    text = ("αβ🙂漢字 e\u0301 = x²\n" * 500)
    parsed = document([(text, ("Unicode",), "text")])
    chunks = chunk_document(parsed, "Exact source", encoding)
    artifact("unicode-chunks.json", (
        '{"parsed":' + parsed.model_dump_json() + ',"chunks":[' +
        ",".join(chunk.model_dump_json() for chunk in chunks) + "]}"
    ).encode())
    assert chunks == chunk_document(parsed, "Exact source", encoding)
    assert PARSER_VERSION and CHUNKER_VERSION
    parents = {c.chunk_id: c for c in chunks if c.kind == "parent"}
    children = [c for c in chunks if c.kind == "child"]
    covered = set()
    overlap = False
    previous = None
    for chunk in chunks:
        assert chunk.token_count == len(encoding.encode(chunk.retrieval_text))
        assert chunk.token_count <= (1200 if chunk.kind == "parent" else 350)
        excerpt = original(chunk, parsed)
        assert chunk.retrieval_text.endswith(excerpt)
        assert "\ufffd" not in excerpt
        assert "Exact source" not in excerpt
        assert len({(s.block_id, i) for s in chunk.spans for i in range(s.char_start, s.char_end)}) == sum(s.char_end - s.char_start for s in chunk.spans)
        if chunk.kind == "child":
            parent = parents[chunk.parent_id]
            for span in chunk.spans:
                assert any(p.block_id == span.block_id and p.char_start <= span.char_start < span.char_end <= p.char_end for p in parent.spans)
                covered.update(range(span.char_start, span.char_end))
            if previous and previous.parent_id == chunk.parent_id:
                overlap |= previous.spans[-1].char_end > chunk.spans[0].char_start
            previous = chunk
    assert covered == set(range(len(text)))
    assert overlap and len(children) > 2
    changed = parsed.model_copy(update={"source": SourceRef(document_id="synthetic", source_version="new") ,
        "blocks": tuple(b.model_copy(update={"source": SourceRef(document_id="synthetic", source_version="new")}) for b in parsed.blocks)})
    assert {c.chunk_id for c in chunk_document(changed, "Exact source", encoding)}.isdisjoint(c.chunk_id for c in chunks)


def test_section_boundaries_short_formula_list_table_units(encoding):
    parsed = document([
        ("Chapter A", ("A",), "heading"), ("E = mc²", ("A",), "equation"),
        ("- first\n- second", ("A",), "text"),
        ("Chapter B", ("B",), "heading"), ("Different subject", ("B",), "text"),
    ])
    chunks = chunk_document(parsed, "Course", encoding)
    for chunk in chunks:
        sections = {parsed.blocks[int(s.block_id.split("-")[1])].section_path for s in chunk.spans}
        assert len(sections) == 1
        for s in chunk.spans:
            assert s.char_start == 0 and s.char_end == len(parsed.blocks[int(s.block_id.split("-")[1])].raw_text)
    assert len({c.chunk_id for c in chunks}) == len(chunks)


def test_long_table_header_is_retrieval_only(encoding):
    block = SourceBlock(source=SOURCE, owner_id="synthetic-owner", block_id="table", order=0,
        raw_text="Symbol\tValue\n" + "x\t1234567890\n" * 300, content_type="table",
        table_rows=(("Symbol", "Value"),) + (("x", "1234567890"),) * 300)
    parsed = ParsedDocument(source=SOURCE, owner_id="synthetic-owner", blocks=(block,),
        coverage=CoverageReport(unit_type="document", unit_count=1, extracted_units=(0,)))
    chunks = chunk_document(parsed, "Table", encoding)
    later = next(c for c in chunks if c.kind == "child" and c.spans[0].char_start > 50)
    assert "Symbol" in later.retrieval_text
    assert "Symbol" not in original(later, parsed)
    assert all(c.token_count <= (350 if c.kind == "child" else 1200) for c in chunks)


@pytest.mark.parametrize("budgets", [
    {"child_tokens": 0}, {"parent_tokens": 10}, {"overlap_tokens": -1},
    {"overlap_tokens": 350}, {"child_tokens": 400, "parent_tokens": 350},
    {"child_tokens": True}, {"child_tokens": 10.5},
])
def test_invalid_chunk_budgets(encoding, budgets):
    with pytest.raises(ValueError):
        chunk_document(document([("Text", (), "text")]), "Title", encoding, **budgets)


def test_metadata_budget_and_untrusted_special_tokens(encoding):
    parsed = document([("<|endoftext|> Keep literal source", (), "text")])
    chunks = chunk_document(parsed, "Safe", encoding)
    assert "<|endoftext|>" in original(chunks[-1], parsed)
    with pytest.raises(ValueError, match="metadata|budget"):
        chunk_document(parsed, "long title " * 1000, encoding)
