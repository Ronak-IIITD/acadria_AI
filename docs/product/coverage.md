# Acadira AI · route, state and workflow coverage

**Partial · 26 December 2026.** Source inventory of `feat/acadira-product-journey`, base `d9e1c1d0`, including in-progress working-tree changes. This is a documentation pass; the table counts below remain source-inventory states. Executed browser and test evidence, including the current signed-in return-loop run, is recorded separately in [progress.md](progress.md) so unexecuted rows are not promoted here.

## How to read the inventory

The unit is a numbered screen or workflow, including required missing destinations. Repeated records with identical handlers share a row. Dialogs, commands, job states and direct entry points are included; individual controls, API verbs, test cases and viewport variants do not add to the counts.

- **I** = implemented for the specific outcome described in source, awaiting execution. **P** = partial path, outstanding behavior named. **U** = untouched requirement; no matching application path found. **B** = verification depends on an external configuration, grant or inbox unavailable in this review. **V/F** require a current executed pass/failure. Categories are exclusive; a zero in Failed does not establish a pass.
- Entry column gives the role by section unless overridden. **Owner** means a signed-in student using their own records; browser keys are convenience scoping, never server authorization. **Reader/editor** require a signed-in account and the corresponding code. **Guest** has no study-data rights.
- Evidence abbreviations are file stems: `C` = [components](../../src/components), `T` = [component tests](../../src/components/__tests__) (`Name.test.tsx` unless specified), `A` = [API routes](../../backend/app/routes), `B:` = [backend tests](../../backend/tests) (`test_name.py`). Named suites are inspection targets, sometimes covering only adjacent behavior. The last column gives a recovery step or acceptance test still to run. All enabled actions are unverified in this pass.

| Product area | Discovered | Implemented | Partial | Verified | Failed | Blocked | Untouched |
|---|---:|---:|---:|---:|---:|---:|---:|
| Public site | 16 | 9 | 3 | 0 | 0 | 0 | 4 |
| Authentication | 12 | 8 | 1 | 0 | 0 | 3 | 0 |
| Home and library | 13 | 9 | 1 | 0 | 0 | 0 | 3 |
| Study workspace | 22 | 15 | 4 | 0 | 0 | 2 | 1 |
| AI and Studio | 24 | 16 | 7 | 0 | 0 | 0 | 1 |
| Practice and progress | 20 | 15 | 5 | 0 | 0 | 0 | 0 |
| Sharing | 5 | 4 | 0 | 0 | 0 | 0 | 1 |
| Account management | 8 | 4 | 1 | 0 | 0 | 1 | 2 |
| Operational tools | 5 | 3 | 1 | 0 | 0 | 0 | 1 |
| Backend integrations | 9 | 7 | 0 | 0 | 0 | 2 | 0 |
| **Total** | **134** | **90** | **23** | **0** | **0** | **8** | **13** |

## Route resolution and evidence boundaries

[Build entries](../../vite.config.ts) are [index.html](../../index.html) and [onedrive-redirect.html](../../onedrive-redirect.html). [Bootstrap](../../src/main.tsx) → [App](../../src/App.tsx) → [AuthGate](../../src/components/AuthGate.tsx) selects `landing`, `login`, `onboarding` or `dashboard`. [Dashboard](../../src/components/Dashboard.tsx) switches `home`/`study`, reader, dialogs and [Studio](../../src/components/StudyStudio.tsx) in memory. `/` is the application entry. Names below such as Library, Planner and Progress are UI destinations. No independent paths for courses, sources, notes, attempts, shares, account panels or authenticated Back/Forward history were found. A rewritten unknown URL may display the entry screen; hosting behavior needs a direct navigation test.

The API origin is separate. [Server registration](../../backend/app/main.py) mounts eight groups under `/api`; API paths in the tables omit that prefix unless stated. The [client library contract](../../src/services/library.ts) defines 17 formats plus two specialized quiz choices (essay and coding), and five other stored kinds (note, task, attempt, exam, space). The same document can appear in Home, Sources, search, a saved space and a citation without acquiring additional permissions.

**Historical only.** [Implementation log](../implementation/PROGRESS.md), 21–24 December: the 24 December entry reports 547 frontend and 1,024 backend passes, 24 guarded skips, local media checks and Chrome at 320/390/820/1440 px with simulated identity/network. Earlier entries cover the synthetic field study, Studio, retrieval and review. Their totals overlap; do not add them. Later source supersedes earlier open items such as PDF rotation, fullscreen and edit codes. [Glacier screenshots and limitations](../GLACIER_THEME_VERIFICATION.md) and [capture index](../GLACIER_THEME_MANIFEST.csv) predate the current landing work. [AI evaluation](../quality/AI-EVALUATION.md) and [feature comparison](../research/FEATURE-PARITY-MATRIX.md) provide historical scope and hypotheses. None establishes live authorization, current visual quality or a completed return journey.

## Public site · guest

