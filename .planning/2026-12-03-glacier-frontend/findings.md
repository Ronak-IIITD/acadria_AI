# Findings & Decisions

## Requirements
-

## Research Findings
-

## Technical Decisions
| Decision | Rationale |
|----------|-----------|

## Issues Encountered
| Issue | Resolution |
|-------|------------|

## Resources
-
# Discovery

- User chose all learners and direct implementation. Preserve features, links, handlers and actual providers; keep React.
- `src/main.tsx` and `AuthGate.tsx` force light outside the workspace while `ThemeContext.tsx` also owns the root class.
- `src/styles/global.css` has incumbent semantic tokens, many transparent surfaces, and Inter only on body. A semantic source replacement should be integrated before final review.
- Landing hero/nav use inline teal gradient; the existing Watch Demo button has no handler. Target an existing how-it-works section instead of inventing a video.
- Existing marketing metrics/testimonials are not substantiated in README; do not add claims or alter factual reviews/links without user approval.
- CSS palettes: #F7FBFF ice, #D9E1FB pale periwinkle, #A6DBFF sky, #3856B6 focus, #2A3A76 indigo, #151E37 midnight (derived). Dark-mode roles derive from the same blues, with readable text and opaque panels.
- Base is `origin/main` with CI from #5. Local RAG storage and `.planning` are unrelated; do not commit or expose them.
