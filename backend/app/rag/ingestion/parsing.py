"""Bounded native parsers. Unsupported visual content is coverage, not evidence.

PDF reading order supports native single/two-column bands with wide separators,
not arbitrary layouts. Capability bounds are not per-source extraction gaps.
"""

import hashlib
import io
import json
import posixpath
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

from app import ocr
from app.config import (
    MAX_EXTRACTION_CHARS_PER_PAGE, MAX_FILE_SIZE_BYTES, MAX_PAGES_PER_DOCUMENT, MAX_TOTAL_EXTRACTION_CHARS,
    SUPPORTED_EXTENSIONS,
)
from app.rag.contracts import CoverageReport, ParsedDocument, SourceBlock, SourceRef

PARSER_VERSION = "native-ocr-blocks-v2"
MAX_ARCHIVE_BYTES = 100 * 1024 * 1024
MAX_ARCHIVE_MEMBERS = 10000
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
P = "{http://schemas.openxmlformats.org/presentationml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"


class _Blocks:
    def __init__(self, source, owner):
        self.source, self.owner = source, owner
        self.blocks = []
        self.chars = 0

    def add(self, text, **location):
        self.chars += len(text)
        if self.chars > MAX_TOTAL_EXTRACTION_CHARS:
            raise ValueError("Document exceeds the total extraction text limit")
        if not text.strip():
            return
        identity = json.dumps(
            [PARSER_VERSION, self.owner, self.source.model_dump(), len(self.blocks), text, location],
            ensure_ascii=False, sort_keys=True,
        )
        self.blocks.append(SourceBlock(
            source=self.source, owner_id=self.owner,
            block_id=hashlib.sha256(identity.encode()).hexdigest(),
            order=len(self.blocks), raw_text=text, **location,
        ))


def parse_document(data: bytes, filename: str, source: SourceRef, owner_id: str) -> ParsedDocument:
    """Extract authorized bytes in memory, retaining source-provided version identity."""
    extension = Path(filename.replace("\\", "/")).suffix.lower().lstrip(".")
    if extension not in SUPPORTED_EXTENSIONS:
        raise ValueError("Unsupported file type")
    if not data:
        raise ValueError("File is empty")
    if len(data) > MAX_FILE_SIZE_BYTES:
        raise ValueError("File exceeds the upload size limit")
    blocks = _Blocks(source, owner_id)
    try:
        if extension == "pdf":
            import fitz
            try:
                coverage = _pdf(data, blocks)
            except fitz.mupdf.FzErrorBase as exc:
                raise ValueError("Malformed PDF document") from exc
        elif extension in ("png", "jpg", "jpeg"):
            coverage = _image(data, extension, blocks)
        elif extension in ("docx", "pptx"):
            coverage = _office(data, extension, blocks)
        else:
            if extension == "rtf":
                if not data.lstrip().startswith(b"{\\rtf"):
                    raise ValueError("Malformed RTF document")
                from striprtf.striprtf import rtf_to_text
                text = rtf_to_text(data.decode("latin-1"), errors="strict")
            else:
                text = data.decode("utf-8-sig", errors="strict")
            _text(text, extension, blocks)
            coverage = _coverage("document", 1, [0] if blocks.blocks else [], [], [])
    except ValueError:
        raise
    except (UnicodeError, ET.ParseError, zipfile.BadZipFile, RuntimeError, KeyError,
            OSError, EOFError, IndexError, NotImplementedError) as exc:
        raise ValueError(f"Malformed or unsupported {extension.upper()} document") from exc
    return ParsedDocument(source=source, owner_id=owner_id, blocks=tuple(blocks.blocks), coverage=coverage)


def _coverage(kind, count, extracted, unsupported, limitations):
    used = set(extracted) | set(unsupported)
    return CoverageReport(
        unit_type=kind, unit_count=count, extracted_units=tuple(extracted),
        unsupported_units=tuple(unsupported), empty_units=tuple(i for i in range(count) if i not in used),
        limitations=tuple(dict.fromkeys(limitations)),
    )


