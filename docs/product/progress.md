# Acadira AI · product progress and handoff

**Updated:** 26 December 2026 · **Branch:** `feat/acadira-product-journey` (base `d9e1c1d0`) · **Overall status:** PARTIAL — core signed-in study loop is implemented and exercised; live provider generation and annotation sync remain externally blocked, and the full verification matrix is incomplete.

The route and workflow inventory lives in [coverage.md](coverage.md). That file is a source inventory with implemented/partial/untouched/blocked counts; this file records what was actually executed, what failed, and how to continue.

## Last verified step

A synthetic signed-in learner (`+clerk_test` Clerk development identity) completed the local return loop in Chromium against the running dev services:

1. Uploaded and opened synthetic `evals/fixtures/field-study/01-north-fen.pdf` via authenticated upload.
2. Observed the partial-index and annotation-sync notices and confirmed both remain visible in the active workspace.
3. Saved a selected passage as a note and confirmed the saved note persisted after reload.
4. Authored a manual quiz (“Which tray received full light?” / “Alder”) through **Quiz → Write my own**.
5. Submitted the wrong answer (“Willow”) → `0%`, **Saved to progress**, scheduled the editable Studio review task **“Review missed questions: 01-north-fen.pdf”** due **2026-12-27**.
6. Signed out and back in with the Clerk test identity, then confirmed the Home agenda and Planner both showed the due task on 27 December, and created/retained space **Field biology** with the source.
7. Exercised durable quick-practice recovery: started manual practice, left a partial answer (`Ald`), reloaded, saw **Resume practice · 01-north-fen.pdf**, reopened and confirmed `Ald` restored from local storage.
8. Corrected the answer to `Alder`, clicked **Finish Quiz** → `100%`, **Saved to progress**, practice draft cleared; after another reload no Resume button appeared.
9. Opened **Study Studio → Progress** and confirmed quiz history listed both attempts (`0/1 · 9s` and `1/1 · 14s`), `1/2 correct across 2 attempts`, `Practice missed (1)`, 26 December with 2 attempts, and the 27 December due task.

The first product/render inconsistencies found along the way were fixed instead of documented as passes:

- Partial-index/loading notices at 1440 px were stretching under the source rail or missing the shared notice styling; workspace notices now align with the main sheet and use the token surface (`src/styles/workspace.css`, `src/components/Dashboard.tsx`).
- Quick practice originally required a server `source_version` to save a draft; legacy documents without one now use the `original` scope and resume correctly, including a Dashboard regression test.
- Live chat generation failed during the journey with upstream provider errors; the UI kept the selected source, showed the failure, and manual practice still completed the study loop (see blockers).

**Current browser session:** `playwright-cli -s=fieldstudy` is signed in on `http://localhost:3174/`; manual theme override was removed so the app follows the local OS theme (light). Local services running: frontend `:3174`, FastAPI `:8000` (`/api/ready` reported ready), Convex dev service.

## Browser evidence captured

Screenshots are local session artifacts in `/tmp/opencode/` (not committed; synthetic data only). Inspect them before relying on an observation.

