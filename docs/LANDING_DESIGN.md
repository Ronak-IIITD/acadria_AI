# Water-lily landing

Scope: public landing only. Authenticated workspace, shared Glacier palette, auth and provider contracts remain unchanged.

## Direction contract

**Thesis:** A place to make room for curiosity. The supplied water-lily painting supplies a recognizable atmosphere; the real learning workflow supplies proof.

**Own-world:** Glacier ink and solid blue actions over visible painterly water, ivory light and muted sage. Instrument Serif regular/italic display, existing Inter interface. Reflective glass frames opaque reading surfaces.

**Story:** Recognize a lifelong learning workspace, see selected sources becoming an explanation and practice, then start exploring through existing authentication.

**First viewport:** A 62px glass navigation bar at 28px; centered two-line expressive headline around 180px, exact supporting copy, paired 50px actions, then a 1120px illustrative workspace entering around 640px. Mobile keeps a full-size conversation, not a shrunken desktop. Navigation gains a denser glass backing on scroll; a single short, staggered entrance settles within 700ms.

**Form:** seed: none (pinned). “actual background image I want used in Acadira's hero”; “Begin with the hero and navigation”; specification pins centered typography and emerging product preview. Code-led, no substitute generation.

**Finish:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Scroll motion contract — December 2026

**Focal moment:** the existing “From source to understanding” steps become one reversible learning scene. The same selected biology document stays in view as its passage becomes a question and explanation, then a recall card. These are illustrative examples, not live AI or verified citations.

**Continuity:** native scroll directly controls the scene’s progression beside the three real steps; scrolling back revisits the earlier stage. Supporting benefit rows and lower-page headings arrive once, quietly. The painting, first-viewport geometry, hero entrance and AuthGate fade stay unchanged.

**Feedback:** the scene’s numbered reading stages and progress line follow position without becoming fake buttons or announcing every scroll to assistive technology. Only one story panel is readable at a time; the handoff is discrete so stopping mid-scroll never overlays two texts. Existing controls, focus, anchors and auth callbacks retain their behavior.

**Budget and fallback:** one landing-scoped observer; one coalesced animation-frame update only while the scene intersects the viewport; no per-pixel React state, idle loop, parallax, new assets or dependency. Only transforms and opacity change per frame. Default HTML shows all three examples. Reduced motion or unavailable observer/frame/preference APIs keep the examples static and complete, with no sticky scene or pending reveals. Live preference changes and unmount release all work. Phone and short-height layouts must remain readable with native scroll.

## Product truth

Supported: source upload (PDF, TXT, DOCX, MD, RTF, PPTX, PNG, JPG), local OCR for scanned pages and images with coverage warnings, source selection/search/sort, questions, summaries, takeaways, flashcards, quizzes, PDF reading/highlighting, and image previews with extracted OCR text. Recordings stay browser-local; automatic transcription, URL ingestion, collaborative editing, clinical outcomes and verified citations are not advertised. Source badges identify supplied context, not claim verification. Preview is explicitly illustrative.

## Rights and assets

User confirmed rights for **public use** of supplied artwork (“Rights confirmed”), relayed by orchestrator 2026-12-07. Source: `Acadira_Landing_Agent_Pack/references/02-water-lily-hero.webp`, 2048×1152. No artist/title attribution was supplied; none is invented. Responsive derivatives preserve the actual painting with no blur or synthesized content. Full source and derivatives documented in `public/images/README.md`.

Instrument Serif is self-hosted under its SIL Open Font License; existing Inter remains the UI face. Brand assets and the existing Night lettering derivative are reused unchanged.

## Baseline evidence

Personally inspected refs 01–03, all three supplied SVGs, and the real landing before implementation.

- `/tmp/opencode/acadira-brand-sheet.png` (rendered original logo/icon/favicon on both canvases, existing Night derivative)
- `/tmp/opencode/acadira-baseline-day-1440.png` (real public app)
- Vite: `npm run dev -- --host 127.0.0.1`, `http://127.0.0.1:3174`, `/tmp/opencode/acadira-landing-vite.log`
- Parent baseline: 24 test files / 159 tests, TypeScript and production build exit 0.

## Focused verification

`npm test -- --run src/components/__tests__/LandingPage.test.tsx`: RED exit 1, 6 failed / 4 passed before implementation; `/tmp/opencode/acadira-hero-red.log`. Updated expectations cover approved copy/art, real anchors, callbacks, menu focus/lock, Escape, section selection, desktop resize, unmount and auth entry cleanup.

GREEN: same command exit 0, 10/10 tests, `/tmp/opencode/acadira-hero-green.log` (2026-12-07). Full suite/build/typecheck are owned by the parent and were not rerun here.

### Hero review gate