def _image(data, extension, blocks):
    try:
        prepared = ocr.prepare_image(data, extension)
    except ocr.OcrImageError as exc:
        raise ValueError(str(exc)) from exc
    result = ocr.recognize(prepared.data)
    if result.blocks:
        extracted_chars = sum(len(item.text) for item in result.blocks)
        if extracted_chars > MAX_EXTRACTION_CHARS_PER_PAGE:
            raise ValueError("Image exceeds the text extraction limit")
        width, height = float(prepared.width), float(prepared.height)
        before = len(blocks.blocks)
        for position, item in enumerate(result.blocks):
            x0, y0, x1, y1 = item.bbox
            x0, x1 = max(0.0, min(x0, width)), max(0.0, min(x1, width))
            y0, y1 = max(0.0, min(y0, height)), max(0.0, min(y1, height))
            if not (x0 < x1 and y0 < y1):
                continue
            blocks.add(
                item.text, extraction_method="ocr", page_index=0, page_label="1",
                page_size=(width, height), rotation=0, bbox=(x0, y0, x1, y1),
                paragraph_anchor=f"ocr:image:{position}", content_type="text",
            )
        if len(blocks.blocks) > before:
            return _coverage("document", 1, [0], [], [ocr.extracted_image_note()])
    return _coverage("document", 1, [], [0], [ocr.failure_note(result.failure, "The image")])


def _text(text, extension, blocks):
    if len(text) > MAX_TOTAL_EXTRACTION_CHARS:
        raise ValueError("Document exceeds the total extraction text limit")
    sections, pending, fence = [], "", None
    # Separators belong to the preceding paragraph: concatenation recovers extraction exactly.
    pattern = r"[^\n]*(?:\n|$)" if extension == "md" else r"[\s\S]+?(?:\n[ \t]*\n+|$)"
    for match in re.finditer(pattern, text):
        raw = match.group()
        if not raw:
            continue
        in_fence = fence is not None
        marker = re.match(r"^[ \t]{0,3}(`{3,}|~{3,})(.*)", raw) if extension == "md" else None
        if marker:
            if fence is None:
                fence = (marker[1][0], len(marker[1]))
            elif marker[1][0] == fence[0] and len(marker[1]) >= fence[1] and not marker[2].strip():
                fence = None
        heading = re.match(r"^[ \t]{0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n)?$", raw) if extension == "md" and not in_fence and not marker else None
        underline = re.fullmatch(r"[ \t]{0,3}(=+|-+)[ \t]*(?:\r?\n)?", raw) if extension == "md" and not in_fence and not marker else None
        if underline and blocks.blocks:
            previous = blocks.blocks[-1]
            if (previous.content_type == "text" and not previous.raw_text.endswith(("\n\n", "\r\n\r\n"))
                    and previous.paragraph_anchor.endswith(f":{match.start()}")
                    and len(previous.raw_text.strip().splitlines()) == 1):
                level = 1 if underline[1][0] == "=" else 2
                sections = sections[:level - 1] + [previous.raw_text.strip()]
                blocks.blocks.pop()
                blocks.chars -= len(previous.raw_text)
                start = previous.paragraph_anchor.split(":")[1]
                blocks.add(previous.raw_text + raw, paragraph_anchor=f"chars:{start}:{match.end()}",
                           content_type="heading", section_path=tuple(sections))
                continue
        if heading:
            level = len(heading[1])
            sections = sections[:level - 1] + [heading[2].strip()]
        # Keep blank lines with their adjacent block, not as fabricated evidence.
        if not raw.strip():
            if blocks.blocks:
                previous = blocks.blocks.pop()
                blocks.chars -= len(previous.raw_text)
                location = previous.model_dump(exclude={"source", "owner_id", "block_id", "raw_text", "order"})
                start = previous.paragraph_anchor.split(":")[1]
                location["paragraph_anchor"] = f"chars:{start}:{match.end()}"
                blocks.add(previous.raw_text + raw, **location)
            else:
                pending += raw
            continue
        blocks.add(
            pending + raw, paragraph_anchor=f"chars:{match.start() - len(pending)}:{match.end()}",
            content_type="heading" if heading else "text", section_path=tuple(sections),
        )
        pending = ""


