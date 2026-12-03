# Task Plan: Competitor architecture review

## Goal
Use REA and public sources to map NotebookLM and YouLearn, then prioritize improvements against Acadria's working tree.

## Next Step
Have the user restart the existing backend and retry the indexed presentation in chat.

## Current Phase
Complete

## Phases

### Phase 1: Requirements & Discovery
- [x] Resolve NotebookLM and YouLearn as the targets
- [x] Limit competitor analysis to public or ordinary authorized observations
- **Status:** complete

### Phase 2: Planning & Structure
- [x] Separate competitor evidence, current code, and proposed changes
- [x] Dispatch two read-only lanes
- **Status:** complete

### Phase 3: Implementation
- [x] Capture and summarize competitor and Acadria evidence
- [x] Draft the revised roadmap from the strongest evidence
- **Status:** complete

### Phase 4: Testing & Verification
- [x] Verify the current local core workflow
- [x] Document test results
- **Status:** complete

### Phase 5: Delivery
- [x] Review evidence and produce `docs/STUDY_LOOP_ROADMAP.md`
- [x] Verify roadmap links and report the first ticket
- **Status:** complete

### Phase 6: Source-grounded chat summaries
- [x] Reproduce the selected lecture overview failure with synthetic material
- [x] Separate source-wide synthesis from specific-question retrieval
- [x] Keep source selection, citations, model choice, and data isolation intact
- **Status:** complete

### Phase 7: Verification and delivery
- [x] Verify a synthetic presentation upload and chat overview through the backend
- [x] Record the verified competitor behavior and unexplored internals
- **Status:** complete

## Decisions Made
| Decision | Rationale |
|----------|-----------|
| Preserve unrelated changes in the dirty worktree | The first pass was read-only; the follow-up is scoped to summary routing and source badges |
| Start with a grounded PDF-to-practice loop | Chat, quizzes and SM-2 already exist; provenance and continuity are the gaps |
| Keep source-wide synthesis separate from focused retrieval | Coverage is not query relevance; arbitrary context padding still harms focused answers |

## Errors Encountered
| Error | Resolution |
|-------|------------|
| No REA MCP or global CLI | Try the pinned CLI outside the project without modifying MCP configuration |
| Public NotebookLM host changed | Followed the official redirect to the current Gemini Notebook host |
| Notebook REA summary wrapper was not at top level | REA itself exited 0; inspected `.summary` and the complete `.records` directly |
| Historical REA bundles had expired; not all current Google scripts fit the capture limit | Reproduced structure-only analysis on bounded public artifacts and documented partial coverage |
| Badge test seeds were not read by the global storage mock | Seeded the mock explicitly and verified visible badges and preserved history |
| Live free Gemma returned 429 | Same synthetic signed workflow passed with Nemotron; no provider was switched automatically |