| Surface | Evidence file | Viewport / theme | Observed |
|---|---|---|---|
| Landing hero and below-fold start | `/tmp/opencode/final-landing-1440.png` | 1440 × 900, light | Edge-to-edge field hero, floating glass nav, single-line headline in pale sky, farmhouse clear of controls, cat lower-right, canvas transition. |
| Landing mobile | `/tmp/opencode/final-landing-390.png` | 390 × 844, light | Stacked hero, visible farmhouse and primary action, mobile nav control, no page horizontal overflow inspected. |
| Home / StudyHub | `/tmp/opencode/field-dash-light-1440.png` | 1440 × 900, light | Sidebar, agenda, intake, saved space, recents and account entry consistent. |
| Home mobile | `/tmp/opencode/field-dash-light-390.png`, `/tmp/opencode/field-dash-light-360.png` | 390 × 844 / 360 × 800, light | Document `scrollWidth === innerWidth` at 360 and 390; nav spans 320 px inside 360; content scrolls within `#study-hub-main`. |
| Account menu and Settings | `/tmp/opencode/field-account-menu-1440.png`, `/tmp/opencode/field-settings-account-1440.png`, `/tmp/opencode/field-settings-personalization-1440.png` | 1440 × 900, light | Account panel and Settings modal render; settings tabs readable. |
| Settings mobile | `/tmp/opencode/field-settings-360.png` | 360 × 800, light | Modal fits (`x=12, w=336`), no page-level horizontal overflow. |
| Dark theme | `/tmp/opencode/field-dash-dark-1440.png`, `/tmp/opencode/field-settings-dark-1440.png` | 1440 × 900, dark | Forest-anchored dark tokens applied (`html.dark`, `localStorage.theme === "dark"`, body background `rgb(16, 31, 25)`, text `rgb(242, 240, 230)`); contrast visually inspected. |
| Workspace / reader | `/tmp/opencode/field-workspace-noticefix-1440.png`, `/tmp/opencode/field-workspace-light-1440.png` | 1440 × 900, light | Reader, source rail, partial-index notice aligned at `x=252` (clear of 272 px rail), PDF page renders. |
| Manual quiz and completion | `/tmp/opencode/field-manual-quiz-1440.png`, `/tmp/opencode/field-practice-finished-1440.png` | 1440 × 900, light | Manual authoring form and `100%` / `Saved to progress` completion state inspected. |
| Studio Library / Planner / Progress | `/tmp/opencode/field-studio-library-loaded-1440.png`, `/tmp/opencode/field-planner-1440.png`, `/tmp/opencode/field-studio-progress-1440.png` | 1440 × 900, light | Saved note, quiz result, due task and quiz history reflect persisted server data; Studio tabs first show a loading label while `/library` resolves. |

No mascot motion recording exists yet; motion coverage is limited to component tests (`FieldCat`, `useLandingMotion`) and still frames.

## Checks run (26 December 2026)

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | Pass |
| Frontend tests | `npm test -- --run` | **45 files, 587 tests passed** (`/tmp/opencode/final-front3.log`) |
| Synthetic production build | `VITE_CLERK_PUBLISHABLE_KEY=pk_live_Y2xlcmsuZXhhbXBsZS5vcmck VITE_CONVEX_URL=https://ci.example.org VITE_BACKEND_URL=https://api.example.org npm run build` | Pass, built in 6.59 s (`/tmp/opencode/final-build2.log`); synthetic CI values only, never publish |
| Backend tests | `.venv/bin/python -m pytest backend/tests -q` | **1205 passed, 29 skipped** (Starlette httpx deprecation warning; `/tmp/opencode/final-backend2.log`) |
| Whitespace | `git diff --check` | Pass |

Focused checks also passed during the last fixes: `npm test -- --run Dashboard` (28 tests), and the legacy RAG quote-preview backend test inside the full backend suite.

## Working / implemented

- **Public site:** canvas/forest/moss/sky/amber tokens, local Manrope, edge-to-edge hero artwork, liquid-glass navigation/buttons with aligned hero refraction fallback, original tabby companion with wake/reduced-motion behavior and shared preference, below-fold interactive demos (TCP sample, notes/recall, tools, use cases, FAQ, closing action, footer) and legacy `#features`/`#about` aliases.
- **Theme:** System / Canvas Light / Forest Dark, pre-paint initialization, live OS change handling, settings descriptions; system preference restored after manual override checks.
- **Authentication entry:** simplified direct Clerk **Sign in / Create account** actions with accessible error alerts and retry focus; offline notice, unknown-route recovery screen and fragment handling in `AuthGate`; optional onboarding goal/course/exam date with skip and tab-scoped resume isolated by account/shared-device preference.
- **Student shell and home:** StudyHub sidebar/nav (Home, Library, Review, Planner, Progress), live due-card count, earliest saved task agenda, empty-state sample lecture intake, account/settings/sign-out controls, saved spaces.
- **Reader and workspace:** authenticated PDF/text/office/image viewing, selection actions **Save note** and **Make card** with document/version/page/passage attribution and pending/success/failure retry states; source rail selection; partial-index and stale-source handling; citation source resolution when evidence is available; split view, mobile reader/study switch, reader position/bookmarks.
- **AI / Studio / retention:** free-only server OpenRouter gateway, catalog/model selector, routing/planning and citations, legacy RAG quote previews, Studio library CRUD/permissions, written outputs, lesson plan, comparison, diagrams, tables/charts, slides, narration, collaboration codes, shared read views, planner tasks/calendar, quiz attempts and progress history. (Implemented paths beyond those exercised live are listed in coverage.md.)
- **Practice loop:** manual quiz authoring without a provider; quiz navigation, hints, explanations and scoring; durable per-owner/document/version practice drafts that survive reload and clear on completion/cleanup/shared-device reset; missed-question offer → scheduled editable Studio task; retry and progress aggregation.
- **Backend:** server-side Clerk auth and owner/source scoping, free-only model enforcement with no paid/local fallback, ingestion/coverage reporting, partial-index disclosure, storage and permission tests.

