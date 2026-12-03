# Findings & Decisions

## Requirements
- Use REA on both public competitor surfaces and produce an Acadria-specific revised roadmap.

## Research Findings
- Gemini Notebook public shell is sign-in gated: eight scripts analyzed, no core workflow exposed. Google help documents source scoping, clickable citations, and Studio outputs.
- YouLearn public chunk was parsed, with partial graph coverage; adaptive review is a vendor claim rather than an independently observed server implementation.
- Existing roadmap is a feature inventory with stale authentication details. Current workflow already ships most initial study tools; citations and learning continuity are the gaps.

## Technical Decisions
| Decision | Rationale |
|----------|-----------|
| Put the revised plan in `docs/STUDY_LOOP_ROADMAP.md` | Keep the existing roadmap and working product code intact |

## Issues Encountered
| Issue | Resolution |
|-------|------------|
| No connected REA MCP | Ran pinned CLI outside project and retained Evidence under `/tmp/opencode` |

## Resources
- Published roadmap: `docs/STUDY_LOOP_ROADMAP.md`.
- Local REA evidence: `/tmp/opencode/rea-notebooklm.Mtdblk/bundle.json`, `/tmp/opencode/youlearn-rea/evidence.json`.

## Follow-up: selected lecture summary
- Screenshot: one PPTX selected; chat rejects “please summarize the lecture” as irrelevant. The response is emitted in the backend before generation if hybrid retrieval has no sufficiently similar content.
- A document-wide request needs coverage of selected source content rather than retrieval of chunks that mention the words in the command. Preserve topical and highlight retrieval for narrower requests.
- Source badges currently repeat the same filename for multiple chunks. Group them for display without losing the original chunk references; page-level citations are separate work.
- The prior review's two `/tmp/opencode` REA bundles are no longer on disk; the roadmap now reports the fresh, independently verified artifacts.
- Fresh public structural analysis: Google `ev_3e2c2cc90391013438900a88f2a1d760cd9c1d333f912ade081ebc651532d828` (`/tmp/opencode/acadria-rea-notebook.aD0Jrb/notebook-evidence.json`) and YouLearn `ev_c8eb228305924fdd11d0d6adea7f5cd3b964af5e64dbb0860c7c1b579fd5b5ba` (`/tmp/opencode/rea-public-check/youlearn-evidence.json`). Both partial; use documented product behavior, not inferred server internals.
