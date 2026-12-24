# Student platform implementation and verification

### Reader, media, collaboration and imports

24 December 2026. From Home, **Choose files** and **Add content** still open the device picker. **Audio or video** requires permission before sending a recording to local Whisper on the API host. Review captions before uploading the text. Expand **Import from Google Drive or OneDrive** to use a configured account. These imports create copies. On a dated space, **Calendar (.ics)** downloads the exam date and title.

Focus a PDF and press R or Shift+R to rotate by 90 degrees, Left/Right to change page, +/− to zoom and 0 to fit. Rotation lasts for the open session. The PDF, text layer and annotations rotate together. Edit coordinates map back to the original page.

In Studio, open a plain note and use **Collaborate** to create an edit code. A second signed-in learner can use **Open shared → Open for editing**. Save and reload explicitly. Conflicts retain the unsaved draft; copy changes before reloading. The owner can revoke access even after another editor saves. Podcast scripts and slides support single-voice English narration, speed controls, section jumps and separate section-level captions. See [configuration and rollback](../PRODUCTION.md#optional-integrations-in-staging).

Local checks: 547 frontend and 1,024 backend tests passed; 24 guarded skips. TypeScript, Convex checks and synthetic build passed. Real FFmpeg rendered WAV and MP4; local Whisper `tiny.en` recovered the spoken word “water” from both. Chrome at 320/390/820/1440 px used simulated identity and network responses to check computer upload, disabled cloud controls, consent gating and rotation/navigation of a real field-study PDF. Synthetic two-user tests covered simultaneous saves, conflicts and revocation. A temporary snapshot created by the `2fabd75c` library was edited with the new API. The older reader rejected the active edit grant and recovered the latest text after owner revocation.

Open gates: staged build requires a valid `VITE_BACKEND_URL`. Live Clerk sessions, cloud grants, actual staging deployment/rollback, physical touch, voice quality across accents and live provider evaluation remain unverified. Production is outside this release's authorization.

### Tutor settings and citation navigation

23 December 2026. Study settings persist per account in this browser and clear with local study data. Default requests retain their existing payload. Optional `/api/chat` fields `study_mode` (default, learning_guide, socratic), `answer_length` (concise, standard, detailed) and `custom_instructions` (400 Unicode code points) guide generation on both paths. Instructions go to the model on each question. Retrieval scope, output budget and V2 citation checks are unchanged. Legacy answers still lack V2 claim validation.

Studio mind maps show one expandable branch per section. Each branch links to its own quoted passages, including distinct references on one page. Inconsistent saved data falls back to text and source references. The PDF fullscreen toggle follows browser fullscreen changes and reports permission failures.

Verification: 514 frontend tests and 1,008 backend tests passed locally; 24 guarded tests skipped. TypeScript and synthetic build passed. Isolated Chrome at 320, 390, 820 and 1440 px restored settings after reload, checked the outgoing request, expanded a branch by keyboard, followed its citation to page 2 of the field-study PDF, entered native fullscreen, verified the current thumbnail and exited via the browser API. Identity and network responses were simulated. See [field-study scope tests](../quality/AI-EVALUATION.md#repeatable-acadira-upload-check). Live model behavior, physical Escape and touch remain unverified.

## 21 December 2026 · integrated workspace

The [matrix](../research/FEATURE-PARITY-MATRIX.md) tracks each workflow and its remaining scope. See [API and storage contracts](../architecture/ACADIRA-TARGET-ARCHITECTURE.md) for ownership, revision and grant rules.

| Area | Delivered and tested |
|---|---|
| Dashboard and reader | Resume, folders, pin/archive/copy, goals, exam dates, paste, direct public web page snapshots and table conversion, mixed upload recovery, extracted previews, PDF search and bookmarks, image viewer with OCR text and citation highlight, local speech where available. |
| Tutor | Explicit scope, V2 claim references, version checks, stop, retry, edit, copy, clear and save to note. Stopping suppresses late replies; upstream work may continue. |
| Studio | Nineteen draft formats, cited preview, saved library, note-to-source copy, dated tasks, lesson steps, slides, deck scheduling, sharing and revocation. Mind maps are expandable text and podcasts are scripts. |
| Practice | Unknown answers, missed-only retry, resumable timed self-tests, optional pre-answer hints, practice days and follow-up prompts. The clock and grading run on the client. Results include retries and do not measure mastery. |

Verification: 363 frontend tests across 32 files, 759 backend tests with guarded disposable PostgreSQL 16 and local Tesseract, two opt-in live-provider skips. Frontend and Convex typechecks passed. Build passed with synthetic CI variables. Isolated Chrome checked Studio note creation, reopen and share preview at 320, 390, 820 and 1440 px, quiz retry at 390, 820 and 1440 px, and the OCR image viewer, citation region and image upload at 320, 390, 820 and 1440 px with simulated API responses. Component tests checked the print payload, space backup recovery, interrupted upload queue and OCR notices. Browser PDF output and physical devices remain unverified.

### Reproduce with synthetic materials

1. Follow the [workflow guide](../CORE_WORKFLOW.md) with a test account. Upload the [report](../../evals/fixtures/field-study/01-north-fen.pdf), [correction](../../evals/fixtures/field-study/02-erratum.txt) and [independent trial](../../evals/fixtures/field-study/03-south-fen.txt).
2. Select the report and correction only. Ask for corrected Willow mass and percentage growth. Check for 3.20 g and 60%, then inspect the cited passages. Save the answer as a note and reopen it.
3. Create a quiz, save it, start a timed test and save before leaving. Resume with the same deadline. Submit a blank answer and check Progress for missed practice.
4. Share a synthetic note. Check the displayed text from a second test account, revoke and retry the code. Verify the other account cannot access the original.

5. Back up a space. In another browser signed into the same account, choose Restore backup. Check the goal, folder and source selection. The restored copy starts a fresh chat.
6. Select eleven small files and stop during the first batch. Check the ten unconfirmed files against the server list before sending them again. Only the unsent eleventh file should be offered for direct resume.

These are staging acceptance steps. Live Acadira sign-in, provider quality, release configuration and deployment remain unverified. Automatic space sync, web and media ingestion, generated media, collaborative editing and additional assessment formats remain open.

### Reader page thumbnails

In the PDF reader’s tools row, **Page thumbnails** opens a horizontally scrollable strip of page previews above the document. Each preview is a keyboard-reachable **Go to page N** button; the current page is marked with `aria-current="page"` and scrolled into view when the page changes. Previews render only when visible where `IntersectionObserver` is available, fall back to immediate rendering when it is absent, and cancel pending renders when the strip closes or the reader unmounts. Thumbnails only control PDF page navigation; they do not change page geometry, citations or annotations. Rotate and fullscreen remain open.

Verification: 494 frontend tests across 36 files passed. New tests cover toggling, current-page marking, page navigation, eager fallback without `IntersectionObserver`, lazy loading when visible and cancelling pending thumbnail renders on close. TypeScript, the synthetic production build and `git diff --check` passed. Isolated Chrome with synthetic API responses and the [synthetic field-study PDF](../../evals/fixtures/field-study/01-north-fen.pdf) checked real page pixels, the three-page strip, keyboard navigation to page 3, current-page state and the closed strip at 320, 390, 820 and 1440 px with no page overflow or unexpected errors. Signed-in browser and screen-reader verification remain open.

### Practice focus from unresolved misses

In **Study Studio → Progress**, **Practice focus** lists up to two source/page topics with the most unresolved missed questions from saved attempts. Questions are grouped by their first cited current document version and page; duplicate question text within a topic counts once. Each topic shows its unresolved count, **Review page**/**Review source** to open that cited version, and **Follow-up quiz** to start a quiz scoped only to that topic’s current source. Stale or out-of-range citations are skipped, and follow-up quiz generation still needs the usual provider validation. The section states that it is not a mastery score. Individual attempts narrow **Create follow-up quiz** to the current sources cited by their missed questions.

Verification: 492 frontend tests across 36 files passed. New tests cover topic grouping, ordering, deduplication, stale-source skipping, page links and narrower follow-up source selection. TypeScript, the synthetic production build and `git diff --check` passed. Isolated Chrome with synthetic API responses checked Progress → follow-up → Review page at 320, 390, 820 and 1440 px: two topics rendered, only the topic source stayed selected, no layout overflowed and no unexpected console messages appeared. Live provider quality, authenticated browser journeys and mastery inference remain unverified.

### Grounded mistake review

In **Study Studio → Progress**, an unresolved missed question whose cited current source versions are all available offers **Explain with tutor**. The handoff selects only those sources, closes Studio and sends the question to the grounded tutor. A question pointing to a missing, stale or out-of-range source version keeps the result readable in Library but hides the button; unrelated selected sources are never added. The prompt stays within 2,000 code units and includes the saved answer, stored explanation and any retained response (selected choices or blank/math text). Other question types do not store the learner's wrong choice, so no wrong answer is invented. The prompt asks the tutor to explain using only selected sources and flag an unsupported saved answer. This is study support, not mastery tracking.

Verification: 490 frontend tests across 36 files passed. New tests cover prompt bounds and stored-answer details, exact-version source resolution and stale rejection, the Studio button, the Dashboard handoff and clearing an auto-sent question without discarding a separate draft. TypeScript, the synthetic production build and `git diff --check` passed. Isolated Chrome with synthetic API responses checked Progress → tutor at 320, 390, 820 and 1440 px: only the cited source was selected, the sent prompt matched the stored response, no dialog remained and no layout overflowed. Live provider quality, authenticated browser journeys, weak-topic inference and mastery updates remain unverified.

### Web page snapshots

In **Add sources → Web page**, enter a direct public HTTPS URL without credentials, query strings, fragments, redirects or a non-default port. The server fetches one UTF-8 HTML or plain-text page up to 1 MiB and saves at most 100,000 characters of static text as a private TXT source. JavaScript, styles, hidden elements, forms, media and resources are omitted. The snapshot begins with `Source: <url>`, the UTC retrieval time and a notice that dynamic content and media were omitted. It uses the existing upload quota, account isolation, reader and deletion flow; localhost and private network targets are rejected. Reopen the material to read the saved snapshot after import.

The [synthetic lesson page](../../evals/fixtures/web-lesson.html) shows the extraction boundary. It cannot be imported from localhost; serve it from a public HTTPS host or use a public page to test the full path. Fetched text is untrusted source material, and the snapshot records what was returned at retrieval time—not page accuracy or later changes.

Limits: one page per request, no redirects, no query strings or fragments, no non-HTML/plain-text formats, no JavaScript rendering, and no arXiv-specific or public-file-link handling. The worker enforces pinned public DNS, hostname-verified TLS, no credentials or proxies, a 1 MiB response cap and a 12-second wall deadline. The endpoint accepts only JSON and rejects unsafe URLs, malformed responses, unreadable pages and uncertain outcomes without retrying.

Verification: 485 frontend tests and 993 backend tests passed locally; 24 backend tests skipped. TypeScript, the synthetic production build and `git diff --check` passed. Backend regressions cover invalid and private targets, mixed DNS answers, pinned TLS, response limits, HTML extraction, deadline reaping, authentication, capacity, account isolation, deletion and both storage engines. Isolated Chrome with synthetic API responses checked validation, keyboard focus, success, rejected and unconfirmed states, layout and overflow at 320, 390, 820 and 1440 px with no unexpected console messages. A local worker fetch of `https://example.org/` also returned its static text. Signed-in browser verification and screen-reader testing remain open.

### Coding exercises

Upload the [synthetic function specification](../../evals/fixtures/studio-coding.txt). In Studio → Create, select **Coding exercise**, Python and the uploaded file. Ask for `largest_mass` in Focus. Check the cited excerpts, input, expected output and one-point criteria, then save the task. Python, JavaScript, Java and C++ are available independently of the explanation language.

Choose **Start coding** or **Start timed coding test**. The editor accepts up to 8,000 characters. Spaces indent; Tab leaves the field. Use **Save and close** before leaving. The browser may warn about unsaved edits on reload, but work does not autosave. A timed deadline continues while closed. If another tab updated the exercise, **Submit as separate attempt** preserves the newer revision and records the current answer independently.

**Submit code** locks the response and reveals a generated solution. Compare the work against the examples, excerpts and rubric. Tick each criterion met and save the self-assessment. Progress separates this result from automatically graded quiz accuracy. Studio treats code as text. It never executes the sample or the learner's submission, and scoring makes no provider call. Check generated code for errors before using it elsewhere.

[Generation](../../backend/tests/test_studio.py), [saved jobs](../../backend/tests/test_studio_jobs.py) and [editor regressions](../../src/components/__tests__/Coding.test.tsx) cover invalid evidence, examples, criteria, account isolation, preserved whitespace, inert markup, deadline expiry, conflicts and saved scores. Isolated Chrome checked keyboard navigation, timed reload, delayed solution display, scoring and layout at 320, 390, 820 and 1440 px with synthetic Library responses. Live model quality, authenticated browser journeys and screen-reader checks remain open.

### Symbolic math

Save a table from [the measurement fixture](../../evals/fixtures/studio-measurements.txt) in source order. Choose **Create symbolic math quiz**. For Willow and Oak, try `(32x+21)/10` and `x(3.2x+2.1)`. The questions use hypothetical scale factors; the citations support the original values. Practice blocks invalid syntax. Timed tests preserve input and the original deadline after **Save and close**. Invalid nonempty answers count as incorrect and blanks count as unknown. Review missed expressions in Progress.

The [parser tests](../../src/domain/__tests__/polynomial.test.ts) cover exact rational coefficients, precedence, malformed expressions and resource bounds. Supported answers use `x`, numbers with up to ten integer and six fractional digits, signs, multiplication, parentheses, powers 1–4 and division by positive numeric literals. Write `1/2*x` or `x/2` instead of `1/2x`. Equations, functions and variable denominators are unsupported. Chrome with synthetic Library responses verified practice, retry, timed reload and scoring at 320, 390, 820 and 1440 px.

### Math quizzes from saved measurements

Open a saved **Data table and charts** item in Library and choose **Create math quiz**. Studio saves a separate private quiz without another model request. It pairs rows in order and asks for the sum and the first value minus the second. An odd final row pairs with its predecessor. The [five-row dry mass fixture](../../evals/fixtures/studio-measurements.txt) yields six questions; the first pair gives `5.3` and `1.1` grams.

Choose **Start quiz** for feedback after each submission or **Start timed test** to defer feedback until the end. Type the exact number without units. Up to ten digits before the decimal point and six after are accepted, including signed numbers and a leading decimal point. `+05.300` matches `5.3`; `5.300001` does not. Fractions, exponents, commas and expressions are invalid. Practice requires a valid answer or **I don’t know**. A timed test preserves unfinished entries on **Save and close**. Invalid nonempty responses count as incorrect at submission, while blanks count as unknown. Review answers and citations in Library or retry misses from Progress.

[Regression coverage](../../src/components/__tests__/StudyStudio.test.tsx) includes exact arithmetic, missing excerpts, conflicting keys, input errors, saved deadlines, retry, and the Library size limit. 407 frontend and 37 targeted backend tests passed locally, plus TypeScript and a synthetic production build. Isolated Chrome with synthetic Library responses passed keyboard practice, retry, timed save/reload and grading at 320, 390, 820 and 1440 px. Signed-in browser and assistive technology checks remain open. This flow covers arithmetic on table values; it does not interpret symbolic expressions or convert units.

### Scientific diagrams

Upload [changes of state](../../evals/fixtures/studio-scientific.txt) and select **Studio → Create → Scientific diagram → Generate**. Check that the arrows show melting, evaporation and deposition in order, returning to ice. Compare the numbered steps with each cited line. Save to Library and reopen the diagram. For an open process, upload a copy with the last line removed.

Studio reads 2–12 lines like `Ice -> melts into -> Liquid water`. Each label can contain 1–60 characters. Use single spaces. Match the previous destination exactly, including case. Each selected source must supply a step. Files follow selection order; deselect and reselect a file to move it to the end. Studio checks every sampled line containing `->` and rejects disconnected steps, branches, self-loops and repeated states except a final return to the start. It samples passages, so lines elsewhere may be missed. No model call is needed. These checks establish the sequence stated in the excerpts; they cannot establish scientific accuracy.

[API](../../backend/tests/test_studio.py), [Library jobs](../../backend/tests/test_studio_jobs.py) and [Studio tests](../../src/components/__tests__/StudyStudio.test.tsx) cover validation, source order, stale versions, isolation, text-only sharing and restored views. Chrome checked both paths at 320, 390, 820 and 1440 px with synthetic API responses, including keyboard activation, save/reload, step text, layout and page selection. Screen-reader and signed-in browser verification remain open.

### Venn diagrams

Upload [the synthetic tree survey](../../evals/fixtures/studio-venn.txt), select it in **Studio → Create → Venn diagram** and choose **Generate**. Expect Ash in North only, Oak and Elm in both, and Pine in South only. Check both citations. Choose **Save to library**, reload and open the saved diagram. The circles show counts, with all three member lists below. Circle sizes are fixed. Shared codes, print and text downloads include the two lists as text.

Use exactly two named lines such as `North: {Oak, Ash}`. Provide both in one source or one in each of two sources. Each line can contain up to 400 characters, with 1–20 distinct members. Names and members allow up to 60 characters each. Use a comma and space between members; avoid braces, commas and colons within labels. Matching is exact and case-sensitive. Studio looks for brace-delimited sets in sampled passages and may miss lines elsewhere. It does not infer membership from prose or call a model for the diagram.

[Generation](../../backend/tests/test_studio.py), [job and sharing tests](../../backend/tests/test_studio_jobs.py) and [Studio regressions](../../src/components/__tests__/StudyStudio.test.tsx) cover malformed evidence, duplicate members, empty regions, source versions, account isolation and saved views. Isolated Chrome checked keyboard activation, save/reload, region counts, lists and citation selection at 320, 390, 820 and 1440 px with synthetic API responses. Live sign-in and screen-reader verification remain open.

### Studio data tables and charts

Upload [synthetic dry masses](../../evals/fixtures/studio-measurements.txt). In Studio → Create, select **Data table and charts**, choose that file and request five rows. Inspect the excerpts, save to Library and reopen. Use the Chart selector to switch between Bar, Line and Pie. The Willow row should read `3.20 g` and represent `40.0%` of the five displayed masses. Check its numbered reference against the source. Print, download and shared text preserve the measurements. Shared text excludes the chart and private references.

The table requires 2–12 distinct labels, one unit and literal lines like `Willow: 3.20 g`. It cannot extract arbitrary spreadsheet layouts or measurements embedded in prose. The line chart connects rows at equal spacing in excerpt order. Pie appears for nonnegative data with a positive total. Check that comparing the values or summing them makes sense. Sampling, upstream text extraction and OCR can omit or misread measurements.

[Generation tests](../../backend/tests/test_studio.py) cover altered numbers, mixed units, invalid evidence, excerpt boundaries and ordering. [Job tests](../../backend/tests/test_studio_jobs.py) cover saving, citation remapping and account isolation. [UI tests](../../src/components/__tests__/StudyStudio.test.tsx) cover chart alternatives, navigation and invalid records. Local runs passed 400 frontend and 795 backend tests (24 skipped). Isolated Chrome checked chart keyboard controls, table semantics, source opening and width at 320, 390, 820 and 1440 px. Live provider, signed-in browser and screen-reader verification remain open.

### 22 December 2026 · Essay practice and timed writing

Local checks: 393 frontend tests passed across 34 files and 776 backend tests passed with local OCR, with 24 backend skips. TypeScript passed.

In Studio → Create, select **Essay**, choose the [report](../../evals/fixtures/field-study/01-north-fen.pdf) and [correction](../../evals/fixtures/field-study/02-erratum.txt), and focus on the changed Willow measurement. Inspect the cited excerpts and rubric, then save the prompt. Choose **Start essay** or **Start timed essay**. Use **Save and close** before leaving and resume the writing item from Library. The original deadline continues while closed. Entries accept up to 8,000 characters.

Submission locks the response in the interface and reveals a generated sample. Check the criteria met, one point each, and save the self-assessment. Progress lists submissions separately from quiz accuracy. Expired empty submissions receive zero. Learner writing stays in the private library; scoring makes no provider request. A generated criterion or sample may be inaccurate even when the citation points to a real excerpt.

[Generation and evidence tests](../../backend/tests/test_studio.py), [owner and revision checks](../../backend/tests/test_studio_jobs.py) and [essay workflow tests](../../src/components/__tests__/Essay.test.tsx) cover malformed outputs, stale saves, timed expiry, review and reload. Isolated Chrome exercised timed save, reload, delayed sample display, keyboard scoring and Progress at 320, 390, 820 and 1440 px with simulated API responses. Live generation, assistive technology and authenticated end-to-end verification remain open.

### Fill-in-the-blank questions

Legacy, V2 and Studio quizzes can include one missing term per question. Type into the sentence and choose **Submit Answer** in practice. A timed test saves the text with its original deadline and defers feedback until submission. Incorrect answers appear alongside the key and explanation in Library. Empty timed responses and **I don’t know** count as unknown. Progress → Practice missed starts with an empty input and keeps available source references.

Grading ignores extra spaces and preserves case, so `3   mW` matches `3 mW` while `3 MW` does not. Only the supplied key is accepted. Synonyms, equivalent numeric expressions and multiple blanks are outside this format. The generated mix depends on the provider and evidence.

[Generation validation](../../backend/tests/rag/test_synthesis.py), [practice](../../src/components/__tests__/StudyToolsAccessibility.test.tsx) and [timed test regressions](../../src/components/__tests__/StudyStudio.test.tsx) cover malformed prompts, explicit submission, saved responses, unknowns, reload and retry. Isolated Chrome passed keyboard submission, incorrect feedback, empty retry, correct feedback and layout checks at 320, 390, 820 and 1440 px. The browser check used a synthetic question; live provider quality remains unverified.

### Multi-select questions

Legacy, V2 and Studio prompts ask for multi-select questions when supported by the evidence. The generated mix can vary. In practice, choose checkboxes and press **Submit Answer** or mark the question unknown. Timed tests save the selections with the original deadline and withhold feedback until submission. Both modes award one point for the complete set in any order, with no extra options. Missed items retain selections, the answer key, explanation and available source references. Retry starts unchecked.

Verification: 383 frontend tests and 752 backend tests passed locally; 24 backend tests skipped. TypeScript and the synthetic build passed. Isolated Chrome at 320, 390, 820 and 1440 px checked keyboard selection, delayed feedback, grading, fit and reset. [Studio tests](../../src/components/__tests__/StudyStudio.test.tsx) cover malformed keys, timed save, reload, blank and extra choices, result persistence and missed-only practice. [Generation tests](../../backend/tests/test_studio.py) use controlled provider output. Live model quality and authenticated end-to-end testing remain open. The browser holds the keys and grades locally, so timed quizzes are for self-study.

### Calendar and focus

Studio → Progress groups tasks and recorded quizzes by local day. Task dates stay fixed when changing time zones. Quiz timestamps use the current browser time zone; multiple attempts on one date count once toward a streak. The streak includes consecutive days ending today or yesterday and reflects the saved results still in Library.

Search and commands → Start 25-minute focus timer starts a countdown that stays active while switching between Home and the reader. Stop it from the workspace. Reload or sign-out ends it. The timer records no activity and awards no practice credit.

379 frontend tests passed. All 19 Studio tests passed in America/New_York and Asia/Kolkata, including a daylight-saving boundary and month navigation. TypeScript and the synthetic production build passed.

### Overview scope

The overview starter prepares a question about selected passages. Answers with a retrieval status or claim citations show how many selected source versions have a matching claim reference. Expand the count to check each filename. Multiple references to one document count once. Unused and outdated evidence do not count. Even when every file is cited, the answer can omit passages. Legacy replies without status or claim mappings retain their original source list.

The [chat regression](../../src/components/__tests__/CalmChatWindow.test.tsx) checks repeated, stale and unused references together. 376 frontend tests, TypeScript and the synthetic production build passed. This measures citation presence only; live answer quality remains unverified.

### Search and keyboard navigation

From Home or study, use **Search and commands** (Ctrl/Cmd+K) or **Keyboard shortcuts** (?). Global shortcuts leave text entry and modal dialogs alone. Search matches filenames, active browser spaces including goals and folders, commands, and authenticated Library titles and text. It does not search file contents. Saved results open at their existing revision. A Library failure leaves local matches available.

375 frontend tests passed. Isolated Chrome checked a long result list, arrow wrap, visible selection, help, Escape and focus restoration at 320, 390, 820 and 1440 px. The first run exposed offscreen keyboard selection and overflow at 320 px; both passed after fixes. [Renderer tests](../../src/components/__tests__/AiMessageRenderer.test.tsx) verify existing MathML, TeX annotations and hidden duplicate visual markup. Screen reader pronunciation and authenticated browser journeys remain unverified.

### Durable Studio generation

Start generation from Create, then reload and open Library. A running job can be cancelled. A failed or cancelled job offers retry with the same source versions until the third attempt. Open a completed preview and choose Save to library to keep one artifact in place. To remove an unwanted request, cancel if running and delete the item. Closing the browser leaves generation running. After a server interruption, wait up to 150 seconds for the retry option.

The [API regressions](../../backend/tests/test_studio_jobs.py) cover owner isolation, authentication, stale sources, simultaneous requests, lost workers, late provider results, deletion, clearing, promotion, replay, failure redaction and retry limits. [Studio component tests](../../src/components/__tests__/StudyStudio.test.tsx) cover reload, retry across tabs and lost submission responses. Full local results: 356 frontend and 743 backend tests passed with guarded disposable PostgreSQL; two opt-in provider tests skipped. TypeScript and the synthetic build passed. Isolated Chrome with simulated API responses passed reload → cancel → reload → retry → preview → save → reload at 320, 390, 820 and 1440 px. These checks do not establish live provider cancellation or production durability.

### Quiz hints

Legacy study quizzes and Studio quizzes now request an optional short hint that nudges toward the answer without revealing it. The hint is accepted only as a non-empty string when present, is included in Studio's answer key body, and persists in saved Studio drafts and timed tests. Practice quizzes show **Show hint** before answering; the hint is hidden after answering and resets on navigation. Old saved quizzes without a hint remain playable and simply omit the control.

Backend tests cover validation of optional hints, prompt requirements, preserving hints in legacy/Studio quizzes, rejecting blank or non-string hints and omitting absent hints. Frontend tests cover mapping hints from the study API, revealing/hiding them and resetting them between questions. Hints are model output and can still leak an answer; the UI labels them as hints rather than verified guidance.

### Local OCR for scanned PDFs and images

Upload PNG, JPG or JPEG files, or PDFs with image-only pages. The backend validates the real image format against the extension, honors EXIF orientation, and runs a local Tesseract-compatible CLI over piped stdin/stdout with no shell or temp files, bounded input pixels, time and output. PDF pages render locally at 144 DPI by default; OCR boxes are mapped back to unrotated page points so V2 citations highlight the cited region.

Coverage is persisted with existing uploads (an owner-scoped `.coverage.json` sidecar for legacy JSON storage; the V2 coverage field when enabled). Image extraction reports one `document` unit plus an OCR accuracy limitation, so it is listed as partial rather than complete. Scanned PDF pages are `page` units; pages with no readable text remain unsupported with a warning. Native-text pages with visual content keep the native text and report unreadable visuals. Missing engines, timeouts, engine errors and oversized output become coverage warnings or upload errors, never fabricated text.

Image originals open in the reader with a percentage-positioned citation highlight, extracted OCR text preview, device-local read-aloud and original download. PDF annotations stay PDF-only; deleting a source removes the original and coverage sidecar, and orphaned Convex annotation cleanup remains PDF-only. The upload picker and landing copy list PNG and JPG.

Configure the engine with `ACADIRA_OCR_BIN` (default `tesseract`) and `ACADIRA_OCR_TESSDATA` (optional traineddata path); optional settings are `ACADIRA_OCR_LANGUAGE`, `ACADIRA_OCR_TIMEOUT_SECONDS`, `ACADIRA_OCR_MAX_OUTPUT_BYTES`, `ACADIRA_OCR_MAX_IMAGE_PIXELS` and `ACADIRA_OCR_RENDER_DPI`. CI installs `tesseract-ocr` and `tesseract-ocr-eng`. No hosted OCR or vision service is called.

Synthetic fixtures: [scan-note.png](../../evals/fixtures/ocr/scan-note.png) and [scanned-pages.pdf](../../evals/fixtures/ocr/scanned-pages.pdf), with expected markers in the [OCR fixture notes](../../evals/fixtures/ocr/README.md). [V2 OCR tests](../../backend/tests/rag/test_ocr_ingestion.py) cover PNG/JPEG conversion, rotation geometry, mixed native/OCR/unreadable PDF pages, citation resolution, extraction caps, missing/timeout engine warnings, V2 persistence and owner isolation. [Legacy upload tests](../../backend/tests/test_ocr_upload.py) cover preview/content/delete, HTTP image type, authenticated owner isolation, corrupt or mismatched images, hybrid pages and all-unreadable PDFs. Frontend tests cover image upload acceptance and coverage, partial OCR notices, image rendering with a percent-positioned citation overlay, OCR preview cancellation and citation/delete navigation.

Local verification passed 363 frontend tests and 759 backend tests with guarded disposable PostgreSQL 16 and a local Tesseract binary from `/tmp/opencode/tess-root` via `ACADIRA_OCR_BIN`/`ACADIRA_OCR_TESSDATA`; two opt-in live-provider tests skipped. Isolated Chrome with simulated API responses passed the fixture image viewer, citation region geometry, OCR text preview and PNG upload at 320, 390, 820 and 1440 px. Printed-text accuracy was checked on synthetic files only; handwriting, mathematical notation, non-English text, real-scanner quality and deployed OCR remain unverified. Local setups without Tesseract installed will report OCR coverage warnings rather than extract scanned text.

### Caption import and playback

Upload the separate [synthetic WebVTT lecture](../../evals/fixtures/lecture.vtt) using Add sources. Review the preview and confirm. Open `lecture.transcript.txt`, attach a local recording longer than six seconds, search for `Growth` and select `00:00:04.250`. The player should seek to 4.25 seconds. Keep this fixture separate from the three-file grounding evaluation because it contains the corrected result.

Caption files must be UTF-8 SRT or WebVTT, at most 400 KB and at most 100,000 converted characters. The text copy retains start times and cue text. An exact, unique cited passage selects the matching caption. Reattach media after changing sources or versions. Direct playlist import, automatic transcription, chapter generation and server-side recording storage are outside this workflow.

The frontend suite passed 353 tests. TypeScript, the synthetic build and the backend field-study regression passed. Isolated Chrome at 320, 820 and 1440 px parsed the fixture, sought a synthetic local WAV to 2.50 seconds from a quote, filtered to one result, sought to 4.25 seconds and detached the recording. No non-GET requests occurred in this playback check. The upload confirmation was tested separately with a controlled service response.

## Initial investigation

**20 December 2026 · baseline `d4b59152`**

Scope: Phase 0 baseline, first authenticated Phase 1 investigation, and a bounded quiz fix. Full feature parity and deployment remain open.

| Work | Result | Evidence |
|---|---|---|
| Phase 0 | Reviewed the existing student path, configuration, tests and database boundaries. Baseline: 284 frontend and 615 backend tests passed; 21 guarded database and two live-provider checks skipped. | [Acadira audit](../architecture/ACADIRA-TARGET-ARCHITECTURE.md), [offline evaluation](../quality/AI-EVALUATION.md) |
| Phase 1 | Ran upload, study, citation, quiz and reload workflows in separate synthetic workspaces on both services. The browser profile was closed and removed; REA evidence was cleared after recording sanitized findings. | [REA ledger](../research/REA-INVESTIGATION.md), [observations and untested paths](../research/COMPETITOR-FEATURE-INVENTORY.md), [inferences and unknowns](../research/OBSERVABLE-ARCHITECTURE.md) |
| Gap analysis | Mapped 64 feature areas to priorities, source findings and acceptance criteria. A control alone does not count as successful generation. | [Parity matrix](../research/FEATURE-PARITY-MATRIX.md) |
| Quiz | Fixed first-character grading, stopped the timer on completion and reset it on retry. Added missed-only practice plus full restart. Rejected invalid choice keys, blank answers, malformed metadata and incomplete V2 sets. | [Component tests](../../src/components/__tests__/StudyToolsAccessibility.test.tsx), [API tests](../../backend/tests/test_core_workflow.py), [V2 validation](../../backend/tests/rag/test_synthesis.py) |

## Verification after changes

From the repository root with the [local prerequisites](../CORE_WORKFLOW.md):

| Check | Observed result |
|---|---|
| `npm test -- --run` | 286 passed across 30 files. New draft and timer tests failed on the baseline before the fix. |
| `npx tsc --noEmit` and the [CI Convex typecheck](../../.github/workflows/ci.yml) | Passed. No Convex changes. |
| `npm run build` | Passed with CI synthetic configuration. Local release validation rejected the Clerk publishable key and backend URL. No release configuration changed. |
| `.venv/bin/python -m pytest backend/tests -q` | 643 passed, two opt-in live-provider checks skipped with a guarded disposable PostgreSQL 16 instance. The cluster used a private Unix socket and was stopped and removed. Without the disposable database, guarded tests skip. |
| Isolated Chrome quiz component | At 390, 820 and 1440 px wide: entered `3.20 g`, missed a true/false item, finished 1/2, retried 1/1, restarted with an empty answer. No dialog overflow on restart or page errors. Synthetic questions; no live login or provider. |

Project-local read-only Toolbox inspection found ten V2 tables, six source constraints and three chunk indexes in the inspection database. Augment returned HTTP 402; local source and tests supplied the code findings. No active application data or production performance was inferred from that database.

## Initial risks and follow-up

The integrated workspace adds annotation cleanup retry and guards empty V2 chat selection. Paid exports and connected accounts were outside this pass. See the [deployment guide](../PRODUCTION.md) before release.
