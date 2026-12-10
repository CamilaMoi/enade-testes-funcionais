# Rastreabilidade: teste automatizado → caso manual da Entrega 1 ou requisito

Cada teste automatizado aponta para o caso de teste manual da Entrega 1 que ele implementa (CT-xx) e para o requisito de negócio daquele caso (RN-xx, da matriz da Entrega 1). Quando o caso é novo, ou seja, não existia na Entrega 1, o teste aponta para um requisito funcional novo (RF-xx), definido na seção 3.

Resultado de cada teste: último run guardado em `evidencias/` (API: `evidencias/api/junit.xml`; UI: `evidencias/ui/junit.xml`).

## 1. Suíte de API (pytest + requests) · `tests/api/`

| # | Teste | Endpoint | Esperado | Caso E1 | Requisito | Resultado |
|---|---|---|---|---|---|---|
| A01 | `test_auth.py::test_login_professor_sucesso_devolve_usuario` | POST /api/auth/login | 200, usuário sem senha no corpo, cookie de sessão | novo | RF-01 | passou |
| A02 | `test_auth.py::test_login_senha_errada_401` | POST /api/auth/login | 401 com `erro`, sem sessão (negativo) | novo | RF-02 | passou |
| A03 | `test_auth.py::test_login_corpo_invalido_400` | POST /api/auth/login | 400 com `erro` (negativo) | novo | RF-02 | passou |
| A04 | `test_auth.py::test_me_com_sessao_devolve_usuario_logado` | GET /api/auth/me | 200 com id, nome, email, tipo | novo | RF-03 | passou |
| A05 | `test_auth.py::test_me_sem_cookie_401` | GET /api/auth/me | 401 (negativo) | novo | RF-03 | passou |
| A06 | `test_importar_questoes.py::test_importar_csv_utf8_valido_importa_2` | POST /api/questoes/importar | 200, importadas = 2, rejeitadas vazia | CT-01 | RN-01, RN-17 | passou |
| A07 | `test_importar_questoes.py::test_importar_arquivo_zero_bytes_400` | POST /api/questoes/importar | 400 "Anexe um arquivo CSV ou ZIP" (negativo) | CT-07 | RN-04 | passou |
| A08 | `test_importar_questoes.py::test_importar_arquivo_so_separadores_422` | POST /api/questoes/importar | 422 "O arquivo CSV está vazio" (negativo) | CT-07 (variação com bytes) | RN-04 | passou |
| A09 | `test_importar_questoes.py::test_importar_so_cabecalho_422` | POST /api/questoes/importar | 422 com mensagem própria (negativo) | CT-08 | RN-06 | passou |
| A10 | `test_importar_questoes.py::test_importar_coluna_obrigatoria_ausente_422` | POST /api/questoes/importar | 422 nomeando a coluna, nada gravado (negativo) | CT-20 | RN-05 | passou |
| A11 | `test_importar_questoes.py::test_importar_assunto_inexistente_404` | POST /api/questoes/importar | 404 (negativo) | CT-23 (situação 1) | RN-18 | passou |
| A12 | `test_importar_questoes.py::test_importar_como_aluna_403` | POST /api/questoes/importar | 403, nada gravado (negativo) | novo | RF-04 | passou |
| A13 | `test_tentativas.py::test_iniciar_tentativa_cria_em_andamento_sem_gabarito` | POST /api/provas/{id}/tentativas | 201, `em_andamento`, sem gabarito no corpo | CT-14 | RN-21 | passou |
| A14 | `test_tentativas.py::test_reiniciar_tentativa_em_andamento_retoma_a_mesma` | POST /api/provas/{id}/tentativas | mesma tentativa, mesmo `termina_em` | CT-15 | RN-24 | passou |
| A15 | `test_tentativas.py::test_acoes_sobre_tentativa_entregue` | POST /api/tentativas/{id}/entregar, POST tentativas, PUT respostas | entrega 200; reiniciar 409; responder 409; entrega repetida 200 idempotente (negativo) | CT-16 | RN-22, RN-25, RN-27 | passou |
| A16 | `test_tentativas.py::test_responder_em_andamento_salva` | PUT /api/tentativas/{id}/respostas | 200, `ok = true` | novo | RF-05 | passou |
| A17 | `test_tentativas.py::test_iniciar_tentativa_id_invalido_400` | POST /api/provas/abc/tentativas | 400 "Id invalido" (negativo) | novo | RF-06 | passou |
| A18 | `test_tentativas.py::test_iniciar_tentativa_prova_inexistente_404` | POST /api/provas/999999999/tentativas | 404 (negativo) | novo | RF-06 | passou |
| A19 | `test_tentativas.py::test_professor_nao_inicia_tentativa_403` | POST /api/provas/{id}/tentativas | 403 "Acesso restrito a alunos" (negativo) | novo | RF-04 | passou |
| A20 | `test_tentativas.py::test_aluna_fora_da_turma_nao_inicia_403` | POST /api/provas/{id}/tentativas | 403 "Voce nao esta inscrito nesta turma" (negativo) | CT-24 (variação: aluno sem inscrição) | RN-29 | passou |
| A21 | `test_turmas_health.py::test_health_200_ok` | GET /api/health | 200, `ok = true`, hora ISO 8601 | novo | RF-07 | passou |
| A22 | `test_turmas_health.py::test_listar_turmas_professor` | GET /api/turmas | 200, lista com a turma do seed | novo | RF-08 | passou |
| A23 | `test_turmas_health.py::test_listar_turmas_sem_sessao_401` | GET /api/turmas | 401 (negativo) | novo | RF-03 | passou |

