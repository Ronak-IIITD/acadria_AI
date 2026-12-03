#!/bin/bash

# Activate virtual environment (located at repo root)
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"

VENV_DIR=""
for candidate in "${REPO_ROOT}/.venv" "${REPO_ROOT}/venv" "${SCRIPT_DIR}/venv"; do
    if [ -f "${candidate}/bin/activate" ]; then
        VENV_DIR="${candidate}"
        break
    fi
done
if [ -z "${VENV_DIR}" ]; then
    echo "Create a virtualenv and install backend/requirements.txt before starting."
    exit 1
fi
source "${VENV_DIR}/bin/activate"
cd "${SCRIPT_DIR}" || exit 1

# Ensure Python can import the app package when launched outside backend dir
export PYTHONPATH="${SCRIPT_DIR}:${PYTHONPATH}"

# Check if .env exists
if [ ! -f .env ]; then
    echo "⚠️ .env file not found!"
    exit 1
fi

# Prefer gunicorn if available; otherwise fall back to uvicorn (dev-friendly)
if command -v gunicorn >/dev/null 2>&1; then
    echo "🚀 Starting StudySync AI Backend (Gunicorn)..."
    exec gunicorn app.main:app \
        --workers "${WEB_CONCURRENCY:-1}" \
        --worker-class uvicorn.workers.UvicornWorker \
        --bind 0.0.0.0:8000 \
        --timeout 120 \
        --access-logfile - \
        --error-logfile -
else
    echo "ℹ️ gunicorn not found; starting with uvicorn (dev mode). Run 'pip install -r backend/requirements.txt' inside venv to add gunicorn."
    exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
fi
