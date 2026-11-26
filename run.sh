#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "[1/3] Seeding Section 5 benchmark master data..."
(cd "$ROOT_DIR/backend" && uv run python -m app.seed)

echo "[2/3] Starting FastAPI backend on http://127.0.0.1:8000 ..."
(cd "$ROOT_DIR/backend" && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000) &
BACK_PID=$!

trap 'kill $BACK_PID 2>/dev/null || true' EXIT

echo "[3/3] Starting Vite frontend on http://127.0.0.1:5173 ..."
(cd "$ROOT_DIR/frontend" && npm run dev)
