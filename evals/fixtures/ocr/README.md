# Synthetic OCR fixtures

Safe generated files for local OCR and coverage checks. No real records or personal data.

| File | Expected V2/legacy extraction |
|---|---|
| `scan-note.png` (1400×720) | Three OCR paragraphs containing `NF-17 scan note`, `Willow corrected mass 3.20 g.`, and `Growth 60 percent.` Coverage is one `document` unit with extracted unit `0`, no unsupported units and an OCR accuracy limitation; the document status is `partial` because of that limitation. |
| `scanned-pages.pdf` (3 pages) | Page 1 is native text with `Native page marker 1144.`; page 2 is a scanned image with `Scanned page marker 7723.`; page 3 is blank white scan. Coverage: `extracted_units=[0,1]`, `unsupported_units=[2]`, `empty_units=[]`, with a page 3 OCR warning and OCR accuracy limitation. |

Both files require a local Tesseract-compatible CLI (`tesseract-ocr` and
`tesseract-ocr-eng` on Debian/Ubuntu, or `ACADIRA_OCR_BIN` /
`ACADIRA_OCR_TESSDATA` overrides). Without an engine, uploads report explicit
OCR coverage warnings or errors instead of fabricated text.

Automated references: [OCR parser tests](../../../backend/tests/rag/test_ocr_ingestion.py),
[upload API tests](../../../backend/tests/test_ocr_upload.py), and the
[OCR checks](../../../docs/quality/AI-EVALUATION.md#local-ocr-checks).