## Blocked or awaiting live verification

| Area | Status | Blocker / next check |
|---|---|---|
| Live free model output (chat, summaries, takeaways, AI quiz/cards, Studio generation) | **Blocked** | OpenRouter returned HTTP 429 `model_overload`, 503 `model_unavailable`, and 502 `provider_error` for free routes (`nvidia/nemotron-3.5-lightning:free`, `google/gemma-4-31b-it:free`, `openrouter/free`) during the milestone. Keep free-only/`allow_fallbacks:false`/`data_collection:"deny"`/fail-closed policy; retry when a free model is healthy. Do not add paid or local fallback. |
| PDF highlights / annotation sync | **Blocked** | Clerk development `/tokens/convex` returns HTTP 404 (missing `convex` JWT template). Reading, bookmarks and notes work; highlight save/erase/purge requires configured Clerk–Convex integration. |
| OCR/visual PDF coverage | Partial | `01-north-fen.pdf` extracts text for 3/3 pages with status `partial` because page images/vector visuals cannot be read; printed limitations are shown. Earlier local synthetic 64-page PDF recorded before OCR dependency was ready only had 45 extracted pages and needs re-upload/recovery. |
| Hosted identity/security panels, OAuth, email links, password reset, profile management | Awaiting tenant config/verification | Use disposable Clerk test identity and configured OAuth/email templates; verify cancellation, expired links and account deletion consequences. |
| Production credentials/staging | Not configured | No production Clerk/Convex/OpenRouter credentials, persistent staging storage, backup/restore rehearsal or load verification performed. |

### Remaining product and verification gaps

- **Verification matrix:** executed only Chromium at 360×800, 390×844, and 1440×900 (plus desktop dark). Still unverified live: 768×1024, 1024×768, 1366×768, 1920×1080, Firefox/WebKit, mobile dark, reduced-motion user preference, 200% zoom, full keyboard/focus-return pass, two-account isolation, slow network/offline recovery, interrupted upload/generation, large libraries and long-name stress, screen-reader announcements, layout-shift/latency measurements, mascot motion recording.
- **Source-led missing/partial capabilities** (see `coverage.md` IDs): public policy/help/changelog/article pages (P12–P15); global document/text/chat search and match deep links (H09); source rename/move/trash/restore and server course rosters (H11–H13); outline navigation and transcript reattachment (W15/W21); rich-text notes, backlinks, revision restore/conflict recovery (S12); reusable Studio presets and extra artifact formats (S13/S24); card edit/suspend/shuffle/undo and spaced-scheduling explanation (R04); timed-exam robust autosave and protected keys (R09); cross-device practice and task-completion linkage (R16); focus-timer pause/recurrence/persistence (R19); invites/expiry/transfer/leave/public share views (G05); account-wide preferences, export/portable archive, support ticket/report-answer/status history (M07–M08); instruction-role consoles (O05).
- **Dependency findings:** four low-severity KaTeX npm audit findings and Pillow `CVE-2026-137940` remain to track/upgrade under a controlled dependency change. Starlette emits an httpx deprecation warning in backend tests.
- **UX observation:** Studio tab data (`/library`) can take multiple seconds locally and shows “Loading saved work…” before resolving; consider a more explicit loading skeleton if latency persists after hosting/network conditions are known.