def _xml(archive, name):
    raw = archive.read(name)
    # Reject DTD/entity syntax in all XML encodings, rather than resolve anything.
    if b"<!DOCTYPE" in raw.upper().replace(b"\x00", b"") or b"<!ENTITY" in raw.upper().replace(b"\x00", b""):
        raise ValueError("Office XML DTD/entities are unsupported")
    return ET.fromstring(raw)


def _office(data, extension, blocks):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        infos = archive.infolist()
        if len(infos) > MAX_ARCHIVE_MEMBERS:
            raise ValueError("Office archive exceeds the member count limit")
        if sum(info.file_size for info in infos) > MAX_ARCHIVE_BYTES:
            raise ValueError("Expanded Office document exceeds the size limit")
        if len({info.filename for info in infos}) != len(infos):
            raise ValueError("Duplicate Office archive members")
        if any(info.flag_bits & 1 for info in infos):
            raise ValueError("Encrypted Office archives are unsupported")
        if extension == "docx":
            return _docx(archive, blocks)
        return _pptx(archive, blocks)


def _word_text(element):
    parts = []
    for node in element.iter():
        if node.tag == W + "t":
            parts.append(node.text or "")
        elif node.tag == W + "tab":
            parts.append("\t")
        elif node.tag in (W + "br", W + "cr"):
            parts.append("\n")
    return "".join(parts)


def _docx(archive, blocks):
    root = _xml(archive, "word/document.xml")
    body = root.find(W + "body")
    if body is None:
        raise ValueError("DOCX document body is missing")
    styles = {}
    if "word/styles.xml" in archive.namelist():
        for style in _xml(archive, "word/styles.xml").findall(W + "style"):
            styles[style.get(W + "styleId")] = style

    def heading_level(paragraph):
        properties = paragraph.find(W + "pPr")
        inherited = None
        seen = set()
        while properties is not None:
            level = properties.find(W + "outlineLvl")
            if level is not None:
                value = int(level.get(W + "val", "9"))
                return value + 1 if 0 <= value < 9 else None
            style_ref = properties.find(W + "pStyle")
            if style_ref is None:
                style_ref = properties.find(W + "basedOn")
            if style_ref is None and inherited is not None:
                style_ref = inherited.find(W + "basedOn")
            key = style_ref.get(W + "val") if style_ref is not None else None
            if not key or key in seen:
                return None
            seen.add(key)
            if re.fullmatch(r"Heading[1-9]", key, flags=re.I):
                return int(key[-1])
            style = styles.get(key)
            if style is None:
                return None
            inherited = style
            properties = style.find(W + "pPr")
            if properties is None:
                properties = style
        return None

    sections, limitations = [], []
    for index, node in enumerate(body):
        if node.tag == W + "p":
            text = _word_text(node)
            level = heading_level(node)
            if level and text.strip():
                sections = sections[:level - 1] + [text.strip()]
            blocks.add(text, paragraph_anchor=f"body:{index}", section_path=tuple(sections),
                       content_type="heading" if level else "text")
        elif node.tag == W + "tbl":
            rows = []
            cell_count = 0
            for row in node.findall(W + "tr"):
                cells = []
                for cell in row.findall(W + "tc"):
                    cells.append("\n".join(_word_text(p) for p in cell.findall(W + "p")))
                    gridspan = cell.find(f"{W}tcPr/{W}gridSpan")
                    if gridspan is not None:
                        span = int(gridspan.get(W + "val", "1"))
                        if not 1 <= span <= 1000:
                            raise ValueError("Invalid DOCX table grid span")
                        cell_count += span - 1
                        if cell_count > MAX_TOTAL_EXTRACTION_CHARS:
                            raise ValueError("DOCX table exceeds the extraction cell limit")
                        cells.extend([""] * (span - 1))
                        if span > 1:
                            limitations.append("DOCX merged cells retain explicit empty grid positions; visual geometry unavailable.")
                    if cell.find(f"{W}tcPr/{W}vMerge") is not None:
                        limitations.append("DOCX merged cells retain explicit empty grid positions; visual geometry unavailable.")
                    cell_count += 1
                    if cell_count > MAX_TOTAL_EXTRACTION_CHARS:
                        raise ValueError("DOCX table exceeds the extraction cell limit")
                rows.append(tuple(cells))
            if node.findall(f".//{W}tc/{W}tbl"):
                limitations.append("DOCX nested table layout is unsupported; outer cell paragraphs retained.")
            blocks.add("\n".join("\t".join(row) for row in rows), table_rows=tuple(rows),
                       paragraph_anchor=f"body:{index}:table", section_path=tuple(sections), content_type="table")
        elif node.tag != W + "sectPr":
            limitations.append("Unsupported DOCX body elements were not extracted.")
    if root.findall(".//" + W + "drawing") or root.findall(".//" + W + "pict"):
        limitations.append("DOCX embedded visuals require optional OCR/vision.")
    if root.findall(".//{http://schemas.openxmlformats.org/officeDocument/2006/math}oMath"):
        limitations.append("DOCX Office Math requires a dedicated equation parser; no equation was reconstructed.")
    if any(re.fullmatch(r"word/(?:header\d+|footer\d+|footnotes|endnotes)\.xml", name)
           for name in archive.namelist()):
        limitations.append("DOCX headers/footers and footnote/endnote parts are not extracted; body order only.")
    return _coverage("document", 1, [0] if blocks.blocks else [], [0] if limitations else [], limitations)


