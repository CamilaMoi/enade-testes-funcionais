#!/usr/bin/env bash
# Prepara o ambiente das suítes da Entrega Única do zero, num comando só:
# checagens → Postgres (Docker, porta 5434) → .env de teste → dependências → banco → build.
# Pode ser rodado de novo sem problema: cada passo é idempotente.
set -euo pipefail
cd "$(dirname "$0")/.."

falha() { echo ""; echo "ERRO: $1"; exit 1; }

echo "== Checando pré-requisitos"
command -v docker >/dev/null 2>&1 || falha "Docker não encontrado. Instale o Docker Desktop (ou Docker Engine) e rode de novo."
docker info >/dev/null 2>&1 || falha "O Docker está instalado mas não está rodando. Abra o Docker Desktop, espere ele iniciar e rode de novo."
command -v node >/dev/null 2>&1 || falha "Node.js não encontrado. Instale o Node 22 ou superior."
NODE_MAIOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAIOR" -ge 22 ] || falha "Node $(node -v) encontrado; é preciso Node 22 ou superior."
command -v python3 >/dev/null 2>&1 || falha "Python 3 não encontrado. Instale o Python 3.10 ou superior."
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' || falha "Python $(python3 -V) encontrado; é preciso 3.10 ou superior."
python3 -c 'import venv, ensurepip' 2>/dev/null || falha "O módulo venv do Python não está completo (no Ubuntu: sudo apt install python3-venv)."

porta_ocupada() {
  if command -v lsof >/dev/null 2>&1; then lsof -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
  else (echo > "/dev/tcp/127.0.0.1/$1") >/dev/null 2>&1; fi
}
# A 5434 só é problema se não for o próprio banco desta suíte (rodar o script duas vezes é normal).
if porta_ocupada 5434 && ! docker ps --format '{{.Names}}' | grep -qx enade_testes_db; then
  falha "A porta 5434 já está em uso por outro programa. Libere a porta e rode de novo."
fi
if porta_ocupada 3100; then
  echo "AVISO: a porta 3100 já está em uso. Antes de 'npm run app:testes', encerre o que estiver nela."
fi

[ -f .env ] || cp .env.testes .env

echo "== Postgres (Docker, porta 5434)"
docker compose up -d db
for _ in $(seq 1 60); do
  docker exec enade_testes_db pg_isready -U enade -d enade >/dev/null 2>&1 && break
  sleep 1
done
docker exec enade_testes_db pg_isready -U enade -d enade >/dev/null 2>&1 || falha "O Postgres não ficou pronto em 60 s. Veja: docker logs enade_testes_db"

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

echo ""
echo "Pronto. Terminal 1: npm run app:testes"
echo "        Terminal 2: npm run test:api   e   npm run test:ui"
