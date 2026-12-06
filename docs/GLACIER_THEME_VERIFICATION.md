# Glacier Day / Glacier Night verification

Verified on 6 December 2026 in Chrome 158 on Linux. This is targeted theme verification, **not a claim of complete WCAG compliance**.

## Matched visual evidence

[Evidence manifest](GLACIER_THEME_MANIFEST.csv): 80 matched Day/Night pairs, with screen/state, viewport, exact raw paths, geometry result, measured text-contrast result and contact-sheet location. Raw PNGs and per-capture measurements are retained at `/tmp/opencode/glacier-dual-theme/screenshots/`; the compact sheets below are committed for durable review.

| Matched sheets: Day left, Night right | Coverage |
| --- | --- |
| [01 · Entry](images/glacier-themes/01-entry.webp) | Landing, login/error, admin, all four onboarding steps |
| [02 · Landing sections](images/glacier-themes/02-landing-sections.webp) | Features, method, reviews, about/footer, configuration fallback, actual production entry |
| [03 · Workspace](images/glacier-themes/03-workspace.webp) | Sources, empty/error, document tools/delete, saved conversation, code/math/citations |
| [04 · Reading](images/glacier-themes/04-readers.webp) | Split reader, text/PDF, highlights, summary/takeaways and loading |
| [05 · Practice](images/glacier-themes/05-practice.webp) | Flashcard generation/error/deck/answer/rating, quiz generation/loading/answer/feedback/results |
| [06 · Settings/system](images/glacier-themes/06-settings-system.webp) | Account, personalization, billing, data, auth loading/timeout, error boundary |
| [07 · Mobile entry](images/glacier-themes/07-mobile-entry.webp) | Entry, onboarding, workspace, source drawer |
| [08 · Mobile study](images/glacier-themes/08-mobile-study.webp) | Conversation, code/math, readers, summary, flashcards, quiz, settings |
| [09 · Interaction](images/glacier-themes/09-interaction-states.webp) | Hover, keyboard focus, disabled controls, passive source citation |
| [10 · Loading/errors/fallbacks](images/glacier-themes/10-loading-errors-fallbacks.webp) | Chat/tool loading, connection/PDF errors, reduced transparency/motion, forced colors, opaque glass |

Desktop captures use **1440 × 1000**; mobile uses **390 × 844**. Pairs use identical source data, scroll, zoom, state and fonts. Fonts are awaited; finite entrances finish and looping indicators are frozen at the same frame. All paired non-SVG element rectangles, font metrics, spacing, border widths and radii match at **0px difference** (measurements rounded to 0.01px). There is no document-level horizontal overflow. Reader and code panes retain their intentional internal scrolling.

Fixtures use real UI components with frozen synthetic documents, conversations and study data. Clerk, provider calls and highlight persistence are replaced **only in the external verification harness**, never in production authentication. Account placeholders are replaced with synthetic values for captures. Existing public marketing text is unchanged. The actual unconfigured application is also captured on port 3174.

## Contrast and states

Minimum token contrast across canvas, sidebar, surface, elevated and selected backgrounds:

| Role | Day | Night | Threshold |
| --- | ---: | ---: | ---: |
| Primary text | 13.49:1 | 11.29:1 | 4.5:1 |
| Secondary text / placeholders | 5.24:1 | 6.28:1 | 4.5:1 |
| Accent text / focus color | 5.58:1 | 5.98:1 | Text 4.5:1; focus 3:1 |
| Meaningful control boundary | 3.26:1 | 3.38:1 | 3:1 |
| On primary action | 6.44:1 | 8.65:1 | 4.5:1 |
| On hovered primary action | 8.21:1 | 10.66:1 | 4.5:1 |
| Syntax tokens, minimum | 5.24:1 | 5.98:1 | 4.5:1 |
| Status text on its paired surface, minimum | 5.91:1 | 6.77:1 | 4.5:1 |

The requested decorative borders remain exact; their 1.09–1.57:1 range is **not** used as the sole meaningful control boundary. Glass text also passes over black/white underlays: secondary-text worst case is **4.58:1 Day / 4.81:1 Night**.

The rendered-text scan composites actual foreground/background colors and opacity, checks visible text at 4.5:1 (large text 3:1), and reports **no active-text failures in the captured states**. Disabled-control exceptions are recorded separately, not counted as AA text passes. The scan is not a substitute for full accessibility testing.

- Keyboard-generated focus is visibly present: landing **3px / 4px offset**; composer and code region **2px / 3px offset**, with the corresponding theme focus color.
- Hover changes action color without changing geometry. Disabled actions remain natively disabled with a not-allowed cursor; source labels and answered-quiz information stay readable rather than fading with unavailable actions.
- Real multiline Python exercises comment, keyword, string, number and function colors. Fractions, subscripts and mathematical delimiters remain readable with identical geometry.
- A real one-page synthetic PDF renders through the locally bundled worker. Paper stays white with original dark text, while toolbar/gutters follow the theme. Loading/failure messages and PDF-to-text source-switch regressions are covered.

## Glass fallback results

Chrome media emulation confirmed `matchMedia` is true for reduced transparency, reduced motion and forced colors. Reduced preferences produce **opaque `#FFFFFF` Day / `#1E293A` Night**, with `backdrop-filter: none`. Forced colors yields the browser's opaque system canvas. Omitting the optional `@supports` enhancement produces the same opaque fallback; this checks the fallback cascade, **not a second browser without filter support**.

## Checks and limits

Focused command: **24 tests / 4 files passed**, exit 0:

```sh
npm test -- --run src/components/__tests__/GlacierTheme.test.ts src/components/__tests__/PdfViewer.test.tsx src/components/__tests__/VisualPrimitives.test.tsx src/components/__tests__/AiMessageRenderer.test.tsx
```

After the file-local Node type-reference correction:

```sh
npm test -- --run src/components/__tests__/GlacierTheme.test.ts # 6 passed; exit 0
npx tsc --noEmit                                            # exit 0
git diff --check                                            # exit 0
```

Integration owner also reported the full suite (**121 tests / 23 files**) and production build passing. PDF worker/error/source-switch tests were observed failing before their fixes. The token guard detects lowered syntax contrast.

**Not verified:** live Clerk-hosted sign-in dialogs, a real authenticated account, provider responses, Convex persistence, screen readers, Safari/Firefox, hardware performance or every possible document. A pre-existing PDF control defect also remains: some zoom-button steps are absent from the native zoom menu; captures use valid selectable levels. No credentials were available; no auth bypass was added. History is the existing saved conversation surface, not a separate new route. Screenshot provenance: current application UI, synthetic study/account fixtures, self-hosted product fonts; contact sheets are derived with FFmpeg. No runtime dependency was added.