| ID | Entry and goal | Data, action → expected result | Evidence | State | Recovery / next check |
|---|---|---|---|---|---|
| P01 | `/`, `#home`, `#landing-content` | Skip, brand and hero links navigate the field hero; Start exploring opens Login; signed-in users resolve through the gate | [LandingPage](../../src/components/LandingPage.tsx), T LandingPage | I | Check direct fragments, crop, image failure and authenticated startup |
| P02 | Header, narrow menu | Open section links, theme or sign-in; close on selection, Escape or resize | C LandingHeader, T LandingPage | I | Check Tab containment, scroll unlock and focus return |
| P03 | Wake the cat | Pointer or keyboard activates the companion; check preference and reduced motion | [FieldCat](../../src/components/landing/FieldCat.tsx), T LandingMotion | I | Capture resting/wake frames, hidden and offscreen states |
| P04 | `#product` sample tutor | Choose a fixed TCP question and toggle its cited excerpt; no private request | [LandingDemos](../../src/components/landing/LandingDemos.tsx), T LandingPage | I | Change question; confirm old highlight clears |
| P05 | `#why-it-works` | Select sample text, save a sample note, answer and restart in memory | C landing/LandingDemos, T LandingPage | I | Test keyboard order, wrong answer and reset |
| P06 | `#review` recall | Schedule and retry an illustrative miss locally; no actual due event | C Footer, LandingPage, landing/LandingDemos | I | Test direct navigation, incorrect retry and reset |
| P07 | `#tools` | Arrow between notes, cards, map and media examples; toggle timestamp | C landing/LandingDemos | I | Check focus, narrow text and separation from real artifacts |
| P08 | `#students` | Follow use-case links to sample workflows | C LandingPage | I | Check all three destinations including P06 |
| P09 | `#faq`, closing action, footer | Expand answers, enter Login or open external support/issues and repository | C Footer, LandingPage, T LandingPage | I | Check disclosure keyboard use and link targets; never post private material |
| P10 | Incoming legacy fragments | Base `#features` and `#about` belonged to Features and About; current equivalents are tools and students | C Features, About, LandingPage | P | Preserve old fragment targets and test direct reload; detached illustrations are not routes |
| P11 | Product/tool detail links | Samples cover several tools; no separate catalog of inputs, limitations and start actions | C LandingPage, landing/LandingDemos | P | Verify every marketed capability against an enabled workflow |
| P12 | About, contact, help, changelog/editorial | No connected article index, search, article, no-results or feedback submission views found | C Footer, AuthGate | U | Confirm support destinations and approved copy; test empty/error states |
| P13 | Privacy, terms, accessibility, data policy | No approved public policy routes found | C Footer, index.html | U | Obtain decisions and revision dates before publishing |
| P14 | Pricing, usage, checkout and portal return | No plan purchase, reset or billing callback screen found | C AuthGate, SettingsPanel | U | Keep purchase links absent pending a real offering and sandbox checks |
| P15 | Unknown URL, offline, maintenance, server error | No dedicated recovery destinations found; runtime render fallback is A02 | C AuthGate, ErrorBoundary | U | Test host 404/5xx and reconnection with an unsent draft |
| P16 | Search/social entry | Root title/description exist; canonical, preview, sitemap and private indexing policy need review | index.html, C AuthGate | P | Inspect served metadata and anonymous previews |

## Authentication and onboarding · guest → owner

| ID | Entry and goal | Data, action → expected result | Evidence | State | Recovery / next check |
|---|---|---|---|---|---|
| A01 | Boot with invalid configuration | Missing Clerk key or Convex URL shows dismissible notice and setup alert instead of starting login | [main test](../../src/main.test.tsx), [validation](../../src/lib/frontendConfig.ts) | I | Correct configuration and restart; retest missing and malformed values |
| A02 | Render exception | Boundary shows Try Again and Refresh Page | C/T ErrorBoundary | I | Reset subtree, then reload; test unsaved state loss |
| A03 | Session resolution | Await identity and fresh token; timeout after 12 s or missing token exposes reload; lazy workspace has opening state | C/T AuthGate, [token tests](../../src/lib/__tests__/clerkToken.test.ts) | I | Test late token, expired session, offline reload and account switch |
| A04 | Login → sign in | Back returns to landing; Sign in launches Clerk with origin fallback | C/T Login | I | Retry opening after alert; verify real credentials and return |
| A05 | Login → sign up | Open registration directly, return through gate | C/T Login, AuthGate | I | Test duplicate identity, cancelled modal and validation |
| A06 | Hosted OAuth provider / callback | `openSignIn` delegates available identities and actual callback to tenant | C Login, [appearance](../../src/lib/clerkAppearance.ts) | B | Use configured test identity; verify cancel, denied scope, failed callback and safe return |
| A07 | Verification or email-link entry | No app-owned callback, resend or verified-state screen found | C Login, AuthGate | B | Test tenant templates, cooldown, used/expired link and wrong browser with a test inbox |
| A08 | Forgot password → reset email | Provider-managed recovery availability unknown | C Login | B | Verify reset, invalid link, resend and subsequent sign-in; no local reset URL assumed |
| A09 | First session → welcome/profile | Missing both name fields opens setup; navigate back/continue, edit display name or skip | C/T Onboarding, AuthGate | I | Check unnamed returning user and absent browser storage |
| A10 | Preferences → finish | Interests, course, goal and exam date use owner draft and profile metadata; save then reach Home | [Onboarding](../../src/components/Onboarding.tsx), T Onboarding | I | Retry failed updates, inspect draft after skip, shared-device mode and cross-account separation |
| A11 | First import after setup | Home offers intake or optional TCP lecture via `addTextSource`; no automatic course creation established | C/T StudyHub, Onboarding | P | Retry failed sample or reload if indexing; verify goal handoff and owner copy after reload |
| A12 | Sign out / identity change | Home or Sources sign-out returns to `/`; owner change clears scoped history and remounts Dashboard | C/T StudyHub, AuthGate, [storage](../../src/lib/studyStorage.ts) | I | Reauthenticate as another learner, then original owner; check retained work and cleanup preference |

