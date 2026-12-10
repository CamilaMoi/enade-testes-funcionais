#!/usr/bin/env bash
# Prepara o ambiente das suítes da Entrega Única do zero, num comando só:
# Postgres (Docker, porta 5434) → .env de teste → dependências → banco → build.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || cp .env.testes .env

echo "== Postgres (Docker, porta 5434)"
docker compose up -d db
until docker exec enade_testes_db pg_isready -U enade -d enade >/dev/null 2>&1; do sleep 1; done

echo "== Dependências do app"
npm ci

echo "== Chromium do Playwright"
npx playwright install chromium

echo "== Dependências da suíte de API (venv em tests/api/.venv)"
python3 -m venv tests/api/.venv
tests/api/.venv/bin/pip install -q -r tests/api/requirements.txt

echo "== Banco: migrations + seed"
npx prisma migrate deploy
npx prisma db seed

echo "== Build de produção do app (.next-e2e)"
npm run build:e2e

echo "Pronto. Suba o app com: npm run app:testes"
