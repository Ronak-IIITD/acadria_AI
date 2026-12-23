# Deploy Acadira AI

Start with a staging project and synthetic records. Use separate production and staging credentials, databases, domains, volumes and Convex deployments. Never copy a development index into the release image.

## Backend

Include `ACADIRA_DATA_DIR/library` in private backups even when PostgreSQL handles retrieval. Keep the snapshot and grant references together. Restoring old backups may reactivate revoked shares or restore deleted records. Reconcile revocations and deletions before reopening access. Before rollback, stop writes and preserve the entire directory. Older builds cannot manage Studio grants. Test the [two-account acceptance steps](implementation/PROGRESS.md) in staging.

Keep Studio on one worker and one replica. Drain running generations before maintenance. After an interruption, reopen Library and allow 150 seconds for abandoned attempts to become retryable. Retrying can repeat provider processing. Older library readers reject snapshots containing job or submission fields; test rollback against a separate backup and retain the newer volume intact.

1. Use Python 3.12 on Linux. Install `python -m pip install -r backend/requirements.txt` and the local OCR CLI (`apt-get install tesseract-ocr tesseract-ocr-eng` on Debian/Ubuntu, or set `ACADIRA_OCR_BIN` and optionally `ACADIRA_OCR_TESSDATA` for a custom Tesseract-compatible build). Run `ACADIRA_ENV=production bash backend/start.sh` from the repository root. The Procfile uses this command. Set PORT on the host. Start with one worker and one replica. OCR runs locally during upload; no paid OCR or vision service is required. Missing engines degrade scanned files to explicit partial/unreadable warnings instead of fabricated text.
2. Set ACADIRA_DATA_DIR to an absolute path on a private persistent volume writable by the service user. Preserve uploads (including `.coverage.json` sidecars) and the database together. Check volume identity after replacement. A writable path alone cannot prove durability. Multiple hosts require a shared filesystem with compatible semantics.
3. Set DATABASE_URL to PostgreSQL with pgvector enabled. Use a dedicated database role. The legacy adapter creates missing tables on first connection. Local JSON is for development. Keep all RAG_V2 flags off for the initial release.
4. Configure CLERK_JWT_ISSUER as the exact HTTPS issuer, CLERK_JWT_AUDIENCE as convex, and ALLOWED_ORIGINS as comma-separated HTTPS frontend origins without trailing slashes. Use a production Clerk application and configure its allowed redirects.
5. Set OPENROUTER_API_KEY for chat and study tools. Optionally set STUDY_OPENROUTER_MODEL to a supported free ID from backend/app/services/openrouter_service.py. The testing configuration uses keyword retrieval and ignores credentials for other providers.
6. Terminate TLS at the edge. Align body limits with MAX_UPLOAD_BATCH_MB plus multipart overhead. Enforce aggregate quotas at the edge as process-local limits multiply with worker count. Check GET /api/health for liveness and /api/ready for configuration, database and writable storage. Neither checks live provider billing or credentials.

## Convex and frontend

Use Node 24 and `npm ci`. Set CLERK_JWT_ISSUER in the target Convex deployment and configure the Clerk JWT template named convex with audience convex. Deploy the schema and functions with `npx convex deploy` against the intended project before publishing the matching UI.

Set VITE_CLERK_PUBLISHABLE_KEY to the live publishable key, VITE_CONVEX_URL to the Convex origin and VITE_BACKEND_URL to the API origin. Use HTTPS origins without a trailing slash. Provider keys stay on the backend. Run `npm run build` and serve dist over HTTPS. A staging build can use a test publishable key with `npm run build -- --mode staging`. CI uses synthetic settings. Never publish the CI test build.

## Acceptance and rollback

For a local restore rehearsal, run `.venv/bin/python -m pytest backend/tests/test_core_workflow.py -q -k field_study_restore`. It copies a quiescent synthetic JSON volume, reopens storage and uploads from the copy, checks PDF bytes and stale-version denial, then tests private notes and sharing under two test identities. A grant active at snapshot time works again even if revoked on the original **after** the snapshot. Reconcile subsequent revocations before allowing access. This test covers local storage only; staging still needs a replacement instance and an isolated restore of its actual storage services.

- Sign in as two different users. Upload synthetic material, including the [scanned PNG and mixed PDF fixtures](../evals/fixtures/ocr/README.md), switch selected sources, ask a question, run every study tool, annotate a PDF, reload, sign out, switch accounts and verify isolation. Check OCR page coverage and unreadable warnings, open an image citation region, test partial documents, provider errors and deletion. Reopen originals after replacing the server instance.
- Verify a backup restore to an isolated instance, measure upload bursts and provider spend, configure alerts and review data retention. Browser-local records require cleanup on each device. Clerk account removal alone does not purge all application data. Review historical Git records separately.
- For rollback, pause uploads, snapshot PostgreSQL and originals together, restore the previous compatible frontend, API and Convex versions and verify isolation before reopening traffic. Preserve any new records when reconciling snapshots.
- Before switching indexes follow [the V2 release gates](rag-v2/release-gates.md). Set RAG_V2_DATABASE_URL, run `cd backend && python -m app.rag.migrations`, pre-cache the cl100k_base tokenizer and reindex from originals. Enable RAG_V2_ENABLED, RAG_V2_CHAT_ENABLED and RAG_V2_STUDY_ENABLED together only after verifying parity. Retain the prior index and originals for rollback.