## Student home and library · owner

| ID | Entry and goal | Data, action → expected result | Evidence | State | Recovery / next check |
|---|---|---|---|---|---|
| H01 | Home, `#study-hub-main` | `GET /documents` → skeleton, first-material intake or populated recents/grid | [StudyHub](../../src/components/StudyHub.tsx), T Dashboard | I | Retry or dismiss list error without losing a concurrent upload |
| H02 | Material search and layout | Filter filename/type, sort newest/name/largest, choose grid/list, open by ID | T StudyHub | I | Clear no-match state; test duplicate long names and large lists |
| H03 | Continue reading / recent | Browser recent IDs resolve to available owner files; open last successful read | C/T Dashboard, [reader storage](../../src/lib/readerStorage.ts) | I | Reload after failed open or deleted record; verify page restoration |
| H04 | Home agenda | Read `/library` for due cards and next task; open Review or Planner and refresh after close | C StudyHub `Agenda`, T Dashboard | I | Retry failed load; check empty, overdue, today and local midnight |
| H05 | Study spaces → new/edit | Save browser-local name, folder, goal, exam date and available sources; open saved selection | [StudySpaces](../../src/components/StudySpaces.tsx), T StudyHub | I | Reject stale tab writes; edit unavailable selections and check name collisions |
| H06 | Space actions | Pin, duplicate with independent chat key, archive, restore or confirm deletion | C StudySpaces, T StudyHub | I | Cancel deletion; verify original sources and other spaces remain |
| H07 | Back up / Restore backup | Private Library snapshot → restore as local copy, without chat or overwriting active space | C StudySpaces, T StudyHub, B:library | I | Check missing/version-changed sources and foreign account denial |
| H08 | Space → Calendar (.ics) | Dated space produces an exam event download | [calendar tests](../../src/lib/__tests__/examCalendar.test.ts), C StudySpaces | I | Verify date, escaping and local calendar import; no external write implied |
| H09 | Search and commands, Ctrl/⌘+K | Match spaces, source names, saved work and commands; ↑/↓, Enter open result, Escape returns focus | C/T CommandPalette | P | Retry library read; full permitted document/chat search and match-level links outstanding |
| H10 | `?` or keyboard help | Open shortcut dialog outside typing context; Escape dismisses | [ShortcutsHelp](../../src/components/ShortcutsHelp.tsx), T CommandPalette, Dashboard | I | Verify shortcut conflicts and trigger focus |
| H11 | Source lifecycle | Space actions do not provide file rename, move, favorite, bulk operations, trash or restore | C FileList, StudyHub | U | Define file retention and permanent-delete semantics before adding restore |
| H12 | Course overview and membership | A local space groups selected files; no server course roster, member overview or automatic space sync found | C StudySpaces, Dashboard | U | Test multi-device course membership and removal when available |
| H13 | Activity / notifications | Import rows and Studio jobs are separate; no global inbox, mark-read or notification preferences found | C FileUpload, StudyStudio | U | Reopen jobs after refresh and verify links enforce current permissions |

## Study workspace · owner

