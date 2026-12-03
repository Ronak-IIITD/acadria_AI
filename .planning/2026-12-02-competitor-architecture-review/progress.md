# Progress Log

## Session: 2026-12-02

### Current Status
- **Phase:** 5 - Delivery
- **Started:** 2026-12-02

### Actions Taken
- Bounded Notebook REA CLI capture and read-only YouLearn and Acadria lanes reconciled against artifacts and source.
- Wrote `docs/STUDY_LOOP_ROADMAP.md`; no application code changed.
- Checked all local roadmap links, line anchors and both Evidence IDs against retained records.

### Test Results
| Test | Expected | Actual | Status |
|------|----------|--------|--------|
| `.venv/bin/python -m pytest backend/tests/test_core_workflow.py -q` | Exit 0 | 14 passed; `/tmp/opencode/rea-notebooklm.Mtdblk/acadria-backend-test.log` | Passed |
| `npm test -- --run src/components/__tests__/Dashboard.test.tsx` | Exit 0 | 3 passed; `/tmp/opencode/rea-notebooklm.Mtdblk/acadria-dashboard-test.log` | Passed |

### Errors
| Error | Resolution |
|-------|------------|
| REA summary parsing expected incorrect JSON wrapper | Read exported records and corrected `.summary` projection; producer exit 0 |

## Session: 2026-12-03

- Reproduced through the production ASGI app, using a locally signed Clerk-style session and isolated storage: synthetic PPTX upload indexed three chunks, but “please summarize the lecture” returned HTTP 200 with zero sources. No provider call was necessary to reproduce.
- Red smoke log: `/tmp/opencode/acadria-pptx-baseline.XMeSav/smoke.log` (exit 1 at selected-source assertion).
- Separate lanes: public REA evidence and official product docs; backend summary routing and focused regression tests. Neither lane changes running development services.
- Backend now chooses source coverage for explicit overview requests and existing hybrid search for focused questions. UI groups source badges but preserves the returned chunk references.
- Final `.venv/bin/python -m pytest backend/tests -q`: 224 passed, exit 0 (`/tmp/opencode/acadria-rag-backend.LEHDIp/pytest.log`). `npx --no-install vitest run`: 69 passed, exit 0 (`/tmp/opencode/acadria-rag-frontend.7TCoCP/vitest.log`); TypeScript and production build passed.
- Synthetic PPTX through the real ASGI app: Gemma reached the provider (`429`, smoke exit 2); Nemotron produced a summary of both ends of the deck (exit 0). Both paths kept unrelated and cross-account requests ungrounded. Logs: `/tmp/opencode/acadria-pptx-live.6d0Cep/`.
- No user files or credentials used. Existing development processes were not restarted.