Real public app, agent-browser cached CLI (`/home/ronak-anand/.npm/_npx/6de2aa2fded2970c/node_modules/@agent-browser/cli-linux-x64-gnu/bin/agent-browser`), isolated session `acadira-landing-design`. Commands: `open http://127.0.0.1:3174`, `set viewport 1440 900` / `set viewport 390 844`, `find role button click --name 'Switch to dark mode'` / `'Switch to light mode'`, `wait --fn 'document.getAnimations().every(a => a.playState === "finished")'`, `screenshot <path>`. All exited 0. Waited for fonts/images and settled transitions; personally opened all four final captures:

- `/tmp/opencode/acadira-hero-day-1440.png`
- `/tmp/opencode/acadira-hero-night-1440.png`
- `/tmp/opencode/acadira-hero-day-390.png`
- `/tmp/opencode/acadira-hero-night-390.png`

1440px geometry is identical between themes: nav y28/h62, heading y176/h182, actions y469/h50, preview y623/w1120. At390px: heading y135/h107, actions y397–503 (stacked), preview y582/w350. No horizontal overflow in either inspected size.

Desktop artwork contrast was measured against every pixel in the text bounding rectangles with text temporarily hidden, then restored (background captures `/tmp/opencode/acadira-contrast-background-{day,night}.png`). Standard sRGB relative luminance, conservative full-rectangle minimums: Day H1 7.83:1 / description7.36 / microcopy6.82; Night H1 8.26 / description7.22 / microcopy6.69. Solid primary label: Day6.44 / Night8.65. Log: `/tmp/opencode/acadira-hero-contrast.log`. This is not a full-page WCAG audit.

Browser interactions exited0; `/tmp/opencode/acadira-hero-browser.log`: mobile opening focuses Product and locks body; Escape restores menu-button focus and scrolling; Product closes menu/releases lock and reaches `#product`. Real Start exploring reaches existing Welcome back/Clerk screen; Back to Home returns to landing. No authentication bypass and no signed-in test.

**Gate approved by orchestrator after personally opening all four captures and logs.** The hero composition was retained while completing the lower page.

## Built narrative and implementation boundaries

The finished order is hero/product proof → three benefits with explanatory, flashcard and library figures → three real steps → five learner workflows → matched Day/Night reading views → closing action → compact footer.

The figures are composed HTML using real product workflow/content patterns, explicitly illustrative, not embedded live authenticated workspaces. Tools are static figure labels with no tab roles, selection underline, hover treatment or dummy handlers. The prompt-shaped fake input was removed. There are no rendered testimonials, invented usage numbers, social profiles or dead legal/pricing links. The legacy `Testimonials.tsx` remains unused rather than being deleted as unrelated cleanup.

Footer destinations are the live page anchors and the existing GitHub issues support URL. Admin callback remains intact. No auth, admin, dashboard, provider, backend, shared palette or dependency files were changed.

All public landing rules now live in `src/styles/landing.css`; superseded landing rules were removed from `global.css`, preserving its shared brand rules. `.impeccable/design.json` adds a scoped `extensions.landingMarketing`; it does not replace the old app metadata. Pre-existing Glacier Sky global-sidecar drift is documented rather than repaired outside scope.

## Final focused tests

Exact command: `npm test -- --run src/components/__tests__/LandingPage.test.tsx`

| Stage | Exit | Result | Log |
|---|---:|---|---|
| Hero RED | 1 | 6 failed / 4 passed | `/tmp/opencode/acadira-hero-red.log` |
| Hero GREEN | 0 | 10 passed | `/tmp/opencode/acadira-hero-green.log` |
| Narrative RED | 1 | 4 failed / 9 passed | `/tmp/opencode/acadira-narrative-red.log` |
| Resize-focus RED | 1 | 1 failed / 12 passed | `/tmp/opencode/acadira-resize-focus-red.log` |
| Final GREEN | 0 | 13 passed | `/tmp/opencode/acadira-narrative-green.log` |

Tests cover exact copy/art, real navigation/footer destinations, three auth actions and admin callback, illustrative proof, matched theme content, keyboard menu focus/wrapping/Escape, body lock, selection cleanup, resize focus recovery, unmount, auth entry and shared theme switching. Parent’s test-isolation review was applied: the viewport uses `vi.stubGlobal` and `afterEach` restores all stubbed globals, preventing test-order leakage. The focused rerun remains13/13, exit0, in the final GREEN log. Existing Browserslist/baseline-browser-mapping freshness warnings remain; no dependencies were changed.

### Resize-test strength check

Parent-assigned mutation: temporarily invert `window.innerWidth > 1000` to `< 1000`, then run **only**:

```sh
npm test -- --run src/components/__tests__/LandingPage.test.tsx -t 'releases the menu scroll lock'
```