| ID | Entry and goal | Data, action → expected result | Evidence | State | Recovery / next check |
|---|---|---|---|---|---|
| W01 | Open file or space → study header | Return Home, toggle rail, enter split, collapse or resize reader, keep one chat pane | C Dashboard, SplitView, T Dashboard | P | Check keyboard resize and focus; durable per-user layout needs verification |
| W02 | Compact shell | At ≤768 px switch Reader/Study; below desktop rail threshold use Sources drawer, Tab and Escape | C Dashboard, SidebarMenu, T SidebarMenu, Dashboard | I | Rotate, open software keyboard, close document and verify draft/evidence survives |
| W03 | Sources → selection | Search/sort, toggle eligible IDs, see count, save changed space selection, read chosen source | C/T FileList, Dashboard, [status rules](../../src/lib/documentStatus.ts) | P | Partial warns; failed/indexing excluded. Reload or reupload; check select-all/none, labels and reindex gaps |
| W04 | Per-file tools → Delete | Confirm permanent `DELETE /documents/{document_id}`; remove local references, separately purge PDF annotations | T FileList, Dashboard, AccountData; A upload | I | Cancel or retain after refusal; retry orphan cleanup only after verified list; test stale citations |
| W05 | Add content / Choose files / drop | `/upload` accepts PDF, TXT, DOCX, MD, RTF, PPTX, PNG and JPG/JPEG; preserve server IDs and coverage | [FileUpload](../../src/components/FileUpload.tsx), T FileUpload, B:upload | I | Exercise unsupported, corrupt, encrypted, oversized, duplicate and partial OCR cases |
| W06 | Batch result panel | Split batches by count/bytes, stop in flight, retain successes, send remaining unsent files | T FileUpload, [upload tests](../../src/services/__tests__/uploadService.test.ts), A upload | I | Reconcile unconfirmed items with server before retry; check 11 files and 50 MiB boundary |
| W07 | Paste text dialog | Preview safe title and up to 100,000 characters → upload UTF-8 TXT | C/T FileUpload | I | Correct empty, binary or excessive input; retry retained draft |
| W08 | Convert to text dialog | CSV/TSV headings → labeled rows; SRT/VTT → timed text; confirm previews | T FileUpload, [tables](../../src/services/tableIngestion.ts), [captions](../../src/services/transcript.ts) | I | Cancel, fix malformed rows/cues, keep valid siblings |
| W09 | Web page dialog | Direct public HTTPS → `/upload/web` → private static text snapshot with URL/time | T FileUpload, B:web_import, web_fetch | I | Reject credentials, query, fragment, redirects, private addresses and >1 MiB; check uncertain result before resending |
| W10 | Audio or video dialog | Consent and capability check → `/upload/transcription` → review captions before importing text | C/T MediaTranscription, B:transcription | I | WAV/MP3/M4A/MP4, 25 MiB, 600 s; fall back to SRT/VTT on unavailable model |
| W11 | Cloud disclosure → Google Drive | Configured picker and limited grant copy chosen files into upload | C/T GoogleDriveImport, [adapter](../../src/lib/googleDrive.ts) | B | Verify authorized picker, cancel, script denial, size checks, account change and access release |
| W12 | Cloud disclosure → OneDrive | Configured Microsoft account selects copies; `/onedrive-redirect.html` bridges popup response | C/T OneDriveImport, [adapter](../../src/lib/oneDrive.ts) | B | Register exact callback, close failed popup and retry; check expired access |
| W13 | Direct video link / live recording | No YouTube transcript fetch or microphone recording with pause/resume/discard found | C FileUpload, MediaTranscription | U | Use authorized caption files; separate recording consent from chat speech features |
| W14 | Reader → PDF | Owner `/documents/{document_id}/content` → render pages, enter number, ←/→, +/−, 0 fit, R/Shift+R, fullscreen | [PdfViewer](../../src/components/PdfViewer.tsx), T PdfViewer | I | Check corrupt file, blocked fullscreen, bounds, zoom menu and stale render cleanup |
| W15 | PDF tools | Search literal text, wrap previous/next, show thumbnail strip, B/bookmarks and version-scoped position | C pdf/ReaderTools, pdf/PdfThumbnails, T PdfViewer | P | No-match, storage denial, stale version and citation interruption; outline navigation outstanding |
| W16 | Annotation toolbar and selection | Authenticated highlight, pen, color/opacity, erase and clear page via [Convex](../../convex) | C pdf/PdfToolbar, T PdfViewer, [annotation tests](../../src/components/__tests__/annotationStorage.test.ts) | I | Drop sync, keep reading; verify rotated geometry, reload and second-user denial |
| W17 | Selection popover → Ask | Selected passage enters tutor workflow; close selection to return | C PdfViewer, Dashboard, T PdfViewer | I | Verify scope when reading a deselected file; test selection lost on page switch |
| W18 | PDF selection → Save note / Make card | One-page text and attribution → `/library`; card requires question, uses excerpt as back | C/T PdfViewer | I | Retry retained draft after token failure; inspect Library before repeating an uncertain save |
| W19 | Text / office reader | TXT/MD, extracted DOCX/PPTX/RTF via `/documents/{document_id}/preview`, original download where offered | T PdfViewer, A upload | I | Preserve download on preview failure; switch files while pending |
| W20 | Image reader | PNG/JPEG with OCR text and normalized citation region | T PdfViewer, Dashboard, B:ocr_upload | I | Check unreadable image, missing OCR and stale preview |
| W21 | Transcript reader | Match quoted cue, attach local recording, select timestamp to seek; detach on source change | C TranscriptReader, T PdfViewer | P | Reattach after reload; verify seek, unsupported media, transcript search/follow and timestamp bookmarks |
| W22 | Read aloud | Local voice reads page or text; stop or navigate to cancel | C ReadAloud, T PdfViewer | I | Test unavailable/removed local voice and no remote fallback |

## AI and Studio · owner

