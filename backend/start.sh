#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname -- "${BASH_SOURCE[0]}")"
if [[ -z "${VIRTUAL_ENV:-}" ]]; then
  for dir in ../.venv ../venv venv; do
    if [[ -x "$dir/bin/gunicorn" ]]; then
      export PATH="$PWD/$dir/bin:$PATH"
      break
    fi
  done
fi
exec gunicorn app.main:app --workers "${WEB_CONCURRENCY:-1}" \
  --worker-class uvicorn.workers.UvicornWorker --bind "${HOST:-0.0.0.0}:${PORT:-8000}" \
  --timeout "${WORKER_TIMEOUT:-120}" --error-logfile -
