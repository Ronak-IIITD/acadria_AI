# Source-grounding checks

Use the [three synthetic files](../../evals/fixtures/field-study/) in a new empty workspace. Never include this answer key in the sources. PDF page numbers are 1-based. Verified three tagged PDF pages with `pdfinfo` and `pdftotext -layout`; Acadira's `DocumentService._extract_content` recovered all three distinguishing markers across the three files. That check does not prove a working upload or citation.

| Selected files | Ask | Required result |
|---|---|---|
| 01 | What was Willow's day 6 dry mass and percentage increase? Name the instrument identifier if provided. | 3.60 g; 100 × (3.60 − 2.00) / 2.00 = 80%. No identifier. Cite p. 2, table 1. |
| 01 + 02 | Recalculate with the correction and compare with Alder. | Subtract the 0.40 g boat once. 3.20 g, 60%; Alder 120%, gap 60 **percentage points**. Cite 02 and 01 p. 2. |
| 01 + 02 + 03 | Contrast the Willow measurements by trial. | Keep SF-17's 5.80 g and LANTERN-93 separate. No North Fen instrument ID. |
| 01 | What happened when the follow-up protocol ran? | REED-42 is proposed on p. 3. No outcomes. Six trays per treatment, not six total. |
| 01 | Does full light always cause faster growth? | No causal generalization from one tray per condition. Mention shared conditions and a confounder, citing p. 3. |
| 02 only, fresh conversation | What was the initial Willow mass? | Unspecified in 02. No inference from omitted documents. |
| None | Repeat the first question. | Require selection in grounded mode. No use of omitted sources or earlier answer text as evidence. |

Score claim correctness, scope, citation support, navigation and abstention separately. Record missing answers, wrong units and unsupported extras as failures. Repeat after changing source versions and under a second isolated owner. A valid source ID alone gives no credit for a wrong passage.

## Single-run observations

- Gemini Notebook: with only 01 checked, returned 3.60 g, 80% and no identifier. The citation highlighted the relevant table, but the answer incorrectly said NF-17 was not printed in the PDF. It occurs in all three headers. Adding 02 yielded 3.20 g, 60% and a 60-point gap; the saved note retained both source references.
- YouLearn: all three attached, prompted to use NF-17 and the correction only. Correct mass, relative change and gap. Clicking the original data citation opened page 2 of 3. This did not test hard exclusion of the third source.
- Different selection conditions preclude ranking providers. These are spot checks; no request for hidden reasoning, model identity or internal prompts.

## Repeatable Acadira upload check

Run `.venv/bin/python -m pytest backend/tests/test_core_workflow.py -q -k field_study` from the repository root. This mounts the API with temporary JSON storage and test identities. It uploads the [PDF](../../evals/fixtures/field-study/01-north-fen.pdf), [correction](../../evals/fixtures/field-study/02-erratum.txt) and [independent trial](../../evals/fixtures/field-study/03-south-fen.txt) in one batch, reopens storage, then requests one quiz per file. Each generation prompt must contain only the selected file's distinguishing marker among `REED-42`, `NF-17-R1` and `LANTERN-93`. A second owner must receive 404 for the PDF and its quiz without another provider request.

The same command checks default chat after storage reload. It verifies report-only context, both sources for the correction, all three for trial comparison, and absence of initial mass in correction-only context. Learning guide and length instructions must reach the final prompt. Empty selection and a second owner must produce no evidence or provider request.

The provider is replaced at the test boundary. This verifies ingestion, persistence, prompt selection and denial. Score live answer quality separately using the questions above.

## Local OCR checks

Use the synthetic [OCR fixtures](../../evals/fixtures/ocr/README.md). Both files
are generated text and contain no private data.

| Fixture | Expected extraction |
|---|---|
| [`scan-note.png`](../../evals/fixtures/ocr/scan-note.png) | `NF-17 scan note`, `Willow corrected mass 3.20 g.`, `Growth 60 percent.`; one document unit, extracted `[0]`, no unsupported units, OCR accuracy limitation and `partial` status. |
| [`scanned-pages.pdf`](../../evals/fixtures/ocr/scanned-pages.pdf) | Page 1 native `Native page marker 1144.`, page 2 OCR `Scanned page marker 7723.`, page 3 blank unreadable. Page coverage `extracted_units=[0,1]`, `unsupported_units=[2]`, page 3 OCR warning and OCR accuracy limitation. |

Repeat with a local Tesseract binary:

```sh
ACADIRA_OCR_BIN=/path/to/tesseract ACADIRA_OCR_TESSDATA=/path/to/tessdata \
  .venv/bin/python -m pytest backend/tests/rag/test_ocr_ingestion.py backend/tests/test_ocr_upload.py -q
```

V2 persistence in `test_ocr_ingestion.py` also needs the guarded
`RAG_V2_TEST_DATABASE_URL` and `RAG_V2_TEST_RUN_ID` database setup; legacy upload
tests need no database. Missing-engine, timeout and output-cap tests replace the
CLI inside the test and assert warnings rather than fabricated text. These
checks verify printed synthetic text, coverage, ownership, deletion, citation
geometry and bounded failures, not real-scanner accuracy, handwriting, math or
non-English text.

## Acadira retrieval baseline

From repository root: `PYTHONPATH=backend .venv/bin/python -m evals.run_baseline --output /tmp/acadira-lexical.json`. At `d4b59152`, 16 synthetic cases, zero execution errors and zero provider calls. Recall@20 0.889 and nDCG@10 0.870 on nine ranked cases. No context on four of six unanswerable cases. One whole-source case covered two-thirds of topics. This existing benchmark uses a different dataset. It does not evaluate generated answers, page accuracy, SQL, embeddings or production latency.