Expected **RED exit1**,1 failed/12 skipped: the mobile navigation incorrectly remains mounted at1440px. `/tmp/opencode/acadira-resize-mutation-red.log`. The exact original condition was immediately restored. `sha256sum -c /tmp/opencode/acadira-resize-mutation-before.sha256`: **exit0**, source checksum `8a09bfcca82c23a27a0e030397a1ad47b5b0b78285c8446d414380e8a4b41804` matches; `/tmp/opencode/acadira-resize-mutation-restored.log`. No mutation ships. The full **focused landing file only** was then rerun:13/13, **exit0**, final GREEN log above. No full-suite run.

## Final browser verification

CLI alias used below:

```sh
AB=/home/ronak-anand/.npm/_npx/6de2aa2fded2970c/node_modules/@agent-browser/cli-linux-x64-gnu/bin/agent-browser
"$AB" --session acadira-landing-design open http://127.0.0.1:3174
"$AB" --session acadira-landing-design set viewport 1440 900
"$AB" --session acadira-landing-design wait --fn 'document.fonts.status === "loaded" && document.getAnimations().every(a=>a.playState === "finished")'
"$AB" --session acadira-landing-design screenshot /tmp/opencode/acadira-final-light-1440.png
"$AB" --session acadira-landing-design screenshot --full /tmp/opencode/acadira-final-light-full.png
```

Theme changes use the existing toggle. Capture passes wait for fonts, the art image and all entrance/theme transitions. Captures start at document top. All named final screenshots below were personally opened, not merely generated. First full-page captures were inspected before a single material correction batch (desktop-resize focus recovery); final captures confirm the same composition. Superseded CSS had already been removed before that capture pass. Parent independently opened all six final viewport captures and both full-page captures and returned no visual defects.

### Responsive matrix

`set viewport <width> <height>` + `eval` assertions over `document.documentElement.scrollWidth <= innerWidth`, art completion, font loading and geometry: **exit0**; `/tmp/opencode/acadira-responsive-matrix.log`.

Both themes:320×844,390×844,768×1024,1024×900,1440×900,1920×1080. No horizontal overflow. Headline and preview geometry match between themes. At1440 the approved y176 headline/y469 action/y623 preview are unchanged. The smaller width gracefully changes the layout rather than shrinking a whole screenshot.

Final required captures (all in `/tmp/opencode/`):

| View | Day | Night |
|---|---|---|
|390×844|`acadira-final-light-390.png`|`acadira-final-dark-390.png`|
|768×1024|`acadira-final-light-768.png`|`acadira-final-dark-768.png`|
|1440×900|`acadira-final-light-1440.png`|`acadira-final-dark-1440.png`|
|Full page at1440|`acadira-final-light-full.png`|`acadira-final-dark-full.png`|
|Full page at390|`acadira-final-light-390-full.png`|`acadira-final-dark-390-full.png`|
|844×390 landscape|`acadira-final-light-landscape.png`|`acadira-final-dark-landscape.png`|
|200% zoom-equivalent|`acadira-final-light-zoom-equivalent.png`|`acadira-final-dark-zoom-equivalent.png`|

Landscape and zoom-equivalent assertions: **exit0**, `/tmp/opencode/acadira-motion-landscape-performance.log`. The 200% check uses `set viewport 720 450 2`:720 CSS pixels at DPR2, equivalent reflow for a1440×900 display at200%. It is **not** a claim that the browser’s native zoom control was exercised. Content remains scrollable and has no horizontal overflow; the header intentionally uses the mobile disclosure.

### Supplemental mobile lower-page evidence

Real configured app at390×844/DPR1, `document.fonts.ready`, all image decodes and entrance/theme transitions settled, document scrolled to top, then `screenshot --full`: **exit0**, `/tmp/opencode/acadira-mobile-fullpage-evidence.log`. Both full-page files are390×6611 and were personally opened:

- `/tmp/opencode/acadira-final-light-390-full.png`
- `/tmp/opencode/acadira-final-dark-390-full.png`

Readable1:1 crops were also created from those exact captures with ImageMagick `convert -crop ... +repage` (**exit0**) and personally opened:

- `/tmp/opencode/acadira-final-{light,dark}-390-benefits-crop.png` —390×1644 at y1048
- `/tmp/opencode/acadira-final-{light,dark}-390-themes-crop.png` —390×1094 at y4873
- `/tmp/opencode/acadira-final-{light,dark}-390-footer-crop.png` —390×312 at y6299

Observed no clipped text, overlapping elements or horizontal overflow in the benefits, steps, audiences, matched theme proof, closing or footer in either theme. Both reported scrollWidth390. These supplementary observations are implementation-writer browser evidence; they do not expand the independent reviewer’s stated eight-capture scope.

### Keyboard, navigation and authentic app entry