def _drawing_text(element):
    paragraphs = []
    for paragraph in element.iter(A + "p"):
        parts = []
        for node in paragraph.iter():
            if node.tag == A + "t":
                parts.append(node.text or "")
            elif node.tag == A + "br":
                parts.append("\n")
        paragraphs.append("".join(parts))
    return "\n".join(paragraphs)


def _slide_names(archive):
    root = _xml(archive, "ppt/presentation.xml")
    rels = _xml(archive, "ppt/_rels/presentation.xml.rels")
    relationships = {rel.get("Id"): rel for rel in rels.findall(REL + "Relationship")}
    names = []
    for node in root.findall(f"{P}sldIdLst/{P}sldId"):
        rel = relationships.get(node.get(R + "id"))
        if rel is None or rel.get("TargetMode") == "External":
            raise ValueError("Missing or external PPTX slide relationship")
        target = rel.get("Target", "")
        name = posixpath.normpath(posixpath.join("ppt", target)) if not target.startswith("/") else target[1:]
        if not re.fullmatch(r"ppt/slides/slide[^/]*\.xml", name):
            raise ValueError("Unsupported PPTX slide target")
        names.append(name)
    if len(names) != len(set(names)):
        raise ValueError("Duplicate PPTX slide relationships")
    return names


def _pptx(archive, blocks):
    names = _slide_names(archive)
    if len(names) > MAX_PAGES_PER_DOCUMENT:
        raise ValueError("Presentation exceeds the slide limit")
    extracted, unsupported, limitations = [], [], []
    for slide, name in enumerate(names):
        root = _xml(archive, name)
        tree = root.find(f"{P}cSld/{P}spTree")
        if tree is None:
            raise ValueError("PPTX slide shape tree is missing")
        before = len(blocks.blocks)
        before_chars = blocks.chars
        # Native position order, stable XML order on ties. Group transforms are not guessed.
        shapes = []
        visual = False
        for position, shape in enumerate(tree):
            if shape.tag in (P + "nvGrpSpPr", P + "grpSpPr"):
                continue
            if shape.tag in (P + "pic", P + "graphicFrame", P + "grpSp", P + "cxnSp"):
                visual |= shape.tag != P + "graphicFrame" or shape.find(".//" + A + "tbl") is None
            if shape.tag == P + "sp" and not _drawing_text(shape).strip():
                visual = True
            off = shape.find(".//" + A + "off")
            x, y = (int(off.get("x", "0")), int(off.get("y", "0"))) if off is not None else (0, 0)
            shapes.append((y, x, position, shape))
        for _, _, position, shape in sorted(shapes, key=lambda item: item[:3]):
            table = shape.find(".//" + A + "tbl") if shape.tag != P + "grpSp" else None
            location = dict(slide_number=slide + 1, paragraph_anchor=f"slide:{slide + 1}:shape:{position}")
            if table is not None:
                rows = tuple(tuple(_drawing_text(cell) for cell in row.findall(A + "tc"))
                             for row in table.findall(A + "tr"))
                if any(cell.get("gridSpan") or cell.get("rowSpan") or cell.get("hMerge") == "1" or cell.get("vMerge") == "1"
                       for cell in table.iter(A + "tc")):
                    visual = True
                    limitations.append("PPTX merged table geometry is unsupported; cells retained separately.")
                blocks.add("\n".join("\t".join(row) for row in rows),
                           table_rows=rows, content_type="table", **location)
            else:
                blocks.add(_drawing_text(shape), **location)
                if shape.tag == P + "grpSp":
                    limitations.append("PPTX grouped shape transforms are unsupported; native group text retained.")
            if blocks.chars - before_chars > MAX_EXTRACTION_CHARS_PER_PAGE:
                raise ValueError("Presentation slide exceeds the text extraction limit")
        if len(blocks.blocks) > before:
            extracted.append(slide)
        if visual:
            unsupported.append(slide)
            limitations.append("PPTX non-text visuals require optional OCR/vision; native text only.")
    return _coverage("slide", len(names), extracted, unsupported, limitations)


