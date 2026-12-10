#!/bin/sh
# Entrypoint do container de producao (servico `app`). Sobe o server standalone do Next.
# As migrations NAO rodam aqui: sao aplicadas pelo servico `migrate` do docker-compose.prod.yml
# (que usa o estagio builder, com o toolchain completo do Prisma) antes do app iniciar.
set -e

echo "[entrypoint] iniciando servidor Next (standalone) em ${HOSTNAME}:${PORT}"
exec node server.js
