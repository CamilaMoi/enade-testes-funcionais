# Testes funcionais automatizados · ENADE Classroom

[![Testes funcionais](https://github.com/CamilaMoi/enade-testes-funcionais/actions/workflows/testes-funcionais.yml/badge.svg)](https://github.com/CamilaMoi/enade-testes-funcionais/actions/workflows/testes-funcionais.yml)

Entrega Única (2+3) · Tópicos Especiais em Computação II, Verificação, Validação e Testes (ESTCMP069) · Prof. Jonathas Silva dos Santos · UEA/EST · ECP08_T01 · 2026/02
Camila Vasconcelos Moi · 2215080002 · mesma equipe (Wayana) e mesmo sistema da Entrega 1

**Sistema testado:** o ENADE Classroom, o mesmo da Entrega 1. É uma aplicação web em Next.js 14 com Prisma e PostgreSQL: o professor importa questões por CSV e monta provas cronometradas, e o aluno faz as provas dentro do prazo. Este repositório é uma cópia do app com as suítes de teste desta entrega. O README original do app está em [`docs/README-app.md`](docs/README-app.md).

| Artefato obrigatório | Onde está |
|---|---|
| 1. Testes de UI (Playwright, 3 fluxos críticos) | [`tests/ui/`](tests/ui) · config em [`playwright.ui.config.ts`](playwright.ui.config.ts) |
| 2. Testes de API (pytest + requests, 8 endpoints) | [`tests/api/`](tests/api) |
| 3. Rastreabilidade | [`RASTREABILIDADE.md`](RASTREABILIDADE.md) |
| 4. README | este arquivo |
| 5. Evidência de execução | [`evidencias/`](evidencias) |

## Pré-requisitos

- Node.js 22 ou superior, com npm
- Python 3.10 ou superior, com `venv`
- Docker em execução (o banco roda num container PostgreSQL 16)
- Portas livres: **5434** (banco) e **3100** (app)

## Instalação (um comando)

Na raiz do repositório:

```bash
./scripts/preparar-ambiente.sh
```

O script faz, em ordem:

1. sobe o PostgreSQL no Docker (porta 5434);
2. cria o `.env` a partir de [`.env.testes`](.env.testes), que só tem valores de teste;
3. instala as dependências do app (`npm ci`) e o Chromium do Playwright;
4. cria o venv da suíte de API em `tests/api/.venv`;
5. aplica as migrations e roda o seed (professor `prof@uea.edu.br`, aluna `aluna@uea.edu.br`, senha de desenvolvimento `senha123`);
6. faz o build de produção do app.

## Executar as suítes

**Terminal 1**, deixar o app rodando em http://localhost:3100:

```bash
npm run app:testes
```

**Terminal 2**, rodar as suítes:

| Suíte | Ferramenta | Comando | Relatórios gerados |
|---|---|---|---|
| API | pytest + requests | `npm run test:api` | `evidencias/api/relatorio.html`, `evidencias/api/junit.xml` |
| UI | Playwright (Chromium) | `npm run test:ui` | `evidencias/ui/relatorio-html/index.html`, `evidencias/ui/junit.xml`, uma captura de tela por teste em `evidencias/ui/artefatos/` |
| Extra: unidade com cobertura | node:test via tsx | `npm run test:unit:cobertura` | tabela de cobertura no terminal |

A suíte de UI também sobe o app sozinha pelo `webServer` do Playwright, se a porta 3100 estiver livre e o build já tiver sido feito. Para apontar as suítes para outro endereço, use as variáveis `API_BASE_URL` e `UI_BASE_URL`.

## Suíte de UI · 3 fluxos críticos, 11 testes

| Fluxo | Arquivo | O que verifica | Negativos |
|---|---|---|---|
| Autenticação | `01-autenticacao.spec.ts` | login de aluno e de professor leva à área certa | senha errada fica em /login sem sessão; rota protegida sem sessão vai para /login |
| Importação de questões (professor) | `02-importacao-questoes.spec.ts` | CSV válido mostra a contagem e as questões existem no banco com acentos íntegros | arquivo vazio; só cabeçalho; linhas inválidas listadas com linha e motivo |
| Realização de prova (aluno) | `03-realizacao-prova.spec.ts` | iniciar mostra "Questão 1 de 3" e o cronômetro; a resposta continua marcada depois de recarregar | depois de entregue, a tela não oferece alternativas e o servidor recusa resposta com 409 |

## Suíte de API · 8 endpoints, 23 testes, 15 negativos

| Endpoint | Testes | Negativos |
|---|---|---|
| `POST /api/auth/login` | sucesso com usuário no corpo e cookie | senha errada 401, corpo inválido 400 |
| `GET /api/auth/me` | dados do usuário logado | sem cookie 401 |
| `POST /api/questoes/importar` | CSV válido importa 2 | 0 bytes 400, vazio 422, só cabeçalho 422, coluna ausente 422, assunto inexistente 404, aluna 403 |
| `POST /api/provas/{id}/tentativas` | cria em andamento sem gabarito; reiniciar retoma a mesma | id inválido 400, prova inexistente 404, professor 403, aluna fora da turma 403 |
| `PUT /api/tentativas/{id}/respostas` | grava resposta em andamento | depois de entregue, 409 |
| `POST /api/tentativas/{id}/entregar` | entrega, e a entrega repetida é idempotente | reiniciar depois de entregue, 409 |
| `GET /api/health` | 200 com `ok` e hora ISO | |
| `GET /api/turmas` | professor lista as turmas | sem sessão 401 |

Cada teste confere o status e o corpo da resposta (campos e valores).

## Qualidade das suítes

- **Sem espera fixa.** Nenhum `sleep` nem `waitForTimeout`. A UI espera por URL, texto e papel ARIA, e a API é síncrona.
- **Seletores estáveis.** `getByRole`, `getByLabel` e `getByText`, os mesmos que um leitor de tela usa. Nada de XPath ou classe CSS de layout.
- **Testes independentes.** Cada teste cria os próprios dados com uma marca única (uuid ou timestamp): prova, aluna e questões. Por isso a suíte roda em qualquer ordem e pode ser repetida. A de API foi rodada também em ordem inversa, e a de UI apaga o que criou ao final.
- **Cenários negativos:** 15 na API e 6 na UI.
- **Massa de dados da Entrega 1.** Os CSVs da E1 foram reaproveitados em `tests/api/dados/` e `tests/ui/dados/`.

## Evidência de execução

Execução real em 09/12/2026, feita do jeito que este README manda: `git clone` deste repositório numa pasta vazia, `./scripts/preparar-ambiente.sh`, `npm run app:testes` num terminal e as suítes no outro. O log completo da preparação está em [`evidencias/clone-limpo-preparar-ambiente.log`](evidencias/clone-limpo-preparar-ambiente.log).

| Suíte | Resultado | Arquivos |
|---|---|---|
| API | 23 passed, 0 failed | [`evidencias/api/relatorio.html`](evidencias/api/relatorio.html) · [`junit.xml`](evidencias/api/junit.xml) · [`execucao.log`](evidencias/api/execucao.log) |
| UI | 11 passed, 0 failed | [`evidencias/ui/relatorio-html/`](evidencias/ui/relatorio-html) · [`junit.xml`](evidencias/ui/junit.xml) · [`execucao.log`](evidencias/ui/execucao.log) · [capturas](evidencias/ui/artefatos) |
| Unidade (extra) | 269 passed, 0 failed, cobertura de linhas 92,12% | [`evidencias/extras/unidade-cobertura.log`](evidencias/extras/unidade-cobertura.log) · [`unidade-junit.xml`](evidencias/extras/unidade-junit.xml) |

O pipeline de CI (badge no topo) roda as três suítes de novo, do zero, num runner limpo do GitHub, a cada push. Primeira execução, em 09/12/2026: API 23 passed, UI 11 passed, unidade 269 passed, com cobertura de linhas de 91,95% no runner. Os relatórios ficam como artefato `relatorios-testes` em cada execução da aba Actions.

## Extras

| Item extra | Evidência | Onde |
|---|---|---|
| Testes de unidade | 269 testes em 11 arquivos, cobrindo os módulos `services/questoes.ts` (importador), `services/recuperacao.ts`, `seguranca/limitador-taxa.ts`, `email/resend.ts`, `lib/utils.ts` e `lib/prisma.ts`. O runner é o nativo do Node (`node:test`), e o relatório sai em formato JUnit XML | [`tests/unit/`](tests/unit) · [`evidencias/extras/unidade-junit.xml`](evidencias/extras/unidade-junit.xml) |
| Cobertura de código | 92,12% de linhas, 92,97% de ramos e 87,59% de funções nos módulos testados (mínimo exigido: 70%) | [`evidencias/extras/unidade-cobertura.log`](evidencias/extras/unidade-cobertura.log) · `npm run test:unit:cobertura` |
| Mocks ou stubs | Dublês isolam o PrismaClient (banco PostgreSQL), uma dependência externa, para o teste de unidade não precisar de banco no ar. O motivo está documentado no cabeçalho de cada dublê | [`tests/unit/_duble-prisma.ts`](tests/unit/_duble-prisma.ts) · [`tests/unit/_duble-banco-crud.ts`](tests/unit/_duble-banco-crud.ts) |
| Pipeline de CI/CD | GitHub Actions roda as suítes de API, UI e unidade a cada push e a cada pull request para a main, com badge de status no topo deste README | [`.github/workflows/testes-funcionais.yml`](.github/workflows/testes-funcionais.yml) · aba Actions |

## Reprodutibilidade e problemas comuns

O roteiro deste README foi testado num clone limpo do GitHub e também no CI (badge no topo). As suítes foram rodadas 3 vezes seguidas no mesmo minuto, todas verdes. O limite de 5 logins com falha por minuto não é atingido, porque cada login bem-sucedido zera o contador do app.

O `preparar-ambiente.sh` confere os pré-requisitos antes de começar e para com uma mensagem clara se faltar algo. O script pode ser rodado de novo sem problema.

| Sintoma | Causa | O que fazer |
|---|---|---|
| "O Docker está instalado mas não está rodando" | Docker Desktop fechado | abrir o Docker Desktop e rodar o script de novo |
| "A porta 5434 já está em uso" | outro Postgres na máquina | liberar a porta 5434 |
| `npm run app:testes` diz que a porta 3100 está em uso | outro serviço na 3100 | encerrar esse serviço |
| suíte falha com "conexão recusada" | o app não está rodando | deixar `npm run app:testes` aberto no terminal 1 |
| Windows | o script é bash | rodar pelo WSL ou pelo Git Bash |

As suítes dependem do seed (contas do professor e da aluna e turma TEC-301), que o script aplica. Os dados que os testes criam levam uma marca única, então execuções repetidas não interferem entre si. A suíte de UI apaga o que cria ao final.
