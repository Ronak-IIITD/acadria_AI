# Observable architecture

[REA records](REA-INVESTIGATION.md) establish capture scope. The [workflow inventory](COMPETITOR-FEATURE-INVENTORY.md) records separate Playwright interactions.

| Product | Direct evidence | Plausible interpretation | Unknown |
|---|---|---|---|
| YouLearn | Y0 included 71 script transactions, five stylesheets, a manifest and requests to tag and analytics asset origins. In the authenticated DOM, script URLs matched `/_next/`. The early Explore shell changed into a composer. | Next.js delivery is likely. Hydration or deferred data can explain the change. | Version, rendering mode, analytics payload, service boundaries and identity provider implementation. |
| Gemini Notebook | N0 included two document requests, four scripts, three images and a manifest. The authenticated DOM had an `ng-version` attribute. Quiz was presented in an embedded frame. | Angular UI is likely. The quiz can present independent interaction state. | Frame security guarantees, storage engine, job transport, worker implementation and model selection. |
| Both | Source/answer references survived navigation; the tested items in Y8 and N7 survived reload. Asynchronous states appeared during upload or generation. | Stable IDs and explicit processing states would serve Acadira well. | Cross-device persistence, cache invalidation, queue guarantees, push versus polling, OCR, indexing, ranking, context windows and actual inference costs. |

The observations do not demonstrate server-side isolation. In particular, Gemini's original overview and active chat scope differed. Preserve the identity and revision of the sources used for each answer, note and artifact, and surface scope changes before submission. Keep a derived note distinct from its underlying evidence to avoid treating it as independent confirmation.