`press Tab` / `press Enter` / `press Shift+Tab` / `press Escape`, normal `find role ... click`, width changes and browser assertions: **exit0**, `/tmp/opencode/acadira-final-interactions.log`.

- Skip link is the first tab stop, has a solid visible focus ring and focuses `#landing-content`.
- Opening navigation focuses Product and locks body scroll. Wrapping/Escape work. Escape restores the menu button and scroll state.
- Resizing to desktop closes the menu, releases body lock and focuses the now-visible home link, not a hidden menu button.
- All three menu links close the disclosure, release scroll lock, focus their real destinations and settle at115px below the viewport top.
- Header CTA from an open menu reaches the **real** Welcome back screen and releases lock. Back to Home returns to landing.
- Footer Admin Access reaches the **real** Admin Access screen; Back to App returns to landing.
- Root theme preference matches stored preference after reload.

Opened evidence: `acadira-final-menu-dark-390.png`, `acadira-final-login-768.png`, `acadira-final-admin-768.png`.

No credentials were entered. Signed-in onboarding/dashboard/provider functionality was not browser-tested by this landing task.

### Missing-configuration integration regression

The fixed header could cover the existing in-flow setup warning. Parent approved one scoped exception:

```css
.auth-config-notice ~ div .landing-header { position: sticky; }
```

This selector does not match the healthy application and ceases to match immediately after warning dismissal. No auth/main code was changed.

Checked the5193 listener, then launched a genuinely missing-config **separate** Vite instance with process-only empty overrides:

```sh
VITE_CLERK_PUBLISHABLE_KEY='' VITE_CONVEX_URL='' nohup npm run dev -- --host 127.0.0.1 --port 5193 --strictPort > /tmp/opencode/acadira-missing-config-vite.log 2>&1 < /dev/null &
```

Launch **exit0**. No real `.env` values were read, printed or edited by the agent. Isolated browser session `acadira-landing-fallback`, `open http://127.0.0.1:5193`, `set viewport 1440 900 1` / `set viewport 390 844 1`, normal theme-toggle and Dismiss clicks. Assertions compare real `getBoundingClientRect()` values and computed positioning.

| Both themes | Warning bottom | Nav top before dismissal | After dismissal |
|---|---:|---:|---|
|1440px|58.59px|58.59px / sticky|28px / fixed|
|390px|160.97px|160.97px / sticky|16px / fixed|

No intersecting bounds and no horizontal overflow in all four cases. Healthy3174 selector-match assertion is false and its header remains fixed.

All8 before/after captures were personally opened: `/tmp/opencode/acadira-fallback-{light,dark}-{1440,390}-{before,after}.png`.

Initial combined script exited1 only because its final healthy-app assertion raced React mounting; **all fallback assertions/captures had passed**. Original log retained: `/tmp/opencode/acadira-missing-config-regression.log`. Retried that probe after `wait --text 'For the endlessly'`: **exit0**. Then repeated all four before/after assertions and healthy-selector isolation with correct waits: **exit0**, `/tmp/opencode/acadira-missing-config-regression-final.log` (assertion repeat uses900px height at both widths; captures retain390×844). No configured viewport-matrix rerun was needed; the exception does not match it.

After completing evidence, the isolated5193 server was stopped. Verified listener and command identified PID233191 as this task’s `vite --host 127.0.0.1 --port 5193 --strictPort`, then `kill -TERM 233191`: **exit0**. A final `ss -ltnp '( sport = :5193 or sport = :3174 )'` confirmed5193 closed and the real3174 preview still running.

### Reduced motion, contrast and automated audit

`set media light reduced-motion` + `eval` assertions: **exit0**. `matchMedia` true; zero running animations; root scroll behavior `auto`; glass backdrop filter `none`. Opened capture: `acadira-final-reduced-motion-768.png`. Ordinary motion is restored with `set media light`.

`a11y --tags wcag2a,wcag2aa --json` at1440px in each theme: **exit0**,22 passed rules, zero violations. `/tmp/opencode/acadira-a11y-{light,dark}.json`. One incomplete contrast rule covers28 hero/preview nodes because axe cannot resolve the image/overlap background. Manual pixel-background hero results are recorded above; opaque preview text uses the unchanged Glacier token pairs. This is not full WCAG certification or a screen-reader audit.

Fresh-load browser console/page-error checks found no application errors. Console contains existing Vite/React development information and the existing Clerk development-key warning. Interrupted earlier HMR logs are not used as final regression evidence.

## Assets and local rendering measurements

Each optimized image was fetched from the running app with:

```sh
curl -fsS -o /dev/null -w 'HTTP=%{http_code} bytes=%{size_download}\n' http://127.0.0.1:3174/images/<filename>
```

