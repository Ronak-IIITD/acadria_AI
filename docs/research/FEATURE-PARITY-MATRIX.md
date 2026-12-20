# Student feature parity • first authenticated pass

**Ran** = exercised through the stated result. **UI** = control, prompt or documentation in the product only. **?** = unverified, including paid paths. Reference codes link to the [inventory](COMPETITOR-FEATURE-INVENTORY.md) and [REA ledger](REA-INVESTIGATION.md); A codes to [Acadira source findings](../architecture/ACADIRA-TARGET-ARCHITECTURE.md). “Missing” is bounded to the reviewed student path. P0 protects data or correctness, P1 enables the core loop, P2 extends it, P3 requires a separate integration decision. The implementation column records the next action or verified slice, not a parity claim.

| Feature | YouLearn | NotebookLM | Acadira | Evidence | Implementation status | Priority | Acceptance criteria |
|---|---|---|---|---|---|---|---|
| Login, reset, account switch | Ran; email, Apple, Google UI | Ran Google | Partially implemented | Y1,N0,A1 | Preserve Clerk | P0 | Switching users clears previous view and denies reads |
| Student profile, interests, learning goals | ? | Starting intents UI | Partially implemented | N2,A1 | Persist goals | P1 | Preferences survive login and control suggestions |
| Home, quick create, recent activity, resume | Ran | Ran | Partially implemented | Y3,N1,A2 | Track opens and position | P1 | Latest studied item reopens on last page after reload |
| Search, sort, grid/list and filters | UI | UI | Partially implemented | Y3,N1,A2 | Extend scoped search | P1 | Find matching material, notes and spaces without foreign hits |
| Explore, Discover, featured examples | UI | UI | Missing | Y3,N1,A2 | Separate curated material | P2 | Opening a sample never modifies private study sets |
| Spaces, notebooks, collections | Ran | Ran; collection UI | Requires architectural improvement | Y4,N1–2,A2 | Server ownership | P1 | Create and rename, restore across devices |
| Descriptions, covers, icons, folders, course hierarchy | UI | Customize UI | Partially implemented | Y4,N2,A2 | Extend space metadata | P2 | Organize and move without losing notes or scope |
| Duplicate, archive, delete, pin, favorite | Delete source UI | Copy UI | Partially implemented | Y4,N2,A2 | Define lifecycle | P1 | Independent copies, reversible archive, explicit delete scope |
| Syllabus, exam date, countdown, reference papers | UI | ? | Missing | Y11,A2 | Connect exam goals | P2 | Time zone correct; exams use selected references only |
| PDF, plain text, batch upload | Ran | Ran | Partially implemented | Y5,N3,A3 | Added three-file regression | P0 | Reload original and isolate each source in generation |
| Word, slides, Markdown, RTF | UI except RTF | General docs UI | Partially implemented | Y5,N3,A3 | Add reader coverage | P1 | Preserve headings, slide references and tables |
| Spreadsheets, CSV/TSV, XLS variants | UI | ? | Missing | Y5,A3 | Parse bounded cells | P2 | Cite exact sheet and range; never execute formulas |
| Images, handwritten scans, OCR, tables | UI | Images UI | Missing | Y5,N3,A3 | Evaluate page coverage | P1 | Surface unreadable areas and verify numeric extraction |
| Paste text and create notes | UI | UI | Partially implemented | Y5,N3,A2 | Unify note and source lifecycle | P1 | Paste, name, index, edit and reindex correct revision |
| Web, arXiv, public file links | UI | UI; visible text only | Missing | Y5,N3,A3 | Isolated fetch | P2 | Reject unsafe targets, disclose omissions and provenance |
| YouTube transcripts and playlists | UI | Public transcript UI | Missing | Y5,N3,A3 | Import permitted transcripts | P2 | Seek to quoted timestamp; unavailable captions recoverable |
| Record, dictate, audio/video uploads, transcription | UI | Upload UI | Missing | Y5–6,N3,A3 | Require consent | P2 | Stop recording, transcribe, synchronize and purge |
| Drive, Books, textbooks and connected apps | ? | UI | Blocked or unverified | N1,N3 | Integration review | P3 | Explicit grants, revocation and refresh behavior |
| Source discovery and fast/deep research | Search UI | UI | Missing | Y6,N4,A4 | Keep separate from grounded chat | P2 | Require review before new sources enter scope |
| Processing, classification, duplicate handling and recovery | Upload progress ran | Upload ran | Requires architectural improvement | Y5,N3,A3 | Durable jobs | P0 | Observable progress, cancel, bounded retry, safe replay |
| Move, edit, rename and remove sources | UI | UI | Requires architectural improvement | Y4,N3,A5 | Repair deletion order | P0 | Failed deletion preserves all annotations and original |
| Explicit selection per chat and artifact | Context UI; exam ran | Ran | Partially implemented | Y6,Y11,N5–7,A4 | Align empty scope | P0 | Omitted/empty never expands to all; display effective inputs |
| Page jump, fit, zoom, search, thumbnails, rotate, fullscreen | Ran page jump; others UI | Extracted text ran | Partially implemented | Y7,N5,A5 | Extend reader | P1 | Keyboard and touch land on requested evidence |
| Highlights, capture, bookmarks, annotations, read aloud | UI | Citation highlight ran | Partially implemented | Y7,N5,A5 | Reconcile stores | P1 | Locate saved passage after reload, with keyboard alternative |
| Chapters, transcript search and playback | Chapters UI | ? | Missing | Y7,A5 | Time anchors | P2 | Search and seek preserve source version |
| Source guide, automatic overview, suggested next steps | Ran | Ran | Partially implemented | Y6,N5–6,A4 | Identify overview scope | P1 | Clearly distinguish full overview from selected evidence |
| Multi-source chat and calculations | Ran | Ran | Partially implemented | Y6,N5–6,A4 | Run correction benchmark | P0 | Pass original, corrected and distractor cases independently |
| Claim citations, quote and navigation | Page 2 ran | Highlight ran | Requires architectural improvement | Y6,N5,A4 | Preserve per-claim mapping | P0 | Every citation resolves to supporting version and span |
| Missing evidence and general knowledge | ? | Partial success | Partially implemented | N5,A4 | Separate modes | P0 | Abstain on absent ID; label any outside knowledge |
| Thread history, new tabs, edit, regenerate and delete | UI | Reload ran | Partially implemented | Y6,N7,A4 | Durable scoped threads | P1 | Reopen correct context; regenerate without losing original |
| Study mode, learning guide, custom instructions, answer length | UI | UI | Partially implemented | Y6,N6,A4 | Test level and Socratic behavior | P1 | Change style without altering evidence permissions |
| Streaming, status, stop and retry | Status ran | Status ran; stop UI | Partially implemented | Y6,N6,A4 | Cancel through provider | P1 | Interrupt without saving partial output as final |
| Math, tables, diagrams, code and languages | Math ran | Math ran | Partially implemented | Y6,N11,A4 | Test accessible formulas | P1 | Text equivalents and safe syntax rendering in both themes |
| Model choice, ratings, follow-ups, voice conversation | UI | UI | Partially implemented | Y6,N6,A4 | Connect feedback and permissions | P2 | Ratings scoped, voice opt-in, model failures visible |
| Copy, save answer, convert to editable note | Copy UI | Save ran; convert UI | Missing | Y8,N7,A6 | Preserve provenance | P1 | Saved note retains citations and identifies derived evidence |
| Block notes, slash commands, drag, floating editor | Note ran | Create UI | Missing | Y8,N3,A6 | Accessible editor | P2 | Autosave, undo and keyboard reorder survive reload |
| Summary, cheat sheet, key takeaways, custom ranges | UI | Overview ran | Partially implemented | Y9–10,N5,A6 | Versioned artifacts | P1 | Edit and regenerate with source attribution |
| Interactive reports, documents, study guides, glossaries, FAQ | UI for custom prompts | Reports UI | Missing | Y10,N8,A6 | Structured documents | P2 | Validate sections and evidence; export readable document |
| Chapter notes, revision sheets, formulas, comparisons | ? | ? | Missing | A6 | Templates with common schema | P2 | Validate scope, equations and comparison citations |
| Lesson plans and topic chapters | UI | ? | Partially implemented | Y10,A6 | Replace prompt-only plan | P2 | Plan links activities to goals and tracks completion |
| Deck creation, count, topic, image and difficulty | UI | UI | Partially implemented | Y10,N8,A6 | Multi-source decks | P1 | Validate cards, evidence and requested count |
| Due review, retention and spaced repetition | ? | ? | Partially implemented | A6 | Version review records | P1 | Ratings change next due date once and persist across devices |
| Multiple choice, true/false and short answers | MC ran; others UI | MC ran; short UI | Partially implemented | Y11–12,N10–11,A7 | Fixed draft and validation | P0 | Submit once; valid choices; no first-keystroke grading |
| Multi-select, blank completion, essays, math and coding | Types UI | Types UI | Missing | Y11,N10,A7 | Typed rubrics | P2 | Grade each type with accessible input and evidence |
| Mock exams, timed tests, past-paper practice | UI | ? | Missing | Y11,A7 | Separate exam policy | P2 | Timer survives refresh; no early answer disclosure |
| Hints, explanations, unknown/skip, answer feedback | Ran | Ran | Partially implemented | Y12,N11,A7 | Show expected answer | P1 | Distinguish unknown, wrong and unattempted |
| Retry missed, retake, score and timed results | Ran | Ran | Partially implemented | Y12,N11,A7 | Added session retries | P1 | Retry subset, freeze timer, restore full set on demand |
| Mistake chat, weak topics, adaptive follow-up | UI | UI | Missing | Y12,N11,A7 | Persist attempts | P1 | Explain a missed concept, reassess and update mastery |
| Daily plan, tasks, focus timer, calendar and streaks | ? | ? | Missing | A2,A7 | Study session records | P2 | Derive totals from actual events, including time zone changes |
| Analytics, learning paths and prerequisites | ? | Analytics UI | Missing | N2,A7 | Measure progress | P2 | Recommendations explain supporting observations |
| Mind map, knowledge/concept graphs, flowchart, timeline | UI | Map UI | Missing | Y9,N8,A6 | Linked nodes | P2 | Expand and trace an edge to evidence |
| Bar, line, pie, Venn, data tables and scientific diagrams | UI | ? | Missing | Y9,A6 | Accessible data views | P2 | Validate values and include textual alternative |
| Interactive explainers, whiteboard tutor, sites and comics | UI | UI | Missing | Y9,N9,A6 | Assess cost and sandbox | P3 | Keyboard navigation and no untrusted script execution |
| Infographics and presentation decks | ? | UI | Missing | N9,A6 | Style and length controls | P2 | Source-backed slides export and reopen correctly |
| Podcasts, audio brief, immersive, dual voice and recaps | UI | UI | Missing | Y10,N9,A6 | Provider evaluation | P2 | Verify audio, transcripts, chapters and speed |
| Narrated video, explainers and short lessons | UI | UI | Missing | Y10,N9,A6 | Require media approval | P3 | Play, seek, captions, source links and export |
| Generation jobs, usage, scheduling and notifications | UI | Quiz ran; others UI | Requires architectural improvement | Y10,N10,A3 | Durable job events | P1 | Reload, cancel, recover and charge once |
| Library, artifact edit/name, version, duplicate, delete | Sets UI | Quiz reload ran; menu UI | Partially implemented | Y10,N7,N10,A6 | Shared lifecycle | P1 | History and deletion scoped to owner and version |
| Sharing, permissions, link, collaboration | UI | Restricted UI | Missing | Y4,N12,A5 | Explicit grants | P0 | Deny by default, test revocation and downstream copies |
| Export PDF, Forms, open separately, download | PDF gated | UI | Partially implemented | Y7–8,N10,A5 | Authenticated exports | P2 | Export matches selected revision; failure explained |
| Search palette, shortcut help, keyboard accessibility | Ran subset | Partial | Partially implemented | Y13,N11,A8 | Keyboard review | P1 | Named controls, focus return, live status and math equivalents |
| Responsive panes, resizing, light/dark and transitions | Ran subset | Ran subset | Partially implemented | Y7,Y13,N2,N11,A8 | Device audit | P1 | No lost selection or overflow on resize; reduced motion |
| Account, preferences, help, support and mobile app links | UI | UI | Partially implemented | Y3,N0–1,A1 | Review privacy settings | P2 | Preference changes persist with correct owner |
| Limits, upgrade and billing controls | Upgrade gate ran | Usage UI | Blocked or unverified | Y8,N10,A3 | No paid operations | P3 | Show quota and estimate before consent; never charge on retry |
