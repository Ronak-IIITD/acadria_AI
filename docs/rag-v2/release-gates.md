# RAG v2 release gates

The V2 code in this branch is **default off**. Implementing it does not certify
production readiness. Each gate below must be evidenced before enabling V2 for
users; skipped or mocked checks are not passes.

## 1. Migration and rollback

- [ ] Apply `backend/migrations/001_rag_v2.sql` to a disposable production-like
      PostgreSQL with pgvector and verify the checksum ledger.
- [ ] Rehearse rollback on an empty V2 schema and confirm legacy tables/data are
      untouched.
- [ ] Demonstrate old-document reindex from original files; never derive page
      numbers from old chunk indices.
- [ ] Confirm the legacy path still serves when `RAG_V2_DATABASE_URL` is absent
      and fails closed when `RAG_V2_ENABLED=true` without a DSN.

## 2. Retrieval and evidence quality

- [ ] Freeze source-disjoint held-out academic cases with human-checked spans,
      expected claims and answerability labels.
- [ ] Measure Recall@20, nDCG@10, citation precision/completeness, anchor
      accuracy, unanswerable recall and answerable coverage.
- [ ] Run controlled ablations: legacy, page-aware chunks, dense, lexical,
      fused RRF, parent expansion, reranker and planning/verification.
- [ ] Before enabling `RAG_V2_COMPARISON_ENABLED`, measure two-sided evidence
      coverage and decomposition quality on held-out comparison questions, and
      confirm flag-off requests make exactly one retrieval pass.
- [ ] Record dense/lexical/fusion latency p50/p95/p99 under stated hardware and
      load; do not present local component timing as production p95.
- [ ] Decide HNSW/BM25 adoption from measured filtered recall/latency, not
      assumption.

## 3. Generation and citation correctness

- [ ] Run the grounded protocol against each supported live provider with
      timeouts and fallbacks; record failures and cost/token usage.
- [ ] Complete human-calibrated semantic-support review; structural IDs and
      exact quotes are already enforced but are not entailment.
- [ ] Verify citation click-through in a real browser for PDF page, label and
      bbox region, including rotated/multi-column pages.
- [ ] Run prompt-injection cases where malicious source text attempts to escape
      the untrusted-data block; record actual model behavior.
- [ ] Confirm abstention and partial-answer behavior on missing/contradictory
      evidence without fabricated claims.

## 4. Ingestion and privacy

- [ ] Validate two-user isolation, notebook membership, stale/deleted sources,
      cross-notebook history and concurrent ingestion on the deployed schema.
- [ ] Before enabling `RAG_V2_PLANNING_ENABLED`, evaluate follow-up rewrite
      quality, latency and provider cancellation with live providers. Confirm
      source/user changes and sign-out discard in-memory question hints; never
      treat client-provided `recent_questions` as authenticated history or evidence.
- [ ] Verify originals are private, immutable and deleted only after a durable
      deletion intent; audit no raw source text in logs/traces.
- [ ] Exercise scanned pages, equations, tables, DOCX/PPTX anchors and mixed
      extraction coverage; document unsupported visuals. Local synthetic
      scanned-page/image checks exist in
      [OCR parser tests](../../backend/tests/rag/test_ocr_ingestion.py);
      deployed verification, equations and handwriting remain open.
- [ ] Confirm upload limits, provider batch/timeout bounds and retry caps under
      real quotas.

## 5. Study artifacts

- [ ] Human-review generated flashcards/quizzes/takeaways for correctness,
      answerability and coverage; evidence IDs alone do not prove a good item.
- [ ] Validate study coverage quotas, difficulty distribution, duplicate policy
      and zero-item behavior with live providers.
- [ ] Verify the UI renders or intentionally hides evidence IDs and coverage
      ledger without breaking legacy study-tool consumers.

## 6. Observability and operations

- [ ] Add and verify request IDs, stage spans, degraded reasons and cost/token
      accounting without raw query/document logging.
- [ ] Test worker lease expiry, crash recovery, retry caps, cancellation and
      graceful shutdown with the production process model.
- [ ] Publish rollback and incident runbooks for index/publish conflicts and
      provider outages.

## 7. Honest benchmark report

- [ ] Publish exact commands, corpus hashes, model/settings, sample counts,
      confidence intervals and all failures.
- [ ] Compare competitors only with identical licensed sources, same questions
      and blind human scoring; do not infer internals or claim superiority from
      a small sample.
- [ ] Keep thresholds fixed before inspecting held-out results; disclose any
      later change and why.

Until these gates pass, keep every V2 flag false and describe the system as an
implemented, locally verified, default-off slice — not a production-certified
replacement.