All **exit0/HTTP200**: mobile42278 bytes,960px60312,1440px123066,2048px218802. The responsive matrix records actual `currentSrc`: mobile crop at320/390,960px at768 on its initial selection,1440px at1024/1440 and2048px at1920. Browsers may retain a larger cached candidate during later resizing. FontFaceSet checks confirm both self-hosted Instrument Serif styles loaded; no external font service is used.

`impeccable embed-prompt <file> --prompt <origin>` wrote per-file `.webp.json` provenance sidecars (WebP fallback, not embedded comments). `impeccable embed-prompt --scan public/images`: **exit0**,5 rasters/0 missing; `/tmp/opencode/acadira-art-provenance-scan.log`. Actual provenance is in `public/images/README.md`; the Instrument Serif OFL ships with the fonts.

Exact lab command: `"$AB" --session acadira-landing-design vitals http://127.0.0.1:3174 --json`, once at1440×900/DPR1 and once at390×844/DPR1. Both **exit0**. Chrome158, local Vite development server, no CPU/network throttling, a single run each in a reused local browser—not a production/Lighthouse audit, not cold-network performance, not p75 field data.

| Local observation | Desktop | Mobile |
|---|---:|---:|
|LCP (H1)|1256ms|1224ms|
|FCP|480ms|468ms|
|CLS raw entry|0.0041|0.0052|
|Tool rounded CLS score|0.00|0.01|
|INP|null / unavailable|null / unavailable|

Raw logs: `/tmp/opencode/acadira-lab-desktop.json`, `/tmp/opencode/acadira-lab-mobile.json`. An additional interaction probe still returned null INP (`acadira-lab-mobile-interaction.json`), so no INP result is claimed. Real field Core Web Vitals require deployment traffic.

## Design detector and documentation checks

One scoped static pass:

```sh
impeccable detect --json src/components/LandingPage.tsx src/components/LandingHeader.tsx src/components/Features.tsx src/components/WhyThisWorks.tsx src/components/About.tsx src/components/LandingThemes.tsx src/components/Footer.tsx src/styles/landing.css
```

**Exit2**; `/tmp/opencode/acadira-design-detector.json`.10 primary warnings:5 “overused-font” for the user-pinned Instrument Serif (brief takes precedence),5 “font outside DESIGN.md” because the detector only read frontmatter rather than the scoped prose. A scoped `typography.landingDisplay` frontmatter entry was subsequently added; the detector was deliberately not rerun, so no clean detector claim is made.74 advisories concern marketing/illustrative type sizes and radii outside the existing **workspace** ramp; these are documented in the landing extension, not changes to workspace geometry. There were no other detector categories. Pass these findings to independent review.

`python -m json.tool .impeccable/design.json`: **exit0**. All relative documentation links point to existing files. Parent owns final diff/full suite/TypeScript/build/PR checks; none were rerun here.

## Independent verdict and orchestrator final checks

The fresh independent finish reviewer returned **`disposition: ship`**, as reported by the orchestrator. All eight required captures were valid. Persistence, typography, material, ground, hero, identity, narrative and responsive composition matched the approved direction; clearly illustrative product proof was accepted as an appropriate adaptation. No material fixes were requested.

**Verdict scope:** read-only artifact review. The reviewer did not independently replay motion or interactions. Signed-in functionality, production behavior and field performance were outside that verdict; it is not whole-product approval or a WCAG certification.

The orchestrator then reported these settled final checks; the implementation writer did **not** rerun them:

| Exact command | Exit / result | Evidence |
|---|---|---|
|`npm test -- --run`|0;24 files,163 tests passed|`/tmp/opencode/acadira-landing-final-tests.log`|
|`npx tsc --noEmit`|0|`/tmp/opencode/acadira-landing-final-types.log`|
|`npm run build`|0|`/tmp/opencode/acadira-landing-final-build.log`|
|`git diff --check`|0; clean|Orchestrator-reported final diff check|

No runtime changes followed these checks. This final evidence round changed only this landing document; commit and PR remain owned by the orchestrator.

## Landing-wide painting follow-up — 2026-12-07

User request: “apply that landing page hero background to everywhere in the landing page and in the footer add this background image.”

**Completed portion:** the existing water-lily artwork continues behind the entire public landing, including the closing and current footer. A pointer-inert, absolutely positioned CSS layer repeats the existing responsive derivatives vertically at their natural aspect ratio, rather than stretching one painting over the full document. A veil softens each repeat boundary; 27% artwork opacity and the existing Day/Night hero-muted ink keep exposed copy readable. The method and theme-example sections no longer cover the painting with opaque section fills. Product previews, answers, sources and the sticky story board remain opaque.

The hero retains its responsive `<picture>`, crop, copy, fonts, actions, layout and entrance. Its lower edge now blends into the shared painting. No component markup, callback, anchor, accessibility semantics, scroll/reveal logic, shared theme token, dependency, auth or workspace file changed. There is no fixed background, parallax, new animation or new raster. Existing artwork rights/provenance remain unchanged.

