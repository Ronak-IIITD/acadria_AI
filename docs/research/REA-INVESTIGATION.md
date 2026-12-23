# Student investigation • 20 December 2026

Scope: user-authorized browser interactions on YouLearn and NotebookLM (the latter redirected to Gemini Notebook). The test corpus contains only synthetic data. Session ownership, plan and rollout can change outcomes. A displayed control is evidence of discoverability only.

## Procedure and evidence ledger

Read the installed `reverse-engineer-anything/SKILL.md`, `references/runtime-observation.md` and `references/evidence-workflows.md`. Cross-checked the [browser scenario contract](https://github.com/morluto/rea/blob/main/docs/guides/web/browser-scenario-contract.md). Cached `rea-agents` 7.0.0 CLI help includes `validate-browser-scenario`, `capture-browser-scenario`, `list-browser-targets`, `inspect-web-page`, `observe-web-session` and `inspect-evidence-bundle`. MCP advertised 274 tools; `binary_session` showed no open binary and no retained evidence initially.

REA launched temporary Chromium profiles at 1280×720 with a visible-control wait, final accessibility/URL and public network metadata. Request bodies, response bodies and header values were off. Owned processes terminated. The first visible control can precede hydration. A later wait on a Paste selector timed out; the requested click did not execute in that run.

| Key | REA record | Direct observation |
|---|---|---|
| Y0 | `ev_46931873005547319e86967f18d3d084575f127985c1f674bb88651622ad3bb6` | `app.youlearn.ai` showed language and sign-in, Explore shell. 86 transactions, 3 unfinished. |
| Y1 | `ev_e6e8b9c3da2bfadc643c94c5320789a84fab8f5edbd2fc12c3b7c368288fd8cc` | `/signin` exposed Google, Apple, email, password visibility, reset and signup. Disabled states sampled during load. |
| Y2 | `ev_9b14e466d3de1d5b3ff088a29b53c41912540da5dcaf979341a3b35da0dca335` | Incomplete readiness wait. No inference about feature absence. |
| N0 | `ev_f598a6cb059fe6483b17236175ff19c37fa4ad5cb9b6554d2b9a8c1fad6371c3` | `notebooklm.google.com` to `notebook.google.com`; 17 transactions, one redirect and two unfinished. |
| A0 | `ev_4af91157ccf081fc5093f1cb17d96c07b437f427638e220c10e375b39c3b46d2` | Origin-filtered discovery found both requested app targets. |
| YA | `ev_b76eb06c7c76429b932b1b03a4f4ef5cbecde48a761e89e21b1b48e2ef11b5ab` | Authenticated YouLearn entry, 450 ms passive observation. |
| NA | `ev_ae15a8ff22a664702ddc21f8c866d2959a9087c1562136a25bac82ed4909d45d` | Authenticated Google entry, 450 ms passive observation. |
| YB | `ev_9cef317e4ab70693d9e67d608495c7eeb0593975cc2a60c1c7440af5e1529f99` | Study session, 750 ms: 1,399 DOM nodes, 390 accessibility nodes. |
| NB | `ev_5caa1f116ae7b9b5df41eda31e3398c864bfd37a90b189974a78349a48a8815f` | Notebook session, 750 ms: 1,964 DOM nodes, 322 accessibility nodes. |

Google rejected sign-in in the automated browser. The user signed in manually in a dedicated Chrome profile. With permission, that profile was reopened with loopback debugging. REA `list_browser_targets` preceded passive `inspect_web_page` calls, limited to the two study origins. Accessibility text, scripts, console text and storage keys were excluded. All four passive observations were policy-filtered and attach-limited. Both 750 ms samples saw zero new in-scope requests. They say nothing about prior traffic. The counts are page snapshots, not performance scores.

Agent-browser supplied public interactive snapshots. Playwright drove the authorized authenticated journeys separately, using rendered controls and the accessibility tree. The [workflow observations](COMPETITOR-FEATURE-INVENTORY.md) are manual test records, not replay transcripts from REA. Keep raw browser data, account identifiers, notebook URLs, debugging endpoints and REA bundles out of Git. Evidence IDs identify this investigation's records; the repository retains sanitized findings only.
