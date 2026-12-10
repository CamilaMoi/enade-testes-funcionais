# ENADE Classroom

[![CI](https://github.com/CamilaMoi/enade-classroom/actions/workflows/ci.yml/badge.svg)](https://github.com/CamilaMoi/enade-classroom/actions/workflows/ci.yml)

Plataforma web tipo "classroom do ENADE" para a unidade de Tecnologia. Professores importam questoes por CSV, montam provas estilo ENADE cronometradas, alunos respondem dentro do prazo e o professor acompanha o desempenho por assunto em dashboard.

## Stack

- Next.js 14 (App Router) · TypeScript
- Prisma 6 · PostgreSQL
- Runner de testes nativo do Node (`node:test`) via tsx · testes de unidade
- Playwright (testes e2e)
- Tailwind CSS
- Deploy self-host via Docker Compose

## Rodar em desenvolvimento

```bash
# sobe o Postgres local (porta 5433)
docker compose up -d

# copie o .env e preencha (JWT_SECRET, DATABASE_URL etc.)
cp .env.example .env

npm install
npx prisma migrate deploy
npx tsx prisma/seed.ts
npm run dev
```

App em [http://localhost:3000](http://localhost:3000).

## Testes

Duas suites separadas, com custos bem diferentes.

### Unidade (`tests/unit/`)

Puros e rapidos: nao sobem servidor, nao abrem conexao com o banco e nao tocam disco. O banco
e substituido por dubles de teste (ver `tests/unit/_duble-prisma.ts` e
`tests/unit/_duble-banco-crud.ts`). Rodam no runner nativo do Node, executado por tsx.

```bash
npm run test:unit             # suite de unidade
npm run test:unit:cobertura   # a mesma suite com relatorio de cobertura
```

### Ponta a ponta (`tests/e2e/`)

```bash
npm run build:e2e   # build de producao em .next-e2e (porta 3100)
npm run test:e2e    # Playwright sobe o app e roda a suite
```

## CI

O workflow em `.github/workflows/ci.yml` roda a cada push e em PR para a `main`: sobe um Postgres efemero, aplica migrations, roda o seed, e executa lint, typecheck e a suite e2e do Playwright. O status aparece no badge acima.