Endpoints distintos cobertos: 8 (`/api/auth/login`, `/api/auth/me`, `/api/questoes/importar`, `/api/provas/{id}/tentativas`, `/api/tentativas/{id}/entregar`, `/api/tentativas/{id}/respostas`, `/api/health`, `/api/turmas`). Cenários negativos: 15.

## 2. Suíte de UI (Playwright) · `tests/ui/`

| # | Fluxo crítico | Teste | Caso E1 | Requisito | Resultado |
|---|---|---|---|---|---|
| U01 | Autenticação | `01-autenticacao.spec.ts` › aluna faz login e cai na área do aluno | novo | RF-01 | passou |
| U02 | Autenticação | `01-autenticacao.spec.ts` › professor faz login e cai na área do professor | novo | RF-01 | passou |
| U03 | Autenticação | `01-autenticacao.spec.ts` › senha errada mostra erro e mantém o usuário em /login (negativo) | novo | RF-02 | passou |
| U04 | Autenticação | `01-autenticacao.spec.ts` › rota protegida sem sessão redireciona para /login (negativo) | novo | RF-03 | passou |
| U05 | Importação de questões | `02-importacao-questoes.spec.ts` › CSV válido importado pela tela mostra a contagem de questões adicionadas | CT-03 (e caminho feliz do CT-01) | RN-01, RN-17 | passou |
| U06 | Importação de questões | `02-importacao-questoes.spec.ts` › arquivo completamente vazio mostra erro claro e não importa nada (negativo) | CT-07 | RN-04 | passou |
| U07 | Importação de questões | `02-importacao-questoes.spec.ts` › arquivo só com cabeçalho mostra erro distinto do arquivo vazio (negativo) | CT-08 | RN-06 | passou |
| U08 | Importação de questões | `02-importacao-questoes.spec.ts` › CSV com linhas inválidas lista cada linha com um único motivo (negativo) | CT-11 | RN-11, RN-12, RN-13, RN-15, RN-16 | passou |
| U09 | Realização de prova | `03-realizacao-prova.spec.ts` › aluna inicia a prova pela tela e vê a questão 1 de 3 com cronômetro | CT-14 | RN-21 | passou |
| U10 | Realização de prova | `03-realizacao-prova.spec.ts` › resposta marcada continua marcada depois de recarregar a página | CT-15 | RN-24 | passou |
| U11 | Realização de prova | `03-realizacao-prova.spec.ts` › entrega com confirmação mostra tela de entregue e bloqueia nova resposta (negativo) | CT-16 | RN-22, RN-25 | passou |

Por que esses três fluxos são os críticos: sem login ninguém usa o sistema; a importação por CSV é o único caminho para o professor colocar questões no banco (foi o foco da Entrega 1); e a realização da prova é a função-fim do sistema, a que o aluno usa.

## 3. Requisitos novos (casos que não existiam na Entrega 1)

A Entrega 1 testou o importador de CSV e o ciclo da tentativa. Os testes automatizados de autenticação, autorização e saúde do serviço são novos e se ligam a estes requisitos, levantados no código das rotas em `src/app/api/`:

| Requisito | Descrição | Testes |
|---|---|---|
| RF-01 | Login válido (aluno ou professor) abre sessão e leva à área do perfil | A01, U01, U02 |
| RF-02 | Credencial inválida ou corpo malformado não abre sessão e devolve erro | A02, A03, U03 |
| RF-03 | Rotas e páginas protegidas exigem sessão (401 na API, redirecionamento para /login na tela) | A04, A05, A23, U04 |
| RF-04 | Cada operação respeita o perfil: aluno não importa questões, professor não faz prova | A12, A19 |
| RF-05 | Resposta gravada durante a tentativa em andamento é aceita | A16 |
| RF-06 | Id de prova inválido ou inexistente devolve erro sem quebrar o servidor | A17, A18 |
| RF-07 | Healthcheck público informa que o serviço está no ar | A21 |
| RF-08 | Professor lista as próprias turmas | A22 |

## 4. Casos da Entrega 1 cobertos pela automação

| Caso E1 | Coberto por |
|---|---|
| CT-01 | A06, U05 |
| CT-03 | U05 |
| CT-07 | A07, A08, U06 |
| CT-08 | A09, U07 |
| CT-11 | U08 |
| CT-14 | A13, U09 |
| CT-15 | A14, U10 |
| CT-16 | A15, U11 |
| CT-20 | A10 |
| CT-23 | A11 |
| CT-24 | A20 |

São 11 dos 24 casos da Entrega 1. Dos 13 restantes, os do importador (como CT-02, windows-1252, e CT-05, valores da coluna `correta`) têm cobertura na suíte de unidade `tests/unit/questoes-importar.test.ts` (seção Extras do README). Os de tempo esgotado (CT-10, CT-17, CT-18) continuam manuais: exigem controlar o relógio do servidor, o que a suíte funcional não faz.