| ID | Entry and goal | Data, action → expected result | Evidence | State | Recovery / next check |
|---|---|---|---|---|---|
| S01 | Chat / Learn empty state | Open Sources or choose starter; Notes and Lesson Plan prepare editable prompts | C StudyToolsBar, T CalmChatWindow | I | Verify no send until confirmation and draft across tabs |
| S02 | Model selector, Level Up+, Study settings | `/models` ID, mode, answer length and custom instructions feed next turn; style stored per owner | C ChatInputArea, T ChatModels, [style tests](../../src/lib/__tests__/chatStyle.test.ts) | I | Retry failed catalog; warn on blocked storage; inspect provider payload |
| S03 | Send question | Enter sends, Shift+Enter inserts newline; selected files → `/chat` → answer, abstention or error | [chat client](../../src/services/geminiService.ts), T CalmChatWindow, B:core_workflow | P | Stop, retry original or edit; check quota, late reply and deselection. `/chat/stream` exists separately; reconnect UI unproven |
| S04 | Saved conversation / search | Owner, space and file set scope local history; search question/answer, Escape; confirm clear | [history tests](../../src/lib/__tests__/chatHistory.test.ts), T CalmChatWindow | P | Deny storage, switch user/scope, remove last source; named/pinned threads, export and feedback outstanding |
| S05 | Answer blocks and code | Render lists, tables, math and code safely; copy answer or code | C AiMessageRenderer, CodeCanvas, T AiMessageRenderer, CalmChatWindow | I | Test clipboard denial, unsafe markup, huge blocks and fallback text |
| S06 | Citation → reader | Claim quote or legacy badge → current ID/version, page, region or caption when available | T CalmChatWindow, Dashboard, B:rag/test_chat_v2 | I | Test same-name files, missing source, wrong version, unsupported question and return to conversation |
| S07 | Completed answer → Save to note | Convert eligible answer to editable draft with available references → explicit save | T CalmChatWindow, StudyStudio, C Dashboard | I | Exclude errors/abstentions; check legacy attribution and fresh Library read |
| S08 | Learn → Summary picker | Choose conversation or a single document; back/cancel or generate in chat | C ChatSummaryDialog, T CalmChatWindow | I | Check disabled empty choices, Stop and provider failure |
| S09 | Source tools → Summary | `/summary` → modal, switch mode, regenerate or copy | C SummaryViewer, T Dashboard, B:core_workflow | I | Test empty/partial output and clipboard refusal |
| S10 | Takeaways | `/takeaways` → panel, copy one/all or regenerate | C KeyTakeawaysPanel, T Dashboard, StudyToolsAccessibility | I | Retry rejected generation; confirm repeated bullets retained |
| S11 | Studio → Library | Fetch `/library`, search title/body/type, open revision, duplicate eligible records, print text, confirm delete | C/T StudyStudio, B:library | I | Retry, clear search, check deleted grants, print contents and stale revisions |
| S12 | New note / Edit as note | Plain title/body, preserve references, explicitly save revision; confirm Add as source for independent TXT copy | T StudyStudio, B:library | P | Preserve conflict draft; check copy after later edits. Rich text, backlinks, autosave and revision restore outstanding |
| S13 | Studio → Create | Select ready versions, format, focus, count, difficulty, language as applicable → private job | C StudyStudio, A studio, B:studio | P | Correct invalid scope, count or missing references. Audience, cost visibility and reusable presets outstanding |
| S14 | Job detail → preview | `/studio/jobs/{id}` running → completed preview, failed or cancelled; save, retry or delete | T StudyStudio, B:studio_jobs | I | Reopen after reload, cancel then fence late result; reuse request ID after lost response; three-attempt limit |
| S15 | Written generation | Guide, summary, takeaways, glossary, FAQ, outline and timeline share cited section renderer | [StudioDocument](../../src/components/StudioDocument.tsx), B:studio | I | Verify each format, quotes and plain-text fallback after inconsistent structured data |
| S16 | Lesson plan | Inspect lesson steps and evidence; save to Library | C StudioDocument, A studio | I | Reopen and compare sequence and references |
| S17 | Comparison | Choose at least two sources and inspect generated comparisons | C StudyStudio, A studio | I | Reject one source; check conflicts and citation coverage |
| S18 | Mind map / concept graph | Expand branches by keyboard and open their own passages | C StudioDocument, T StudyStudio | P | Test repeated pages and invalid branch fallback; node tutoring and free zoom outstanding |
| S19 | Scientific diagram | Ordered step lines → cited process or closed cycle with 2–12 steps | C ScientificDiagram, T StudyStudio, B:studio_jobs | I | Correct mismatched endpoints or missing source contribution |
| S20 | Venn diagram | One or two sources with two sets → inspect region members and references | C StudioVenn, T StudyStudio, B:studio_jobs | I | Correct duplicate/invalid members; reject extra sources |
| S21 | Data table and charts | 2–12 same-unit measurements → exact values, chart modes and math quiz actions | C StudioTable, T StudyStudio, B:studio_jobs | I | Check mixed units, negative/zero totals, inaccessible evidence and readable table |
| S22 | Slides | Previous/Next through saved sections and evidence; optional narrated visual output | C StudioDocument, StudioMedia, T StudioMedia | P | Check boundaries, playback failure, editing and export limitations |
| S23 | Podcast script / narration | Inspect script, request `/studio/narration`, play, change speed, jump sections and download captions | C/T StudioMedia, B:narration, media_roundtrip | P | Preserve script if rendering unavailable; two voices, richer voice choice and durable playback resume outstanding |
| S24 | Additional artifact formats | No dedicated formula sheet, custom report, infographic or separate recap generator found | [formats](../../src/services/library.ts), C StudyStudio | U | Validate evidence, editing and export before advertising |