**Blocked portion:** the separately attached footer image is a dithered alpine valley with flowers/river, pink-orange mountains at left, dark green hills at right and broad white sky (1456×816 in the supplied attachment). The orchestrator could not locate that exact file locally and is requesting its saved path. Footer markup and asset references remain unchanged: no missing URL, placeholder, generated replacement or other landscape was added. In particular, the different orange-field image `HYYyTKxbgAAl-ES.png` was not used. The footer-image request is **not complete**.

### Focused rendered evidence

Only the assigned landing checks were run; final full-suite, TypeScript, build, diff and PR work remain with the orchestrator.

| Command | Exit / result | Evidence |
|---|---|---|
| `npm test -- --run src/components/__tests__/LandingPage.test.tsx` | 0; 13/13 passed | `/tmp/opencode/acadira-background-landing-tests.log` |
| `python /tmp/opencode/acadira-background-verify.py` | 0; four viewport/theme combinations, 16 captures | `/tmp/opencode/acadira-background-browser.log` |
| `python /tmp/opencode/acadira-background-contrast.py` | 0; conservative exposed-body contrast bounds: Day 4.61:1, Night 6.45:1 | `/tmp/opencode/acadira-background-contrast.log` |
| `diff -u /tmp/opencode/acadira-background-baseline-geometry.log /tmp/opencode/acadira-background-after-geometry.log` | 0; identical desktop first-screen bounds | Named geometry logs |

The browser script calls the cached agent-browser CLI in isolated session `acadira-background-30fc62b5f3cb` against `http://127.0.0.1:3176`. It uses `set viewport 1440 900` / `set viewport 390 844`, the existing theme-toggle button, native `window.scrollTo`, font/image/animation waits and `screenshot <path>`. All 16 final captures were personally opened:

`/tmp/opencode/acadira-background-{light,dark}-{1440,390}-{top,features,story,footer}.png`

Observed: visible brushwork through the sampled lower sections in both themes, legible text/links, no clipped content or horizontal overflow, loaded hero/background images, and opaque reading panels. Native scroll still advances the sticky scene through stages 0→1→2 and reverses to 0; exactly one panel is opaque at each sampled stage. The board stays at y225 on desktop and y94 on mobile. Desktop heading y176, actions y469.0625 and preview y623.25 are unchanged. Contrast figures are conservative bounds for the newly exposed lower-page body color over any image pixel at 27% opacity, not a new hero measurement, logo audit or full-page WCAG claim.

The first browser assertion run exited 1 because the verification expected a single computed `background-repeat` value instead of one value per background layer; the corrected assertion passed without changing the UI. Original log: `/tmp/opencode/acadira-background-browser-initial-probe.log`.

Listeners were checked before starting the isolated preview; port3174 was not touched. Initial `npm run dev -- --host 127.0.0.1 --port 3176 --strictPort` was stopped by the tool's 120-second background timeout (exit143). Restarted successfully with `nohup npm run dev -- --host 127.0.0.1 --port 3176 --strictPort > /tmp/opencode/acadira-background-vite.log 2>&1 < /dev/null &` (launch exit0); this is the server used for final evidence. Existing stale browser-data and cached Chrome version warnings were observed, not repaired by adding/updating dependencies.

At the footer-asset pause, `agent-browser --session acadira-background-30fc62b5f3cb close` and `kill -TERM 720940 720953 720954` both exited0 after verifying those PIDs were this task's npm/sh/Vite3176 chain. Final listener check confirmed3176 closed;3174 was untouched. Cleanup evidence: `/tmp/opencode/acadira-background-cleanup.log`.

## Limits and handoff

The original implementation's independent **ship** verdict covers the earlier scope stated above, not an independent review of the background follow-up. The follow-up is frozen pending the exact footer asset and orchestrator review. No full-WCAG claim, real-device Safari/Firefox review, signed-in session, production performance, native browser200% zoom-control check or field CWV claim. Real source-reading functionality remains authenticated and unchanged. Opaque no-blur support/reduced-transparency/forced-color fallbacks are implemented in CSS; reduced-motion fallback was actually browser-tested in the original implementation, not rerun for this CSS-only follow-up.

Deliberate omissions: optional eyebrow, parallax, lower-section reveal loops, generated artwork, invented legal/contact pages, new runtime dependencies and unsupported product promises. The brief permits the optional art motion and eyebrow to be omitted.

## Premium material refinement — 2026-12-07

This supersedes earlier **landing material** descriptions only. The approved painting, logo, typography, copy, composition, reading panes, callbacks, anchors, disclosure and scroll/reveal behavior remain unchanged. No React, auth, startup, global-theme, dependency or asset file changed.

### Material contract

