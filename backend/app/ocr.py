"""Bounded local OCR using a configured Tesseract-compatible CLI.

Images are piped through stdin/stdout with a minimal environment, no shell and
no temporary files; missing engines, timeouts and oversized output become
coverage warnings instead of fabricated text. Pixel boxes are converted to
unrotated PDF page points by callers through ``recognize_pdf_page``.
"""

from __future__ import annotations

import io
import math
import os
import subprocess
from dataclasses import dataclass

from app import config


class OcrImageError(ValueError):
    """A malformed, mismatched or oversized image supplied for OCR."""


@dataclass(frozen=True)
class OcrBlock:
    text: str
    bbox: tuple[float, float, float, float]


@dataclass(frozen=True)
class OcrResult:
    blocks: tuple[OcrBlock, ...]
    failure: str | None = None


@dataclass(frozen=True)
class PreparedImage:
    data: bytes
    width: int
    height: int


def prepare_image(data: bytes, extension: str) -> PreparedImage:
    """Validate PNG/JPEG bytes, honor EXIF orientation, and re-encode for OCR."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    expected = {"png": "PNG", "jpg": "JPEG", "jpeg": "JPEG"}.get(extension)
    if expected is None:
        raise OcrImageError("Unsupported image type.")
    limit = config.OCR_MAX_IMAGE_PIXELS
    try:
        with Image.open(io.BytesIO(data)) as opened:
            if opened.format != expected:
                raise OcrImageError("Image format does not match the file extension.")
            width, height = opened.size
            if width < 1 or height < 1:
                raise OcrImageError("Malformed image dimensions.")
            if width * height > limit:
                raise OcrImageError("Image exceeds the pixel limit.")
            image = ImageOps.exif_transpose(opened)
            if image.width * image.height > limit:
                raise OcrImageError("Image exceeds the pixel limit.")
            if image.mode in ("RGBA", "LA") or (
                image.mode == "P" and "transparency" in image.info
            ):
                rgba = image.convert("RGBA")
                background = Image.new("RGB", rgba.size, "white")
                background.paste(rgba, mask=rgba.getchannel("A"))
                image = background
            elif image.mode not in ("RGB", "L"):
                image = image.convert("RGB")
            stream = io.BytesIO()
            image.save(stream, format="PNG")
            return PreparedImage(stream.getvalue(), image.width, image.height)
    except OcrImageError:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError) as exc:
        raise OcrImageError("Malformed image file.") from exc


def failure_note(failure: str | None, subject: str) -> str:
    """Explain why a page or image produced no OCR text."""
    if failure == "unavailable":
        return f"{subject} could not be read by OCR: the local OCR engine is unavailable."
    if failure == "timeout":
        return f"{subject} could not be read by OCR: the OCR engine timed out."
    if failure == "output_limit":
        return f"{subject} could not be read by OCR: engine output exceeded the configured limit."
    if failure == "engine_error":
        return f"{subject} could not be read by OCR: the OCR engine returned an error."
    return f"{subject} could not be read by OCR: no text was detected."


def extracted_note(count: int) -> str:
    return (
        f"OCR text was extracted from {count} {'page' if count == 1 else 'pages'}; "
        "verify accuracy against the original."
    )


def extracted_image_note() -> str:
    return "OCR text was extracted from this image; verify accuracy against the original."


def _parse_tsv(raw: bytes) -> tuple[OcrBlock, ...]:
    paragraphs: dict[tuple[int, int], dict[int, list[tuple[int, str, int, int, int, int]]]] = {}
    for line in raw.decode("utf-8", errors="replace").splitlines():
        if not line.startswith("5\t"):
            continue
        columns = line.split("\t", 11)
        if len(columns) < 12:
            continue
        word = columns[11].strip()
        if not word:
            continue
        try:
            block, paragraph, line_number, word_number = (int(columns[i]) for i in (2, 3, 4, 5))
            left, top, width, height = (int(columns[i]) for i in (6, 7, 8, 9))
            confidence = float(columns[10])
        except ValueError:
            continue
        if width <= 0 or height <= 0 or confidence < 0:
            continue
        paragraphs.setdefault((block, paragraph), {}).setdefault(line_number, []).append(
            (word_number, word, left, top, left + width, top + height)
        )
    blocks = []
    for paragraph in paragraphs.values():
        lines = []
        boxes = []
        for line_number in sorted(paragraph):
            words = sorted(paragraph[line_number])
            text = " ".join(item[1] for item in words).strip()
            if text:
                lines.append(text)
            boxes.extend(item[2:] for item in words)
        if not lines or not boxes:
            continue
        boxes_text = "\n".join(lines)
        bbox = (
            float(min(box[0] for box in boxes)), float(min(box[1] for box in boxes)),
            float(max(box[2] for box in boxes)), float(max(box[3] for box in boxes)),
        )
        if bbox[0] < bbox[2] and bbox[1] < bbox[3]:
            blocks.append(OcrBlock(text=boxes_text, bbox=bbox))
    blocks.sort(key=lambda item: (item.bbox[1], item.bbox[0]))
    return tuple(blocks)


def recognize(image: bytes) -> OcrResult:
    """Run the configured local OCR binary on one bounded PNG image."""
    binary = config.OCR_BIN
    language = config.OCR_LANGUAGE
    timeout = config.OCR_TIMEOUT_SECONDS
    max_output = config.OCR_MAX_OUTPUT_BYTES
    env = {
        "LC_ALL": "C",
        "OMP_THREAD_LIMIT": "1",
        "PATH": os.environ.get("PATH", os.defpath),
    }
    if config.OCR_TESSDATA:
        env["TESSDATA_PREFIX"] = config.OCR_TESSDATA
    command = [
        binary, "stdin", "stdout", "-l", language, "--psm", "3",
        "-c", "tessedit_create_tsv=1",
    ]
    try:
        completed = subprocess.run(
            command, input=image, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            timeout=timeout, env=env, check=False,
        )
    except subprocess.TimeoutExpired:
        return OcrResult((), "timeout")
    except (FileNotFoundError, PermissionError):
        return OcrResult((), "unavailable")
    except OSError:
        return OcrResult((), "engine_error")
    if len(completed.stdout) > max_output:
        return OcrResult((), "output_limit")
    if completed.returncode != 0:
        return OcrResult((), "engine_error")
    return OcrResult(_parse_tsv(completed.stdout))


def recognize_pdf_page(page) -> OcrResult:
    """Render one PDF page and map OCR boxes into unrotated cropbox points."""
    import fitz

    display_width, display_height = page.rect.width, page.rect.height
    page_width, page_height = page.cropbox.width, page.cropbox.height
    if min(display_width, display_height, page_width, page_height) <= 0:
        return OcrResult((), "engine_error")
    scale = max(0.01, config.OCR_RENDER_DPI / 72.0)
    limit = config.OCR_MAX_IMAGE_PIXELS
    if display_width * display_height * scale * scale > limit:
        scale = math.sqrt(limit / (display_width * display_height))
    if scale <= 0 or not math.isfinite(scale):
        return OcrResult((), "engine_error")
    pixmap = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
    result = recognize(pixmap.tobytes("png"))
    if not result.blocks:
        return result
    matrix = page.derotation_matrix
    mapped = []
    for block in result.blocks:
        x0, y0, x1, y1 = block.bbox
        corners = [
            fitz.Point(x * display_width / pixmap.width, y * display_height / pixmap.height)
            for x, y in ((x0, y0), (x1, y0), (x0, y1), (x1, y1))
        ]
        rotated = [point * matrix for point in corners]
        bx0 = min(max(min(point.x for point in rotated), 0.0), page_width)
        by0 = min(max(min(point.y for point in rotated), 0.0), page_height)
        bx1 = min(max(max(point.x for point in rotated), 0.0), page_width)
        by1 = min(max(max(point.y for point in rotated), 0.0), page_height)
        if bx0 < bx1 and by0 < by1:
            mapped.append(OcrBlock(block.text, (bx0, by0, bx1, by1)))
    if not mapped:
        return OcrResult((), result.failure or "engine_error")
    return OcrResult(tuple(mapped))