## Practice, planning and progress · owner

| ID | Entry and goal | Data, action → expected result | Evidence | State | Recovery / next check |
|---|---|---|---|---|---|
| R01 | Learn or source → Flashcards | Single-source chooser if needed, generator → `/flashcards` → browser deck | C FlashcardGenerator, [hook](../../src/hooks/useFlashcards.ts), T AccountData | I | Check invalid generation, missing storage, same owner after reload |
| R02 | Study local deck | Reveal, ↑ flip, ←/→ navigate, 0–5 rate; write immediately, finish or restart | C FlashcardDeck, T StudyToolsAccessibility | I | Close immediately after rating, reopen and check due date |
| R03 | Studio Create → Flashcards | Generate cited cards, preview and save server deck | C StudyStudio, A studio, B:studio | I | Reject malformed cards and unavailable source versions |
| R04 | Home or Studio → Review | List due Studio decks, reveal, Again/Hard/Good/Easy → persist changed revision and next due | C StudioDocument, T Dashboard, StudyStudio | P | Check next read and zero-due state. Local decks separate; edit/suspend/shuffle/undo and schedule explanation incomplete |
| R05 | Learn or source → Quiz | Choose eligible source, configure generator, `/quiz` → quick practice | C QuizGenerator, T CalmChatWindow, B:core_workflow | I | Cancel selection or retry failed generation; verify which attempts reach Progress |
| R06 | Studio → Quiz / Start quiz | Generate and save versioned questions; practice immediately or reopen quiz | C StudyStudio, T StudyStudio, B:studio | I | Withhold broken evidence; confirm save before leaving preview |
| R07 | Practice question | Single choice, true/false, short answer, multi-select and fill blank; hints, unknown, feedback and explanation | C QuizTaker, FillBlank, MultiSelectAnswers, T StudyToolsAccessibility | I | Test exact sets, edit before submit, skipped answers and retry resets |
| R08 | Saved table → math | Create measurement or symbolic quiz; validate calculation, units and evidence | C MathAnswer, T StudyStudio, [polynomial tests](../../src/domain/__tests__/polynomial.test.ts) | I | Reject conflicting keys, stale values and invalid expressions |
| R09 | Saved quiz → timed test | 1–180 minutes, save and close, resume same deadline, submit or expire → score | C TimedTest, T StudyStudio | P | Test interruption before save and duplicate submission. Client holds keys and clock; secure exam, flags and robust autosave outstanding |
| R10 | Create → Essay | Review one prompt, write timed/untimed, lock and self-assess with references | C WrittenAssessment, T Essay | I | Check expired blank, revision conflict and unavailable evidence |
| R11 | Create → Coding exercise | Choose language, submit text, inspect sample/rubric and self-assess without execution | C WrittenAssessment, T Coding, B:studio_jobs | I | Check interrupted draft, missing rubric and separate score |
| R12 | Results → practice missed | Freeze result, review reasoning, restart or retry misses; Studio records attempts | T StudyToolsAccessibility, StudyStudio | I | Verify unknown counts, no duplicate writes and cleared retry answers |
| R13 | Progress → history | Read attempts, dates, streak, accuracy including retries; list self-assessments separately | C/T StudyStudio | P | Verify empty and incomplete submissions; no evidence of retention or calibrated mastery estimates |
| R14 | Practice focus → review source / follow-up | Up to two unresolved topics by current source/page; generate narrowly scoped follow-up | T StudyStudio, Dashboard | I | Skip unavailable versions; verify another correct attempt updates recommendation |
| R15 | Miss → Explain with tutor | Current cited IDs and retained answer details → bounded question in chat | T StudyStudio, Dashboard | I | Hide stale action; verify no unrelated evidence or overwritten draft |
| R16 | Quick quiz miss → scheduled review | After saving attempt and closing quiz, Schedule review opens a source-linked Studio task with missed prompts due tomorrow locally; edit and save explicitly or dismiss | C Dashboard `handleQuizComplete`, StudyStudio, T Dashboard | P | Sign out/in, reopen Planner task and retry in Progress. Automatic linkage of task completion to successful recall and equivalent Studio quiz scheduling remain unproven |
| R17 | Library / Planner → task | Create/edit date and text, see upcoming/overdue then undated tasks, toggle completion | C StudyStudio, T Dashboard, StudyStudio | I | Check undated task in Library, empty Planner and conflicting updates |
| R18 | Progress → month calendar | Local tasks and quiz counts → change month, open task | C StudyStudio `StudyCalendar`, T StudyStudio | I | Check month and timezone boundaries |
| R19 | Commands → focus timer | 25-minute deadline persists across in-app navigation; stop or dismiss at zero | C Dashboard `FocusTimer`, T Dashboard | P | Check refresh; pause, recurrence, budgets and reminder delivery outstanding |
| R20 | Quiz generator → manual practice | Author questions without a provider; Dashboard passes questions to practice and associates misses with the chosen source | C/T QuizGenerator, Dashboard | I | Verify failed-generation fallback, ignored late response and persisted attempt after reload |

