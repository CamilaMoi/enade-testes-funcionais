# Dockerfile de producao · ENADE Classroom (self-host, infra da faculdade).
# Multi-stage: um estagio "builder" instala tudo e gera o build standalone do Next; o estagio
# "runner" carrega so o necessario para servir, rodando como usuario non-root.
# Base debian-slim (nao alpine) porque o engine do Prisma casa com openssl do debian sem ajuste
# de binaryTargets. O mesmo node:20 e usado nos dois estagios para o engine gerado no builder
# valer no runner.

# ---------------------------------------------------------------------------
# Estagio 1 · builder: instala dependencias, gera o client Prisma e faz o build.
# ---------------------------------------------------------------------------
FROM node:20-slim AS builder

# openssl e libc: o Prisma precisa de openssl para o query engine.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Instala dependencias a partir do lockfile (build reprodutivel).
COPY package.json package-lock.json ./
RUN npm ci

# Codigo-fonte (o .dockerignore mantem .env, node_modules e artefatos de build fora).
COPY . .

# Gera o Prisma Client (engine do linux/debian deste estagio).
RUN npx prisma generate

# Build de producao. next.config.mjs tem output: "standalone", entao isto emite
# .next/standalone/server.js com as dependencias tracadas.
# NEXT_OUTPUT_STANDALONE=1 liga o output standalone SO aqui (ver next.config.mjs). Dev e e2e
# (next dev / next start) nunca setam essa variavel e continuam sem standalone.
ENV NEXT_OUTPUT_STANDALONE=1
RUN npm run build

# ---------------------------------------------------------------------------
# Estagio 2 · runner: imagem final enxuta, non-root.
# ---------------------------------------------------------------------------
FROM node:20-slim AS runner

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
# O server standalone do Next respeita PORT e HOSTNAME. 0.0.0.0 para escutar de fora do container.
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

WORKDIR /app

# Usuario non-root dedicado.
RUN groupadd --system --gid 1001 nodejs && \
    useradd --system --uid 1001 --gid nodejs nextjs

# Build standalone: server.js + node_modules tracados (inclui @prisma/client e o engine).
COPY --from=builder /app/.next/standalone ./
# Assets estaticos (o standalone nao os copia sozinho).
COPY --from=builder /app/.next/static ./.next/static

# As migrations NAO rodam nesta imagem: o CLI do Prisma (`prisma migrate deploy`) depende de
# pacotes transitivos (ex: `effect`) que o tracing do standalone nao inclui, porque a CLI nao e
# usada em runtime pela aplicacao. Copiar so node_modules/prisma e node_modules/@prisma e
# insuficiente (fica faltando dependencia hoisted) e frágil para manter. A solucao limpa: um
# servico `migrate` separado no compose, construido a partir do estagio `builder` (que tem o
# `npm ci` completo), roda `npx prisma migrate deploy` ANTES deste app subir. Ver
# docker-compose.prod.yml.

# Entrypoint: sobe o server (as migrations ja rodaram no servico `migrate`).
COPY docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

# Volume de uploads (storage local em producao self-host). Criado e cedido ao usuario non-root
# antes de trocar de usuario, para o mount do compose herdar o dono certo.
RUN mkdir -p /app/uploads && chown -R nextjs:nodejs /app/uploads

USER nextjs

EXPOSE 3000

ENTRYPOINT ["/app/docker-entrypoint.sh"]