| Surface | Day / Night backing alpha | Supported optical treatment |
|---|---|---|
| Floating navigation | .56 / .62; scrolled .88 / .90 | 12px blur, restrained saturation, opposing inset edges, soft specular fill and a narrow masked reflection |
| Secondary action | .44 / .48 | Lighter 8px blur and lower elevation; same rim language |
| Preview outer frame | .56 / .62 | Translucent, **unfiltered** perimeter; reduced offset shadow |
| Preview chrome strip | Inherits the frame | 10px blur limited to the top strip; themed reflective edge; stronger existing landing-muted ink |
| Primary actions / reading panes | Opaque | Existing solid Glacier action and workspace surfaces |

The painting's softened color variations, opposing light/dark rims and directional highlights provide a refractive **impression**, not physically accurate refraction or displaced background pixels. No SVG filter, shader, canvas, pointer tracker, animation loop, parallax or glass package is used. Phone highlights use a shorter sweep; touch gets a static material rather than a sticky hover lift.

Fine-pointer hover and keyboard focus raise highlight opacity over180ms; backdrop filters do **not** animate. Existing1px CTA lift remains160ms, now limited to hover-capable fine pointers and suppressed for reduced motion. Focus retains its3px semantic-blue outline and4px offset. An opaque backing protects that outline where it meets artwork at a curved glass edge; an initial pixel probe found2.56:1 there without the backing.

Defaults are opaque. Only real backdrop support enables translucency; both standard and WebKit-prefixed filters are declared. The masked reflection defaults to absent and is enabled only with `mask-composite: exclude`, so a missing mask cannot become a full bright overlay. Reduced transparency, reduced motion and forced colors disable all three filtered surfaces and hide the specular overlays; forced colors retain a system-color boundary. Reading content never receives backdrop processing.

### Reproducible focused guard

With a fresh isolated browser already showing the configured landing:

```sh
AB=/home/ronak-anand/.npm/_npx/6de2aa2fded2970c/node_modules/@agent-browser/cli-linux-x64-gnu/bin/agent-browser
"$AB" --session acadira-glass-refine open http://127.0.0.1:3176
node docs/verify-landing-material.mjs "$AB" acadira-glass-refine
```

The guard checks actual computed styles in both themes, opaque primary/workspace surfaces, bounded filter regions, keyboard-visible secondary-action focus/highlight/backing, reduced motion, and no-mask/no-backdrop fallbacks. Fallback checks delete the real enhancement `@supports` rules through CSSOM, rather than merely turning off blur and leaving a transparent backing. Reload restores the original sheets. This guard targets Chromium; it is not a cross-engine test.

### Actual checks and evidence

All evidence below is local development evidence, not production/GPU/field performance or a full accessibility audit. Listeners3174/3176/3177/9222 were empty before the own preview launched:

```sh
nohup npm run dev -- --host 127.0.0.1 --port 3176 --strictPort > /tmp/opencode/acadira-glass-vite.log 2>&1 < /dev/null &
```

Launch exit0. Port3174 was never started, stopped or restarted by this task. Agent-browser uses isolated session `acadira-glass-refine`, no signed-in profile. Core instructions were loaded using the cached CLI's `AGENT_BROWSER_SKILLS_DIR`; the initial PATH/skill-directory lookup failures did not affect the app.

| Exact command | Exit / result | Log |
|---|---|---|
| `python /tmp/opencode/acadira-glass-baseline.py` | 0; pre-edit12 width/theme geometry samples | `/tmp/opencode/acadira-glass-baseline.log` |
| `node docs/verify-landing-material.mjs "$AB" acadira-glass-refine` before CSS changes | **1**, expected RED: reflective rim missing | `/tmp/opencode/acadira-glass-material-red.log` |
| Same guard, final CSS | **0**, both themes/support/focus/fallback checks pass | `/tmp/opencode/acadira-glass-material-green.log` |
| `npm test -- --run src/components/__tests__/LandingPage.test.tsx src/components/__tests__/LandingMotion.test.tsx` | **0**,13 +9 =22 tests passed | `/tmp/opencode/acadira-glass-focused-tests.log` |
| `/usr/bin/python3 /tmp/opencode/acadira-glass-final.py` | **0**,12 width/theme samples,18 top/scrolled captures and pixel-background samples | `/tmp/opencode/acadira-glass-browser-matrix.log` |
| `node /tmp/opencode/acadira-glass-states.mjs` | **0**, temporal/fallback states in both themes | `/tmp/opencode/acadira-glass-states.log` |
| `/usr/bin/python3 /tmp/opencode/acadira-glass-interactions.py` | **0**, hover/focus contrast plus real menu/anchor/auth-entry/resize checks | `/tmp/opencode/acadira-glass-interactions.log` |
| `/usr/bin/python3 /tmp/opencode/acadira-glass-sheets.py` | **0**, evidence contact sheets | Named sheets below |

