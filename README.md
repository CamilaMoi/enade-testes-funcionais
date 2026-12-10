# Testes funcionais automatizados · ENADE Classroom

Entrega Única (2+3) · Tópicos Especiais em Computação II, Verificação, Validação e Testes (ESTCMP069) · UEA/EST · 2026/02
Camila Vasconcelos Moi · 2215080002 · mesma equipe e mesmo sistema da Entrega 1

Sistema testado: ENADE Classroom (Next.js 14 + Prisma + PostgreSQL), o mesmo da Entrega 1. Este repositório é uma cópia do app com as suítes de teste da entrega.

## Pré-requisitos

- Node.js 22 ou superior, com npm
- Python 3.10 ou superior
- Docker (sobe o PostgreSQL na porta 5434)
- Portas livres: 5434 (banco) e 3100 (app)

## Instalação (um comando)

```bash
./scripts/preparar-ambiente.sh
```

O script sobe o Postgres, cria o `.env` a partir de `.env.testes` (valores só de teste), instala as dependências, aplica as migrations, roda o seed e faz o build do app.

## Executar

Num terminal, deixe o app rodando:

```bash
npm run app:testes
```

Noutro terminal:

| Suíte | Ferramenta | Comando |
|---|---|---|
| API | pytest + requests | `npm run test:api` |
| UI | Playwright (Chromium) | `npm run test:ui` |

## Suíte de API

`tests/api/`: 23 testes, 7 endpoints, 13 cenários negativos. Cada teste verifica status e corpo e cria seus próprios dados com uuid, então roda em qualquer ordem.

Evidência da execução real: `evidencias/api/relatorio.html`, `evidencias/api/junit.xml` e `evidencias/api/execucao.log`.
