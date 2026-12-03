# Task Plan: OpenUI answer formatting

## Goal
Render Acadria's existing AI answer blocks with OpenUI without changing inference, RAG, or answer storage.

## Next Step
Refresh the existing frontend to see OpenUI formatting on saved and new replies.

## Current Phase
Complete

## Phases

### Phase 1: Requirements & Discovery
- [x] Understand user intent
- [x] Identify constraints
- [x] Document in findings.md
- **Status:** complete

### Phase 2: Planning & Structure
- [x] Define approach
- [x] Preserve the existing answer contract and rendering surface
- **Status:** complete

### Phase 3: Implementation
- [x] Execute the plan
- [x] Add focused renderer tests
- **Status:** complete

### Phase 4: Testing & Verification
- [x] Verify requirements met
- [x] Document test results
- **Status:** complete

### Phase 5: Delivery
- [x] Review outputs
- [x] Remove the temporary browser fixture
- **Status:** complete

## Decisions Made
| Decision | Rationale |
|----------|-----------|
| Compile existing text, math, and code blocks into a fixed OpenUI library | Format new and cached replies without a second model call, format drift, or source changes |
| Install only the local renderer and its schema peer | No Gateway, network actions, new API keys, or submission of answer content to a new provider |

## Errors Encountered
| Error | Resolution |
|-------|------------|
| Browser check included CodeCanvas language menu items in a prose-list count | Scope the selector to visible answer prose |
| The SDK auto-mounts a CDN-backed debug widget in development | Prevent its bootstrap before loading the renderer; no CSP change |