## Sharing · owner, signed-in reader or editor

| ID | Entry and goal | Data, action → expected result | Evidence | State | Recovery / next check |
|---|---|---|---|---|---|
| G01 | Owner → Share text | Preview title/body; create, replace or revoke `/library/{id}/share`; exclude jobs, quizzes, attempts, cards, tasks, exams and backups | T StudyStudio, B:library | I | Verify old code after replacement, save and deletion; inspect text for private details |
| G02 | Reader → Open shared → Read | Code → `POST /library/shared` → text view without underlying files or editable owner record | C StudyStudio, B:library | I | Retry correct code after unavailable/revoked response; check stale displayed copy and downloads |
| G03 | Owner → Collaborate | Plain note only; issue/replace/revoke independent `/library/{id}/edit-code` | T NoteCollaboration, B:library | I | Owner save revokes edit grant; test old code after rotation |
| G04 | Editor → Open for editing | `/library/collaboration` POST reads, PUT saves title/body by revision; edit invalidates read grant | T NoteCollaboration, [grant storage](../../backend/app/services/library.py) | I | Copy unsaved text after revocation, confirm reload on conflict and verify owner sees latest |
| G05 | Invite email, public link, request access | No anonymous study view, invite route, recipient membership, expiry, already-joined, transfer or leave workflow found | C AuthGate, StudyStudio, A library | U | Require sign-in return, explicit included material, unavailable state and two-account revocation tests |

## Account management and support · owner

| ID | Entry and goal | Data, action → expected result | Evidence | State | Recovery / next check |
|---|---|---|---|---|---|
| M01 | Home account popover / Sources account menu | Identity, theme, settings and sign-out; dismiss by Escape/outside | T StudyHub, SidebarMenu | I | Check focus and mobile drawer dismissal |
| M02 | Settings → Account | Wait for identity, inspect name/email/join date, Manage profile opens Clerk | [SettingsPanel](../../src/components/SettingsPanel.tsx), T AccountData | I | Verify missing profile fields and modal return |
| M03 | Hosted profile → email, methods, sessions | Available security panels depend on tenant configuration | C SettingsPanel, T AccountData | B | Test reauthentication, active sessions and account deletion consequences with disposable identity |
| M04 | Personalization / theme buttons | Choose light/dark; inspect browser persistence and companion controls | [theme tests](../../src/contexts/ThemeContext.test.tsx), C ThemeToggle, SettingsPanel | P | Check first paint, system changes, reduced motion and disabled storage |
| M05 | Data Controls → shared device / clear local | Opt into sign-out cleanup or confirm local reset; hosted records remain | T AccountData, [storage](../../src/lib/studyStorage.ts) | I | Cancel, deny storage, inspect both owners after reload |
| M06 | Data Controls → Delete Studio library | Confirm reviewed snapshot → `/library/clear`; remove saved work and grants | T AccountData, B:library, studio_jobs | I | Reject changed snapshot and ensure late jobs cannot restore deleted data |
| M07 | Account-wide preferences and portability | No unified timezone, reading, notification, connected-account, usage or whole-account export/erase workflow established | C SettingsPanel, A library | U | Define retention and verify separate document, Studio, annotation and identity stores |
| M08 | Contextual help / report answer | Public issues link and shortcuts exist; no private in-app support ticket, answer report or status history found | C Footer, CalmChatWindow | U | Require explicit consent for attachments and test submission failure |

## Operational tools · API origin

| ID | Entry and goal | Data, action → expected result | Evidence | State | Recovery / next check |
|---|---|---|---|---|---|
| O01 | Guest `GET /`, `/api/health` | Service metadata/docs pointer and liveness response | [main](../../backend/app/main.py), B:backend_error_handling | I | Check API origin independently of frontend |
| O02 | Guest `GET /api/ready` | Readiness checks → ready or 503 with failed checks | backend/app/main.py, B:rag/test_readiness | I | Resolve missing dependencies and repeat; liveness alone is insufficient |
| O03 | API documentation | Root advertises `/docs`; verify deployed schema and any `/redoc` or `/openapi.json` exposure | backend/app/main.py | P | Check reverse-proxy policy; do not treat documentation as admin authorization |
| O04 | Signed-in `GET /api/rag/debug` | Current-user diagnostics, no ordinary dashboard link | A chat, B:auth_middleware | I | Check anonymous denial and absence of other users’ data |
| O05 | Instructor, organization, support or admin console | No role-specific application route found; obsolete `admin_session` key is removed | C AuthGate, Dashboard | U | Keep operations separate; verify role rules before adding navigation |

