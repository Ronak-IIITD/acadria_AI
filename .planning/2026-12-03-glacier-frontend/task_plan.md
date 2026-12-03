# Task Plan: Glacier Sky frontend redesign

## Goal
Make the existing React site consistent end to end in both themes, with Glacier Glass confined to the public landing page and all product capabilities preserved.

## Next Step
Implement the shared foundation and independently scoped landing, entry, and study workspace surfaces.

## Current Phase
Phase 3

## Phases

### Phase 1: Requirements & Discovery
- [x] Confirm audience (all learners) and direct implementation with the user
- [x] Identify existing web surfaces, conflicting theme owners, and fixed visual constraints
- [x] Document in findings.md
- **Status:** complete

### Phase 2: Planning & Structure
- [x] Plan shared typesetting, semantic theme, landing materials, and matte controls
- [x] Create task branch and define disjoint writer scopes
- **Status:** complete

### Phase 3: Implementation
- [ ] Implement landing, auth, study workspace, and foundation in separate scopes
- [ ] Reconcile all writers and record finished design tokens
- **Status:** in_progress

### Phase 4: Testing & Verification
- [ ] Verify landing and signed-in states at desktop/mobile and in both themes
- [ ] Run settled-state checks and record evidence
- **Status:** pending

### Phase 5: Delivery
- [ ] Review exact diff, commit only task files, and open a PR
- [ ] Verify hosted CI and disclose unverified live integrations
- **Status:** pending

## Decisions Made
| Decision | Rationale |
|----------|-----------|
| Keep React, Vite, and existing providers. | Theme ownership and style inconsistency are issues in the application, not reasons for framework migration. |
| Keep functional geometry: sources, reading/chat, then practice tools. | Learners need to keep context while moving between real tasks, not learn a reimagined navigation system. |
| Keep background treatment visually strongest on landing. | The brief pins localized Glacier Glass and matte learning surfaces; no decorative glass on auth or workspace. |
| Pass scoped designer work into one settled validation run. | UI changes must not regress sign-in or document/provenance behavior. |

## Errors Encountered
| Error | Resolution |
|-------|------------|
| `agent-browser` executable is absent. | Check installed browsers and use an approved temporary CLI install or the Impeccable capture tool. |