def _reading_order(items, width):
    """Conservative two-column bands separated by wide headings/tables."""
    middle = width / 2
    wide = sorted((item for item in items if item["bbox"][0] < middle < item["bbox"][2]),
                  key=lambda item: (item["bbox"][1], item["bbox"][0]))
    remaining = [item for item in items if item not in wide]
    ordered = []
    for separator in wide:
        band = [item for item in remaining if item["bbox"][1] < separator["bbox"][1]]
        remaining = [item for item in remaining if item not in band]
        ordered.extend(sorted(band, key=lambda item: (item["bbox"][0] >= middle, item["bbox"][1], item["bbox"][0])))
        ordered.append(separator)
    ordered.extend(sorted(remaining, key=lambda item: (item["bbox"][0] >= middle, item["bbox"][1], item["bbox"][0])))
    return ordered


def _pdf(data, blocks):
    import fitz

    extracted, unsupported, limitations = [], [], []
    ocr_pages = 0
    try:
        document = fitz.open(stream=data, filetype="pdf")
    except (fitz.FileDataError, fitz.EmptyFileError, fitz.mupdf.FzErrorBase) as exc:
        raise ValueError("Malformed PDF document") from exc
    with document:
        if document.needs_pass:
            raise ValueError("Encrypted PDFs are unsupported")
        if document.page_count > MAX_PAGES_PER_DOCUMENT:
            raise ValueError("PDF exceeds the page limit")
        sections, known_heading_sizes = [], []
        for index, page in enumerate(document):
            before = len(blocks.blocks)
            width, height = page.cropbox.width, page.cropbox.height
            native = page.get_text("dict", flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)
            items = []
            sizes = []
            page_chars = 0
            complex_layout = False
            for block in native["blocks"]:
                if block["type"] != 0:
                    continue
                lines = block.get("lines", [])
                text = "".join("".join(span["text"] for span in line["spans"]) + "\n" for line in lines)
                page_chars += len(text)
                if page_chars > MAX_EXTRACTION_CHARS_PER_PAGE:
                    raise ValueError("PDF page exceeds the text extraction limit")
                if not text.strip():
                    continue
                bbox = tuple(block["bbox"])
                anchor_bbox = bbox
                if not (0 <= bbox[0] < bbox[2] <= width and 0 <= bbox[1] < bbox[3] <= height):
                    complex_layout = True
                    anchor_bbox = None
                font_sizes = [span["size"] for line in lines for span in line["spans"] if span["text"].strip()]
                sizes.extend(font_sizes)
                complex_layout |= any(tuple(line.get("dir", (1, 0))) != (1, 0) for line in lines)
                items.append(dict(text=text, bbox=bbox, anchor_bbox=anchor_bbox,
                                  size=max(font_sizes, default=0), lines=len(lines)))
            table_regions = []
            try:
                # Unavailable native geometry cannot support reliable table/text deduplication.
                tables = [] if any(item["anchor_bbox"] is None for item in items) else page.find_tables().tables
            except (ValueError, RuntimeError):
                tables = []
                complex_layout = True
            for table in tables:
                rect = fitz.Rect(table.bbox)
                if not (0 <= rect.x0 < rect.x1 <= width and 0 <= rect.y0 < rect.y1 <= height):
                    complex_layout = True
                    continue
                # Merged/missing cells or crossing blocks need a layout worker, not guessed cell joins.
                if any(cell is None for row in table.rows for cell in row.cells):
                    complex_layout = True
                    continue
                intersecting = [item for item in items if fitz.Rect(item["bbox"]).intersects(rect)]
                if any(not rect.contains(fitz.Rect(item["bbox"])) for item in intersecting):
                    complex_layout = True
                    continue
                rows = tuple(tuple(cell or "" for cell in row) for row in table.extract())
                text = page.get_textbox(rect)
                if not text.strip() or not rows:
                    continue
                items = [item for item in items if item not in intersecting]
                items.append(dict(text=text, bbox=tuple(rect), anchor_bbox=tuple(rect),
                                  size=0, lines=0, table_rows=rows))
                table_regions.append(rect)
            # Retain all headers. Font hierarchy is deliberately native, not semantic inference.
            body_size = sorted(sizes)[len(sizes) // 2] if sizes else 0
            heading_sizes = sorted({item["size"] for item in items if item["lines"] == 1
                                    and item["size"] >= body_size * 1.2 and body_size > 0}, reverse=True)
            known_heading_sizes = sorted(set(known_heading_sizes + heading_sizes), reverse=True)
            for item in _reading_order(items, width):
                heading = item["size"] in heading_sizes and item["lines"] == 1
                if heading:
                    level = known_heading_sizes.index(item["size"])
                    sections = sections[:level] + [item["text"].strip()]
                blocks.add(
                    item["text"], page_index=index, page_label=page.get_label() or str(index + 1),
                    page_size=(width, height), rotation=page.rotation, bbox=item["anchor_bbox"],
                    section_path=tuple(sections), table_rows=item.get("table_rows", ()),
                    content_type="table" if "table_rows" in item else "heading" if heading else "text",
                )
            images = bool(page.get_image_info())
            drawings = any(not any(region.contains(fitz.Rect(drawing["rect"])) for region in table_regions)
                           for drawing in page.get_drawings())
            if len(blocks.blocks) > before:
                extracted.append(index)
                if images or drawings or complex_layout:
                    unsupported.append(index)
                if images or drawings:
                    limitations.append("PDF images/vector visuals require optional OCR/vision; only native text/tables extracted.")
                if complex_layout:
                    limitations.append("Complex/clipped PDF layout or merged table geometry is unsupported.")
                continue
            if images or drawings:
                result = ocr.recognize_pdf_page(page)
                if result.blocks:
                    ocr_chars = sum(len(item.text) for item in result.blocks)
                    if ocr_chars > MAX_EXTRACTION_CHARS_PER_PAGE:
                        raise ValueError("PDF page exceeds the text extraction limit")
                    page_before = len(blocks.blocks)
                    label = page.get_label() or str(index + 1)
                    for position, item in enumerate(result.blocks):
                        x0, y0, x1, y1 = item.bbox
                        if not (0 <= x0 < x1 <= width and 0 <= y0 < y1 <= height):
                            continue
                        blocks.add(
                            item.text, extraction_method="ocr", page_index=index, page_label=label,
                            page_size=(width, height), rotation=page.rotation,
                            bbox=(x0, y0, x1, y1), section_path=tuple(sections),
                            paragraph_anchor=f"ocr:page:{index}:block:{position}", content_type="text",
                        )
                    if len(blocks.blocks) > page_before:
                        extracted.append(index)
                        ocr_pages += 1
                        continue
                unsupported.append(index)
                limitations.append(ocr.failure_note(result.failure, f"Page {index + 1}"))
            elif complex_layout:
                unsupported.append(index)
                limitations.append("Complex/clipped PDF layout or merged table geometry is unsupported.")
        if ocr_pages:
            limitations.append(ocr.extracted_note(ocr_pages))
        return _coverage("page", document.page_count, extracted, unsupported, limitations)
