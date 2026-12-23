# Acadria roadmap: from lecture PDF to exam practice

This revises the priorities in [the earlier feature roadmap](FEATURE_ROADMAP.md). It does not replace the [core workflow setup guide](CORE_WORKFLOW.md).

For the later authenticated investigation, current storage boundaries and quiz fixes, see the [student platform progress record](implementation/PROGRESS.md). The teardown below records the earlier baseline.

**Start with one job:** “I have a lecture PDF and an exam coming up. Show me what I missed, where the answer is, and what to review next.”

## What the teardown established

| Product | What we can learn from it | Evidence boundary |
| --- | --- | --- |
| Gemini Notebook (NotebookLM) | A notebook scopes the sources. Its Source Guide summarizes an entire source, while chat answers focused questions and links citations to quotes in context. Studio turns sources into study outputs. | [Source Guide](https://support.google.com/notebooklm/answer/16215270), [chat and citations](https://support.google.com/gemininotebook/answer/16179559). This documents the product behavior, not its chat-routing algorithm. |
| YouLearn | The public workflow pairs uploaded materials, summaries, and referenced tutor chat with practice and review. | [Product](https://www.youlearn.ai/), [vendor explanation of adaptive review](https://www.youlearn.ai/blogs/what-is-an-ai-tutor-how-ai-study-tutors-work). This does not independently verify its adaptive behavior. |

REA 7.0.0 inspection (`analyze-javascript-application --semantic-analysis structure-only`): Google `ev_3e2c2cc90391013438900a88f2a1d760cd9c1d333f912ade081ebc651532d828` (one public `/trynow` shell script, one oversized script excluded); YouLearn `ev_c8eb228305924fdd11d0d6adea7f5cd3b964af5e64dbb0860c7c1b579fd5b5ba` (one public JS chunk). Both graphs are partial. Neither establishes private chunking, ranking, embeddings, model routing, storage, or infrastructure.

## Apply the source-grounding pattern in Acadria

NotebookLM documents both a summary of an entire source and chat grounded in selected sources. YouLearn presents summaries and referenced tutor answers alongside uploaded materials. These are product behaviors, not evidence of either service's indexing or ranking algorithm.

Acadria owns the distinction at context selection: an explicit whole-source request such as “summarize the lecture” needs coverage of selected documents; a specific question still needs matching evidence. A generic overview command can have no lexical or semantic match even when the uploaded presentation indexed correctly. Do not fix that by weakening the relevance gate for questions.

The summary path reuses indexed text from the signed-in user's selection, in document/chunk order, without using embedding similarity or sending previous chats. It includes all text that fits and samples across larger sources within a 24,000-character ceiling (or a smaller configured limit). The model gets numbered excerpts, not filenames. Chat groups source badges by document without dropping chunk references. Those references identify supplied context, not slide numbers or verified claim-level citations.

Verified via the real backend with a synthetic PPTX and local test signature: Nemotron summarized the beginning and end of the selection; an unrelated question and a different user received no sources. Gemma reached OpenRouter, which returned `429` on the free endpoint.

## What actually needs to change

The current React/Clerk/Convex/FastAPI app already has a PDF reader with highlights, selected-document chat, quizzes, flashcards, and summaries. Four things break the study loop:

- [PDF ingestion](../backend/app/services/document_service.py) joins the pages before chunking. [Chat sources](../backend/app/services/rag_service_improved.py) return document and chunk IDs, and [the UI](../src/components/CalmChatWindow.tsx) renders badges rather than links to evidence.
- Chat needs to distinguish “not in your selected sources” from an actual retrieval failure so an honest refusal doesn't resemble broken ingestion.
- [Study generation](../backend/app/routes/study_tools.py#L65) cuts the combined text at a fixed character limit. It can miss late sections and cannot point each question back to a passage.
- [Flashcards](../src/components/Dashboard.tsx#L91) use a browser-wide storage key, and [quiz completion](../src/components/Dashboard.tsx#L244) only logs a score. There is no durable record of which questions a learner missed.

## Build order

1. **P0 — Verify and isolate the current flow.** Run the live Clerk → upload → chat → quiz → reload → delete smoke test with two test accounts. Verify that the second account cannot see the first account’s files, citations, history, or cards on the same browser. Stop using the shared flashcard key; do not silently assign unowned legacy browser data to the next account. Keep local JSON and originals on one worker for internal testing; verify persistent originals and database storage before scaling to multiple replicas. The setup guide records a previous invalid Gemini key; confirm current provider access without putting secrets in the frontend.
2. **P1 — Ship trustworthy PDF answers first.** Preserve page and chunk identity during text-PDF indexing. Return a validated citation with `document_id`, `chunk_index`, page, and excerpt; render it as **Open source · p. N** in the existing viewer. Validate model-selected references against the authorized retrieved chunks, not model-supplied page numbers. Remove arbitrary retrieval padding; distinguish “not in your sources” from a failed retrieval. For old indexes, show that page links are unavailable until re-indexed; never invent a page. Next, use the same citation mechanism in quiz explanations, drawing questions from representative sections rather than the first N characters. Gate: answerable and unanswerable questions, duplicate filenames, late pages, and out-of-scope documents open the right passage or return no grounded answer.
3. **P2 — Make each quiz lead somewhere.** Put **Start a 5-question quiz** in the reader and make it available for the current document or highlighted topic. Store each attempt’s question, topic, correctness, and source reference plus existing SM-2 review state under the authenticated account (prefer the existing Clerk/Convex integration for learning state; keep retrieval on FastAPI). After a quiz, show the two weakest topics with **Review this page** and **Retry missed topics**. A missed-topic count and due dates are enough; don't build a separate learner-model service. Gate: misses drive recommendations, a second session resumes progress, and deleting a source removes or safely invalidates linked references and review items.
4. **P3 — Expand only where learners get blocked.** Pilot with students preparing for one PDF-heavy course. If image-only PDFs routinely prevent session starts, add OCR. Add course-level source collections only if students repeatedly need to study several uploads together. Defer audio, mind maps, collaboration, and advanced PDF editing until the core loop earns repeat use.

**Pilot measures:** time from upload to first completed quiz; the share of first-time uploaders who finish a quiz; review within seven days among quiz completers; and accuracy on fresh questions testing previously missed concepts. Separately score citation correctness and no-evidence behavior on a labeled set. Collect event names and timing, not student document or answer text.

**First ticket after the smoke test:** Page-aware citations for one text PDF. Done when a student clicks a quote, opens the exact page, and gets an explicit no-evidence response to a question the selected PDF cannot support.

**Baseline verification:** `.venv/bin/python -m pytest backend/tests/test_core_workflow.py -q` (14 passed); `npm test -- --run src/components/__tests__/Dashboard.test.tsx` (3 passed). Both exited 0. These are local, not proof of live provider or production deployment health.
