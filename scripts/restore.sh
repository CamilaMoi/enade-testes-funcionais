#!/usr/bin/env bash
# restore.sh · restaura um backup do ENADE Classroom (banco Postgres + volume de uploads).
#
# ATENCAO: sobrescreve o conteudo do banco e do volume de destino. Rode com o app parado.
#
# Uso:
#   ./scripts/restore.sh <db-<timestamp>.dump> [uploads-<timestamp>.tar.gz]
# O primeiro argumento (dump do banco) e obrigatorio; o segundo (tar dos uploads) e opcional.
#
# Variaveis (mesmos defaults do backup.sh, todos sobreponiveis por env var):
#   DB_CONTAINER    container do Postgres    (default: enade_prod_db)
#   UPLOADS_VOLUME  volume Docker dos uploads(default: app_uploads)
#   POSTGRES_USER   usuario do banco         (default: enade)
#   POSTGRES_DB     nome do banco            (default: enade)
#   POSTGRES_PASSWORD senha do banco         (default: vazio)
#
# Carrega .env.prod da raiz automaticamente, se existir.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RAIZ="$(cd "$SCRIPT_DIR/.." && pwd)"

if [ -f "$RAIZ/.env.prod" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$RAIZ/.env.prod"
  set +a
fi

DB_CONTAINER="${DB_CONTAINER:-enade_prod_db}"
UPLOADS_VOLUME="${UPLOADS_VOLUME:-app_uploads}"
POSTGRES_USER="${POSTGRES_USER:-enade}"
POSTGRES_DB="${POSTGRES_DB:-enade}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-}"

DB_DUMP="${1:-}"
UPLOADS_TAR="${2:-}"

if [ -z "$DB_DUMP" ] || [ ! -f "$DB_DUMP" ]; then
  echo "uso: $0 <db-<timestamp>.dump> [uploads-<timestamp>.tar.gz]" >&2
  echo "erro: arquivo de dump do banco nao informado ou inexistente." >&2
  exit 1
fi

echo "[restore] restaurando banco '$POSTGRES_DB' no container '$DB_CONTAINER' a partir de $DB_DUMP"
# --clean --if-exists derruba os objetos antes de recriar (restauracao limpa sobre banco existente).
# -Fc casa com o formato custom gerado pelo backup.sh.
docker exec -i -e PGPASSWORD="$POSTGRES_PASSWORD" "$DB_CONTAINER" \
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner < "$DB_DUMP"

if [ -n "$UPLOADS_TAR" ]; then
  if [ ! -f "$UPLOADS_TAR" ]; then
    echo "[restore] erro: tar de uploads '$UPLOADS_TAR' nao existe." >&2
    exit 1
  fi
  echo "[restore] restaurando uploads no volume '$UPLOADS_VOLUME' a partir de $UPLOADS_TAR"
  TAR_DIR="$(cd "$(dirname "$UPLOADS_TAR")" && pwd)"
  TAR_BASE="$(basename "$UPLOADS_TAR")"
  # Limpa o volume e extrai o tar por dentro de um container efemero.
  docker run --rm \
    -v "$UPLOADS_VOLUME":/data \
    -v "$TAR_DIR":/backup:ro \
    alpine sh -c "rm -rf /data/* /data/..?* /data/.[!.]* 2>/dev/null; tar xzf /backup/$TAR_BASE -C /data"
else
  echo "[restore] tar de uploads nao informado; restaurando apenas o banco."
fi

echo "[restore] concluido."
