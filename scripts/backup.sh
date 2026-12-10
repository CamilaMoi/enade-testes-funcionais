#!/usr/bin/env bash
# backup.sh · backup completo do ENADE Classroom self-host: banco Postgres + volume de uploads.
#
# Gera dois arquivos com timestamp em ./backups/ (configuravel por BACKUP_DIR):
#   db-<timestamp>.dump      · dump do Postgres em formato custom (-Fc), restauravel com pg_restore
#   uploads-<timestamp>.tar.gz · tar do volume de uploads (imagens/PDFs/fotos)
#
# Opera sobre containers Docker ja de pe (nao precisa de pg_dump instalado no host). Por padrao
# aponta para os nomes da producao (docker-compose.prod.yml); tudo e sobreponivel por env var,
# o que permite rodar o backup tambem contra outro ambiente (ex: o Postgres de dev).
#
# Uso:
#   ./scripts/backup.sh
# Variaveis (com defaults de producao):
#   DB_CONTAINER    container do Postgres            (default: enade_prod_db)
#   UPLOADS_VOLUME  volume Docker dos uploads        (default: app_uploads)
#   POSTGRES_USER   usuario do banco                 (default: enade)
#   POSTGRES_DB     nome do banco                    (default: enade)
#   POSTGRES_PASSWORD senha do banco                 (default: vazio; use se o banco exigir)
#   BACKUP_DIR      pasta de saida                   (default: ./backups)
#
# Se existir um arquivo .env.prod na raiz, ele e carregado automaticamente para preencher as
# credenciais do banco.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RAIZ="$(cd "$SCRIPT_DIR/.." && pwd)"

# Carrega .env.prod se existir (para POSTGRES_USER/DB/PASSWORD), sem sobrescrever env ja setado.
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
BACKUP_DIR="${BACKUP_DIR:-$RAIZ/backups}"

TS="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"

DB_OUT="$BACKUP_DIR/db-$TS.dump"
UPLOADS_OUT="$BACKUP_DIR/uploads-$TS.tar.gz"

echo "[backup] banco '$POSTGRES_DB' do container '$DB_CONTAINER' -> $DB_OUT"
docker exec -e PGPASSWORD="$POSTGRES_PASSWORD" "$DB_CONTAINER" \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > "$DB_OUT"

echo "[backup] volume de uploads '$UPLOADS_VOLUME' -> $UPLOADS_OUT"
if docker volume inspect "$UPLOADS_VOLUME" >/dev/null 2>&1; then
  # Container efemero alpine monta o volume e o compacta. Se o volume estiver vazio, gera um
  # tar vazio (valido), sem falhar.
  docker run --rm \
    -v "$UPLOADS_VOLUME":/data:ro \
    -v "$BACKUP_DIR":/backup \
    alpine tar czf "/backup/uploads-$TS.tar.gz" -C /data .
else
  echo "[backup] AVISO: volume '$UPLOADS_VOLUME' nao existe; pulando backup de uploads."
fi

echo "[backup] concluido:"
echo "  $DB_OUT"
[ -f "$UPLOADS_OUT" ] && echo "  $UPLOADS_OUT"
