# Public-first startup

The landing page no longer waits for Clerk initialization or token synchronization. Login and Admin can open while identity is loading; a later signed-out result does not reset the selected form or remount the landing page. Existing view transitions, themes and landing entrances are retained.

Private views still wait for the existing Clerk readiness/token synchronization path, or the existing backend-verified admin session path. Token fallback, onboarding decisions, backend authorization and configuration fallback are unchanged.

After 12 seconds without identity readiness, an in-flow, accessible sign-in notice offers **Reload and try again** without replacing the page or selected form. It clears when initialization completes. The notice reuses the existing configuration-notice styling, including navigation placement.

Only Dashboard is newly lazy-loaded. Its pending state says “Opening your workspace...” without a spinner; import failures still reach the existing outer ErrorBoundary. Signed-in visitors may briefly see the public page before their workspace is ready.

## Removed startup requests

A repository-wide, case-insensitive search (including hidden files and non-`src` code, excluding dependencies and generated builds) found no runtime Mammoth/JSZip consumers. The remaining architecture diagram and archived build references are not consumers. Uploads use `src/services/uploadService.ts`; actual DOCX/PPTX extraction is in `backend/app/services/document_service.py`.

The two unused synchronous CDN scripts and duplicate external KaTeX stylesheet were removed from `index.html`. Math styling remains locally imported by `AiMessageOpenUI.tsx`. No dependency, auth provider, environment or backend configuration changed.

## Focused verification — 2026-12-07

Logs and screenshots below are local verification artifacts under `/tmp/opencode/`, not shipped assets.

| Command | Exit / result | Log |
| --- | --- | --- |
| `npm test -- --run src/components/__tests__/AuthGate.test.tsx` before implementation | 1; 8 expected startup failures, 4 passing protections | `fast-start-red.log` |
| `npm test -- --run src/components/__tests__/AuthGate.test.tsx src/components/__tests__/LandingPage.test.tsx src/components/__tests__/LandingMotion.test.tsx src/components/__tests__/AiMessageRenderer.test.tsx` | 0; 49 tests passed | `fast-start-green-final.log` |
| `.venv/bin/python -m pytest backend/tests/test_core_workflow.py -k supported_formats_are_extracted_and_indexed -q` | 0; all 6 supported formats passed, 95 deselected | `fast-start-parsers.log` |
| `npm run build` before / after | 0 / 0 | `fast-start-baseline-build.log`, `fast-start-after-build.log` |

AuthGate tests cover immediate public content, either unresolved Clerk hook, pending tokens, timeout/reload/recovery/cleanup, stable landing/form identity, theme and view transitions, onboarding completion, and pending/denied/accepted stored-admin verification. Lazy workspace assertions wait for the actual result rather than using sleeps.

### Production preview evidence

Used isolated `npm run preview -- --host 127.0.0.1 --port 3176 --strictPort` before, and port `3177` after. The existing development server on `3174` was left alone. Fresh `npx --no-install agent-browser` sessions had no signed-in user; `network route **/clerk.browser.js* --abort` reproduced unavailable identity without changing application auth.

Animation-frame observations show the difference, not a universal load-time promise:

- Before, blocked Clerk: first app content was the spinner; at 12 seconds only the error remained. No marketing page appeared.
- After, blocked Clerk: landing appeared while Clerk was unresolved; at 12 seconds the notice appeared alongside the same page, without a spinner.
- After, normal network: one local run observed the landing at 160ms and Clerk loaded at 1694ms. These are sampled DOM states, not field Core Web Vitals or guaranteed timings.

`fast-start-before-browser.log`, `fast-start-after-browser.log`, `fast-start-after-resources.json` and `fast-start-normal-resources.json` retain the observations. Cold public resource checks found no removed CDN files, Dashboard chunk, PDF vendor/worker or answer-renderer chunks. This is deferred work, not a reduction in the total authenticated application:

| Production entry | Before gzip | After gzip |
| --- | ---: | ---: |
| JavaScript | 150,529 bytes | 116,049 bytes |
| CSS | 19,807 bytes | 16,188 bytes |

Early/settled screenshots: `fast-start-before-{early,settled}.png`, `fast-start-normal-{early,settled}-1440.png`, `fast-start-mobile-{early,settled,timeout}.png`, `fast-start-after-timeout-1440.png`, and `fast-start-reduced-{early,settled}-{1440,390}.png`. Reduced-motion captures use Night; the existing entrances are suppressed and no animations were running. Desktop 1440×900 and mobile 390×844 showed no horizontal overflow. Mobile timeout feedback remained readable above the landing.

Desktop/mobile checks exercised Start exploring → login → back, Admin → back, navigation, theme switching and scroll reset. `fast-start-desktop-cta.log`, `fast-start-mobile-cta.log` and `fast-start-mobile-menu.json` record the results. No credentials were entered or authorization bypassed.

An initial automated mobile click during the existing entrance missed and timed out (`fast-start-mobile-browser.log`); the rerun after the entrance settled passed. The entrance itself was not changed. A real reload-button check also returned directly to the public page without a spinner (`fast-start-retry.log`).

## Limits

No live signed-in browser was available; deterministic Clerk/backend fixtures are the private-gating evidence. Full-suite/type checks and final review are separate parent-owned checks. Existing warnings about browser-data freshness, Zod annotations, an empty highlight chunk, test KaTeX quirks mode and FastAPI lifespan deprecations remain. Broader auth races and provider/network speed are outside this startup-only change.