The first matrix probes needed the system Python with preinstalled Pillow, hidden icon strokes and actual text rectangles rather than rounded-button corner pixels. The first reduced-motion guard expected literal0s, but shared CSS uses0.00001s; the guard now accepts≤1ms. No app changes were made for those instrumentation corrections. Existing stale browser-data and cached Chrome158 patch-version warnings were not repaired by updating dependencies.

**Responsive result:**320×844,390×844,768×1024,1000×900,1440×900 and1920×1080, both themes. No horizontal overflow or clipped controls. All four measured bounds match the pre-edit baseline exactly, not just between themes. At1440: nav y28/h62/w1160; H1 y176; actions y469.0625/h50; preview y623.25/w1120. Raw records: `/tmp/opencode/acadira-glass-{baseline,final}-geometry.json`.

**Personally inspected visual packet**, all under `/tmp/opencode/`:

- Full-size top and scrolled captures at390/768/1440, both themes: `acadira-glass-final-{light,dark}-{390,768,1440}-{top,scrolled}.png`.
- The other320/1000/1920 top captures were inspected in `acadira-glass-matrix-{light,dark}.png`, alongside the representative sizes.
- Matched normal/reduced hover/focus start/settled crops: `acadira-glass-temporal-{light,dark}-{header,secondary}.png`; individual crops use `acadira-glass-state-{light,dark}-{normal,motion}-{header,secondary}-{hover,focus}-{start,settled}.png`.
- Fallback sheets: `acadira-glass-fallback-{light,dark}.png`, with original1440 captures `acadira-glass-state-{light,dark}-{transparency,forced,no-backdrop,no-mask}-1440.png`; reduced-transparency phone captures `acadira-glass-state-{light,dark}-transparency-390.png` were also opened.
- Opaque disclosure: `acadira-glass-menu-dark-390.png`. Real Welcome back entry was checked without credentials and returned to landing; the settled screenshot is `acadira-glass-login-390.png`, command log `acadira-glass-entry-settled.log` (exit0, no page errors reported).

**Contrast:** text/icons were temporarily hidden without hiding their surface backgrounds, then restored. Standard sRGB relative luminance was compared against every pixel in the actual text/icon rectangle. Across the responsive top/scrolled material samples: minimum text/control/chrome5.58:1; supplied logo lettering4.22:1. Desktop hover/focus, top and scrolled: text5.58:1, logo4.56:1, focus perimeter against its backing4.32:1. Raw results: `acadira-glass-contrast.json` and `acadira-glass-interaction-contrast.json`. Logo measurements concern lettering only, not the deliberately pale decorative book artwork; they are not a logo WCAG certification. Hero artwork/type/copy are unchanged; this is not a new whole-page contrast audit.

**Temporal method and limits:** the headless browser initially reported no hover/fine pointer. It was closed and relaunched with `--args '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4'` for desktop interaction evidence. The state script uses that agent-browser-owned CDP connection for trusted pointer/Tab input, media preferences and deterministic transition sampling. Actual CSS transitions are paused at time0 for the start capture, then finished for the settled capture:180ms opacity only, plus the existing160ms secondary lift on hover. These are endpoint evidence, not a real-time frame-rate recording or a claim about interruption smoothness on physical hardware. Reduced-motion pairs have no transitions/lift and all8 start/settled image pairs are pixel-identical (`acadira-glass-reduced-pairs.log`, assert-based Pillow comparison, exit0). Reduced-transparency and forced-colors media queries were actually emulated with CDP and asserted true; no-mask/no-backdrop support rules were actually removed in the browser.

**Interaction result:** opening the real mobile menu focuses Product and locks scroll; Escape restores the menu control and scrolling. Product closes the menu and reaches its real anchor. The secondary anchor, primary action to real auth/return, and1000→1440 resize focus recovery pass. Existing focused tests additionally cover menu wrapping, callbacks, theme switching and unchanged scroll/reveal cleanup.

**Not rerun:** full frontend suite, TypeScript, production build and final diff checks are owned by the orchestrator. No signed-in workspace, real-device Safari/Firefox, native OS preference UI, full screen-reader/WCAG audit, low-end GPU profiling, production startup or field CWV check. The earlier footer-image request remains outside this pass. No commit/push/PR is performed by this implementation writer.

**Cleanup and freeze:** own browser closed; verified own npm/sh/Vite PIDs788035/788047/788048 then sent TERM. Final listener check shows3174/3176/3177/9222 closed; cleanup exit0, `/tmp/opencode/acadira-glass-cleanup.log`. Frozen writer scope: `src/styles/landing.css`, `docs/verify-landing-material.mjs`, this document and the two narrow public-landing material bullets in `DESIGN.md`.