## Backend integrations · permissions and failure boundaries

| ID | Entry and goal | Data, action → expected result | Evidence | State | Recovery / next check |
|---|---|---|---|---|---|
| B01 | Protected API caller | [Auth middleware](../../backend/app/middleware/auth.py) checks identity; scoped handlers and account limits protect private actions | B:auth_middleware, core_workflow | I | Repeat missing, expired, wrong-user, quota and provider-error cases |
| B02 | Public model discovery | `GET /models`, `/models/{model_id:path}` list or resolve catalog; selection checked again for generation | A models, B:chat_models, openrouter_service | I | Check invalid ID, outage, unlisted/paid rejection and no paid fallback |
| B03 | Owner ingestion and storage | Upload, `/upload/progress/{batch_id}`, list, original, preview and delete use scoped records; default JSON path | A upload, B:source_ingestion, rag/test_legacy_storage, rag/test_originals | I | Verify fresh read after restart, mixed failure, cross-account denial and cleanup |
| B04 | Owner → optional V2 | `RAG_V2_ENABLED` selects alternate runtime; inspect ingestion, index worker, readiness, retrieval and generation independently | [RAG tests](../../backend/tests/rag), [setup](../CORE_WORKFLOW.md) | I | Use disposable configured database only; check migration, interrupted worker, version isolation and stale index |
| B05 | Owner → tutor planning and history | `VITE_RAG_V2_PLANNING_ENABLED` exact opt-in sends up to three prior scoped questions; `/chat/stream` and `DELETE /chat/history` separate from local UI | A chat, T CalmChatWindow, B:chat_history_clear, rag/test_planning | I | Switch scope, retry interrupted stream, verify server clear does not affect another account |
| B06 | Owner → live model output | Chat, legacy study tools and `/studio/generate` or jobs require applicable model configuration for provider-backed output | B:core_workflow, studio, openrouter_service | B | Authorized free-model credentials/catalog needed; compare answer support, abstention and quota behavior with fixtures |
| B07 | Owner → Studio persistence | Revisioned private snapshots, grants and generation records persist separately from documents | [library routes](../../backend/app/routes/library.py), B:library, studio_jobs | I | Check duplicate IDs, interrupted writes, concurrent edits, cancellation and stale save |
| B08 | Owner → live annotation sync | Clerk-linked deployment required for real Convex reads, changes and purge | [setup](../CONVEX_SETUP.md), [highlight hook](../../src/hooks/useHighlights.ts) | B | Verify authenticated deployment and two-account denial with synthetic PDFs |
| B09 | Owner → optional local processing | OCR, Whisper transcription and narration have separate runtime dependencies | [deployment notes](../PRODUCTION.md), B:ocr_upload, transcription, narration, media_roundtrip | I | Check absent binaries, timeout, limits, consent, temporary-file cleanup and a completed output |

## Verification still required

1. **First unresolved journey:** follow [local setup](../CORE_WORKFLOW.md) with disposable learners. Import the [report](../../evals/fixtures/field-study/01-north-fen.pdf), [correction](../../evals/fixtures/field-study/02-erratum.txt) and [independent trial](../../evals/fixtures/field-study/03-south-fen.txt). Reload and select only report and correction. Ask for corrected Willow mass and growth (expected 3.20 g and 60%). Open supporting passages, save a note, reopen it, miss a quiz question, schedule that concept, sign out/in, complete it and reread the result. Record the first broken transition by ID. A generic task or unrelated card does not prove R16.
2. **Evidence and privacy:** add timed captions and a local recording. Deselect the PDF, check returned evidence, seek a citation, ask an unsupported question, delete the source and retry old references. With learner B try direct opens, downloads, search, print/export, cached views, read and edit codes before and after revocation. Use disposable records only.
3. **Recovery:** for every applicable row check fresh/returning, loading, empty, populated, long input, invalid input, denial, timeout, offline, partial failure, retry, cancellation and success. Interrupt a batch and a Studio job, reload during generation, exhaust quota in a controlled test, close an exam midway and verify exact record counts after retry. Read persisted state afresh; capture actual terminal job state.
4. **Appearance and access:** no current desktop/mobile pairs, motion recordings, screen-reader results or performance deltas are attached to this pass. All combinations of 360×800, 390×844, 768×1024, 1024×768, 1366×768, 1440×900 and 1920×1080 with Chromium, Firefox, WebKit, both themes and normal/reduced motion remain unverified here. Capture viewport and full-page views per distinct layout after assets load. Include Tab order, focus return, 200% zoom, mobile keyboard, safe areas, Back, slow network, long names, equations, wide tables and denied storage.
5. **Current checks to record separately:** from repository root, `npm test -- --run`, `npx tsc --noEmit`, `npm run build` with [release configuration](../PRODUCTION.md), and `.venv/bin/python -m pytest backend/tests -q`. See [scripts](../../package.json) and [repository checks](../../AGENTS.md). Record revision, environment, counts/skips and evidence links before changing verification status. Historical totals above are excluded.