## Infrastructure and configuration needed

1. **Server-side OpenRouter free-only setup:** backend key and allowed free model catalog; verify `/api/ready` and `/api/models`; confirm failure handling remains fail-closed when all free routes fail. No client secrets.
2. **Clerk production/development instance:** valid publishable key, allowed origins, email/OAuth configuration, and a `convex` JWT template for annotations.
3. **Convex deployment:** `VITE_CONVEX_URL`, auth linkage, and tested anonymous/wrong-user denial.
4. **Persistent storage:** default JSON RAG storage path or reviewed opt-in `RAG_V2_ENABLED` database with migrations, backups and restore rehearsal. Do not enable V2 or alter schemas merely for verification.
5. **Optional local processors:** OCR, transcription and narration runtimes verified for expected formats/limits; absent capabilities should continue to be disclosed honestly.
6. **Deployment:** SPA fallback for unknown routes, HTTPS, security headers, environment build vars (`VITE_CLERK_PUBLISHABLE_KEY`, `VITE_CONVEX_URL`, `VITE_BACKEND_URL`) supplied at build time, and preview/staging records kept separate from production.
7. **No paid services / live billing:** pricing/checkout remains intentionally absent because the product is free-only; do not invent plans, prices or provider claims.

## Reproduction commands

From the repository root:

```bash
# 1. Check before starting duplicate services
curl -fsS http://localhost:8000/api/ready
curl -I http://localhost:3174

# 2. Run local services (if not already running)
bash backend/start.sh          # FastAPI on http://localhost:8000
npm run dev                    # frontend on http://localhost:3174

# 3. Checks
npx tsc --noEmit
npm test -- --run
.venv/bin/python -m pytest backend/tests -q
git diff --check

# 4. Synthetic production build (CI placeholder values; never publish)
VITE_CLERK_PUBLISHABLE_KEY=pk_live_Y2xlcmsuZXhhbXBsZS5vcmck \
VITE_CONVEX_URL=https://ci.example.org \
VITE_BACKEND_URL=https://api.example.org \
npm run build
```

Manual browser reproduction of the return loop (use disposable test accounts and the synthetic fixture `evals/fixtures/field-study/01-north-fen.pdf`):

1. Sign in with a Clerk test identity, import/open `01-north-fen.pdf`.
2. Select passage text → **Save note**; reload and confirm persistence.
3. **Learn → Quiz → Write my own**, enter a question/answer, **Start practice**, enter a wrong answer, finish and close → **Schedule review**; confirm Home agenda + Studio Planner task due tomorrow.
4. Start practice again, type a partial answer, reload, click **Resume practice** and confirm restoration; finish correctly → progress shows both attempts and cleared draft.
5. Sign out and back in; verify task, space, saved note and progress remain for the same account and are absent for a second account.

## Next actions (ordered)

1. Retry live generation while free OpenRouter routes are healthy; validate at least one cited chat answer, AI quiz and Studio output end-to-end with real HTTP responses and record failures honestly.
2. Configure the Clerk `convex` JWT template and verify highlight save/erase/reload plus second-account denial.
3. Complete the remaining viewport/theme/engine/reduced-motion/200%-zoom/keyboard verification matrix and capture missing screenshots/mascot frames; fix layout issues found.
4. Exercise two-account data isolation and sharing revocation live with disposable accounts; verify deleted-source citations cannot resolve.
5. Close the highest-value remaining product gaps in `coverage.md` (notes conflict/rich text, global search, flashcards editing/undo, timed-exam recovery, sharing invites/expiry) without claiming unsupported provider capabilities.
6. Re-run all checks, update this file and `coverage.md` with executed evidence, commit, push `feat/acadira-product-journey`, and open/update the PR against `main` (already required by `AGENTS.md`).
