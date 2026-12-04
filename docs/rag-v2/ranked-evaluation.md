# Stage A continuation: conventional ranking measurements

The initial slice was merged as [PR #9](https://github.com/Ronak-IIITD/acadria_AI/pull/9).
Continuation starts from main commit
`b75df00baee75a39f9fa9bee64fb1a7bfca46f78` on
`feat/rag-stage-a-ranked-baseline`.

This slice adds **measurement, not a retrieval improvement**. It does not
advance Stage B or enable a V2 serving path. Human-grounded course cases,
approved live-provider measurements and the other Stage A gates remain open.

## Decision and scoring contract

The first report deliberately left conventional nDCG null rather than calling
its custom span discounted gain nDCG. This continuation measures conventional
graded **candidate** nDCG@10 from the same raw-span judgments.

1. Labels remain original source character spans and relevance grades 1–3.
   No gold chunk IDs are introduced.
2. Each candidate receives the **maximum** grade of any gold span from the
   same source fully contained within that **single** candidate. A gold span
   pieced together across several candidates does not grade each piece as
   fully relevant.
3. The judgment universe includes **all actual aligned chunks** belonging to
   the case's user and authorized source set, intersected with explicit
   `document_ids` when supplied. Omitted selection and `[]` remain distinct.
   It includes document/highlight chunks inside that selection; gold labels
   supply the intended question/color relevance. It is not limited by query
   terms, threshold, top-20 results or a new production search implementation.
4. For 1-based ranks:

   ```text
   gain(r) = 2^relevance(r) - 1
   DCG@10  = sum(gain(r) / log2(r + 1)), r = 1..10
   IDCG@10 = DCG of the ten highest grades across the COMPLETE judgment universe
   nDCG@10 = DCG@10 / IDCG@10
   ```

   A relevant candidate missed by retrieval still contributes to IDCG.
   Otherwise a one-result incomplete ranking could incorrectly score 1.
5. No-gold/unanswerable cases have null nDCG, not perfect scores. Whole-source
   synthesis remains excluded from ranking metrics. If gold exists but IDCG
   is zero, the score is zero by explicit convention; the relevant-candidate
   count exposes the unprojectable-label/chunking limitation.
6. Distinct overlapping chunks are distinct candidates for conventional nDCG.
   This differs intentionally from overlap-union source-span recall and raw
   coverage. Duplicate candidate identities or ranked candidates absent from
   the universe invalidate the run rather than inflate the score.

**Limitation:** candidate projection and its ideal depend on segmentation.
An nDCG change after rechunking is not, by itself, proof of better retrieval.
Keep raw-span recall/coverage primary for chunking comparisons. The seed is
small, synthetic and agent-reviewed, not human-confirmed or held out.

## Compatibility and provenance

- Serving routes, parsers, ranking, storage, providers, frontend and contracts
  are unchanged.
- The fixture and the original
  [report](../../evals/reports/stage-a-keyword-baseline.json) remain byte-for-byte
  unchanged. The original report is not backfilled with new scores.
- Input fixture schema stays version 1. New output schema is version 2:
  conventional nDCG, per-case ranked/ideal grades and universe counts,
  aggregate metric sample counts, metric definitions and an evaluator-source
  fingerprint supplement the existing pipeline/settings and source hashes.
- A failed case still invalidates aggregate quality; counts do not turn an
  incomplete run into a successful benchmark.
- Existing custom span discounted gain remains separately named. Its value
  must never be compared with nDCG as an “uplift.”

## Verification path

The evaluator writer owns focused test-first checks; the orchestrator owns
artifact review, the actual new report, full backend regression and publication.

Evidence must cover hand-calculated perfect/reversed/missed-candidate rankings,
cutoff at rank 10, no-gold/zero-IDCG behavior, source identity, duplicate/
unknown candidates, overlap versus single-candidate containment, whole-source
exclusion, denominators and failure invalidation. Parent review will
independently recompute the saved judgments and compare unchanged fields with
the frozen first report.

### Actual results and checks

All writers were reconciled before the final checks. The original fixture,
old report and every serving/frontend/dependency file remain unchanged.
Only the evaluator, its tests, this documentation and a **new** report changed.

New capture:
[stage-a-ranked-keyword-baseline.json](../../evals/reports/stage-a-ranked-keyword-baseline.json).

| Measurement | Actual result |
| --- | --- |
| Conventional candidate nDCG@10 | **0.870443470266461**, macro mean over **9** targeted answerable cases |
| Comparison case | Actual grades `[2, 3]`, ideal `[3, 2]`; **0.8339912323981488** |
| Follow-up case | Empty actual ranking versus ideal `[3]`; **0** |
| Other seven targeted answerable cases | **1** each |
| Existing Recall@20 / packed raw-span coverage@3 | **0.8888888888888888 / 0.8888888888888888**, unchanged |
| Existing whole-source gold-label coverage | **2/3**, unchanged; excluded from nDCG |
| Cases / errors / provider calls | **16 / 0 / 0** |
| Local retrieval p50 / p95 / p99 | **0.036324 / 1.256664 / 1.581345 ms**, 32 sequential attempts; diagnostic, not an SLA |
| Generation, dense, citation/anchor, SQL and competitor metrics | Still **null**, sample counts **0**, explicit reasons |

The new nDCG number is not an improvement over the old custom metric: the
metrics have different normalizations. The ranking, contexts, original source
hashes and all pre-existing metric values are identical to the first capture.
Timing differences are not a controlled performance comparison.

| Executed command/check | Exit status and evidence |
| --- | --- |
| `.venv/bin/python -m pytest backend/tests/rag/test_evaluation.py -q`, before new implementation | **1**: 13 failed, 22 passed; `/tmp/opencode/stage-a-ranked-red.log` |
| Same focused command, after implementation | **0**: 35 passed; `/tmp/opencode/stage-a-ranked-green.log` |
| Same pytest file with `-k candidate_ndcg_perfect_reversed_and_complete_universe`, deliberately normalizing IDCG from retrieved candidates only | **1**: 1 failed, 34 deselected; `/tmp/opencode/stage-a-ranked-mutation.log`. Mutation restored before final capture/checks. |
| `PYTHONPATH=backend .venv/bin/python -m evals.run_baseline --output evals/reports/stage-a-ranked-keyword-baseline.json` | **0**: 16 cases, no errors/provider calls; `/tmp/opencode/stage-a-ranked-official.log` |
| Independent standard-library score/trace/hash inspection | **0**: recomputed all 9 scores from source text, reconstructed the complete judgment universes, checked actual/ideal grade lists and macro mean; `/tmp/opencode/stage-a-ranked-independent-inspection.log` |
| Full backend suite, isolated before collection | **0**: **289 passed in 6.28s**, no skipped tests; `/tmp/opencode/stage-a-ranked-backend-final.log` |

The final backend invocation used the inline wrapper documented in
[progress.md](progress.md#reproduce-safely), with temporary directory prefix
`rag-stage-a-ranked-tests-` and the same arguments
`pytest.main(['backend/tests', '-q', '--basetemp', ...])`. Dotenv loading,
external socket connections and default runtime storage were disabled/
redirected before collection. This proves regression behavior with mocked
providers/auth, not live service availability.

The independent inspection also verified every saved question, gold claim,
scope, normal/top-20 context, candidate/span list and old metric against the
frozen report, rather than merely trusting a successful CLI exit.

```text
fixture SHA256 (unchanged):
80fb326dcaf5e564740ecf73dc7ef5459ad0a08679d4eee0f31a653474831577
original report SHA256 (unchanged):
1df80e1fce1fd53921957c0df56dfb058e9bd21e688007705bb07a132832b30d
retrieval/settings fingerprint (unchanged):
bd562532e991fd3dcb4e96a527b5e40dffbda6fb7090879dde7d5d19291fe25e
new evaluator SHA256:
d2e461d04d73d7197f168ae74322c135319bdb4fffb7607d4f5d50f327f20012
```

Frontend tests/typecheck/build were not rerun for this evaluator-only change.
No frontend, application, dependency or CI files changed; the first slice's
local frontend evidence and PR #9's successful Frontend/Backend CI are retained
as historical evidence, not new executions.

To reproduce the new capture without overwriting frozen reports:

```sh
PYTHONPATH=backend .venv/bin/python -m evals.run_baseline \
  --output /tmp/opencode/acadira-ranked-rerun.json
.venv/bin/python -m pytest backend/tests/rag/test_evaluation.py -q
```

The offline process-global isolation and synthetic-data limits documented for
the first report still apply. No model outputs, human-confirmed scores or
production readiness are asserted.

## Remaining gate

This closes only the conventional ranking-measurement gap. A realistic
university baseline still requires licensed/owned course sources, manually
verified atomic claims and source evidence, annotation rubrics, document-level
development/held-out separation and explicitly approved live runs. The
16-case diagnostic cannot establish launch targets, citation faithfulness,
mathematical comprehension or competitor parity.

### Real-source candidates researched, not adopted

Official license statements were checked during this continuation. No source
PDFs/corpora were ingested or added to the repository and no new gold questions
or human-review claims were created.

| Candidate | Official evidence / usable scope | Important boundary |
| --- | --- | --- |
| Jeff Erickson, *Algorithms*, first edition June 2019 | [Author's page](https://jeffe.cs.illinois.edu/teaching/algorithms/) explicitly licenses the **textbook** CC BY 4.0 and supplies chapter PDFs retaining printed page numbers; dynamic programming and graph/shortest-path chapters are suitable starting material. | Other lecture notes on the same site are **CC BY-NC-SA**, not the textbook's license. Do not include those under a blanket permission. Exercises exist; no official solutions/evidence-label set was verified. |
| *Dive into Deep Learning*, pinned English source | [Official README at `23d7a5aecceee57d1292c56e90cce307f183bb0a`](https://github.com/d2l-ai/d2l-en/blob/23d7a5aecceee57d1292c56e90cce307f183bb0a/README.md) licenses book text CC BY-SA 4.0, with sample/reference code separately under modified MIT. Machine-readable optimization/SGD chapters and exercises are available. | Review share-alike obligations before distributing adapted source/annotation material. Keep notices and code/text license scopes separate; linked external datasets are not automatically covered. No official span-relevance labels or complete solution set was verified. |
| Peter Selinger et al., *Matrix Theory and Linear Algebra* | [University author page](https://mathstat.dal.ca/~selinger/linear-algebra/) confirms CC BY 4.0 and links PDF/LaTeX sources and contributor history. Eigenvalues, inner products, quadratic forms and PCA support academic math cases. | Preserve contributors' and upstream notices. Pin the source revision/PDF hash before adoption; a mutable download URL is not a frozen version. Selected solutions are reported in the book, not a complete retrieval benchmark. Instructor-only resources are not included. |

CC BY/CC BY-SA allow commercial use subject to their conditions; this is a
source-license inventory, not legal approval of a particular released dataset.
Check each selected asset/notice and retain attribution, license links and
change indicators. Do not assume unrelated instructor resources or software
share the book license.

Smallest next corpus step: select short **development-only** textbook sections,
pin/hash the exact source artifacts, retain their license notices, and author
case rubrics with atomic claims and original evidence spans. Record annotation
provenance accurately; human approval must come from an actual reviewer, not
an agent changing a status field. The current synthetic-only input schema will
need an explicit licensed-source/provenance extension before these materials
can enter this harness. Reserve separate source documents for a future held-out
set before tuning. Expand toward 120 only after source/annotation review, not
by multiplying easy synthetic questions.
