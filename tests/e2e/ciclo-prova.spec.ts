import { test, expect, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { SENHA_SEED, login, loginProfessor } from "./helpers";

// E2E da rodada R2 dos gaps mapeados (itens 5-10): CICLO REAL DE PROVA.
//  (1) editar prova em rascunho (PUT /api/provas/:id) pela UI do preview; 409 depois de
//      publicada; 400 com prazo no passado ou corpo vazio;
//  (2) estender/reabrir prazo (PATCH /api/provas/:id/prazo): prova encerrada volta a publicada,
//      aluno SEM tentativa passa a poder fazer, tentativa ENTREGUE nao muda, e o resultado do
//      aluno volta a ficar bloqueado ate o prazo novo; 400 com prazo passado, 409 em rascunho,
//      403 pra professor nao-dono; menu "..." do card com o modal e o aviso do efeito;
//  (3) professor ve a prova corrigida de um aluno: GET /api/provas/:id/tentativas e a visao
//      professor de GET /api/tentativas/:id/correcao (sem restricao de prazo), com o link
//      "ver prova corrigida" no dashboard levando a tela com o banner;
//  (4) regras que viram teste: (a) aluno que entra na turma DEPOIS da prova publicada ve e faz
//      a prova; (b) prazo chega no meio da tentativa (min(prazo, duracao) com auto-entrega
//      parcial, via time-travel no banco); (c) fuso horario: prazo gravado em UTC, exibido e
//      editado em hora local (contexto fixado em America/Manaus) e comparado por INSTANTE.
// Isolamento: a suite cria a PROPRIA turma e as PROPRIAS provas (nunca usa a prova do seed).
// afterAll: limpeza cirurgica (respostas, tentativas, provas, inscricoes, turma e usuarios).

const DB_URL =
  process.env.DATABASE_URL ?? "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";
const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });

const BASE = "http://localhost:3100";

const provasCriadas = new Set<number>();
const turmasCriadas = new Set<number>();
const alunosCriados = new Set<string>();
const professoresCriados = new Set<string>();

let turmaId = 0;
let codigoConvite = "";
// assunto usado pelas provas criadas via API (com permitir_repetidas, nao esgota o pool)
let assuntoId = 0;
// assunto RESERVADO para a prova criada pela UI (permitir_repetidas = false no modal): precisa
// de um pool que os outros testes nao consumiram.
let assuntoUI = 0;

// ---------------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------------

function emISO(msDaquiAFrente: number): string {
  return new Date(Date.now() + msDaquiAFrente).toISOString();
}

// Valor de <input type="datetime-local"> (sem fuso, sempre hora local de quem digita).
function paraDatetimeLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

async function contextoAutenticado(
  playwright: any,
  identificador: string,
): Promise<APIRequestContext> {
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const resp = await ctx.post("/api/auth/login", { data: { identificador, senha: SENHA_SEED } });
  expect(resp.status(), await resp.text()).toBe(200);
  return ctx;
}

const ctxProfessor = (playwright: any) => contextoAutenticado(playwright, "prof@uea.edu.br");

// Professor que NAO administra a turma da suite (para as checagens de autoridade).
async function professorAvulso(playwright: any): Promise<APIRequestContext> {
  const email = `prof-r2-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@uea.edu.br`;
  professoresCriados.add(email);
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const resp = await ctx.post("/api/auth/cadastro", {
    data: {
      tipo: "professor",
      nome: "Professor Avulso R2",
      email,
      senha: SENHA_SEED,
      codigo_professor: "PROF-UEA001",
    },
  });
  expect(resp.status(), await resp.text()).toBe(201);
  return ctx;
}

// Cria uma prova na turma da suite. permitir_repetidas evita esgotar o pool entre os testes.
async function criarProva(
  playwright: any,
  opcoes: {
    publicada?: boolean;
    prazoISO?: string;
    duracaoMin?: number;
    totalQuestoes?: number;
    titulo?: string;
  } = {},
): Promise<{ id: number; titulo: string; prazo: string; duracao_min: number }> {
  const {
    publicada = true,
    prazoISO = emISO(7 * 24 * 60 * 60 * 1000),
    duracaoMin = 60,
    totalQuestoes = 3,
    titulo = `Prova R2 ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  } = opcoes;

  const ctx = await ctxProfessor(playwright);
  const resp = await ctx.post("/api/provas", {
    data: {
      turma_id: turmaId,
      titulo,
      prazo: prazoISO,
      duracao_min: duracaoMin,
      total_questoes: totalQuestoes,
      permitir_repetidas: true,
      // R3 · o seed passou a ter discursiva no banco; este spec exercita alternativa marcada.
      incluir_discursivas: false,
      assuntos: [{ assunto_id: assuntoId, quantidade: totalQuestoes }],
    },
  });
  const criada = await resp.json();
  expect(resp.status(), JSON.stringify(criada)).toBe(201);
  provasCriadas.add(criada.id as number);

  if (publicada) {
    const pub = await ctx.post(`/api/provas/${criada.id}/publicar`);
    expect(pub.status(), await pub.text()).toBe(200);
  }
  await ctx.dispose();
  return {
    id: criada.id as number,
    titulo: criada.titulo as string,
    prazo: criada.prazo as string,
    duracao_min: criada.duracao_min as number,
  };
}

// Cadastra um aluno novo e (por padrao) o inscreve na turma da suite.
async function alunoNovo(
  playwright: any,
  rotulo: string,
  entrarNaTurma = true,
): Promise<{ ctx: APIRequestContext; email: string; nome: string; matricula: string; id: number }> {
  const carimbo = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `aluno-r2-${carimbo}@uea.edu.br`;
  const matricula = `R2${carimbo}`.slice(0, 15);
  const nome = `${rotulo} ${carimbo.slice(-4)}`;
  alunosCriados.add(email);

  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const ofertas = (await (await ctx.get("/api/cursos/ofertas")).json()) as Array<{ id: number }>;
  const respCad = await ctx.post("/api/auth/cadastro", {
    data: { tipo: "aluno", nome, email, senha: SENHA_SEED, matricula, curso_oferta_id: ofertas[0].id },
  });
  const cad = await respCad.json();
  expect(respCad.status(), JSON.stringify(cad)).toBe(201);

  if (entrarNaTurma) {
    const entrar = await ctx.post("/api/turmas/entrar", { data: { codigo_convite: codigoConvite } });
    expect([200, 201]).toContain(entrar.status());
  }
  return { ctx, email, nome, matricula, id: cad.usuario.id as number };
}

// Entrega a prova respondendo a primeira questao com a alternativa CORRETA (consulta o banco,
// permitido no teste): a nota fica previsivel (1 certa de N).
async function iniciarResponderEntregar(
  ctxAluno: APIRequestContext,
  provaId: number,
): Promise<{ tentativaId: number; nota: number }> {
  const respInit = await ctxAluno.post(`/api/provas/${provaId}/tentativas`);
  const init = await respInit.json();
  expect(respInit.status(), JSON.stringify(init)).toBe(201);
  const tentativaId = init.tentativa.id as number;
  const q1 = init.questoes[0] as { id: number };

  const correta = await prisma.alternativa.findFirstOrThrow({
    where: { questao_id: q1.id, correta: true },
  });
  const respPut = await ctxAluno.put(`/api/tentativas/${tentativaId}/respostas`, {
    data: { questao_id: q1.id, alternativa_id: correta.id },
  });
  expect(respPut.status()).toBe(200);

  const respEntregar = await ctxAluno.post(`/api/tentativas/${tentativaId}/entregar`);
  expect(respEntregar.status()).toBe(200);

  const noBanco = await prisma.tentativa.findUniqueOrThrow({ where: { id: tentativaId } });
  return { tentativaId, nota: Number(noBanco.nota) };
}

// ---------------------------------------------------------------------------
// Setup e limpeza
// ---------------------------------------------------------------------------

test.beforeAll(async ({ playwright }) => {
  const prof = await ctxProfessor(playwright);

  const materias = (await (await prof.get("/api/materias")).json()) as Array<{ id: number }>;
  expect(materias.length, "catalogo de materias do seed").toBeGreaterThan(0);

  const respTurma = await prof.post("/api/turmas", {
    data: { materia_id: materias[0].id, periodo: `R2-${Date.now()}` },
  });
  const criada = await respTurma.json();
  expect(respTurma.status(), JSON.stringify(criada)).toBe(201);
  turmaId = criada.turma.id as number;
  codigoConvite = criada.turma.codigo_convite as string;
  turmasCriadas.add(turmaId);

  const detalhe = await (await prof.get(`/api/turmas/${turmaId}`)).json();
  const cursoId = detalhe.turma.curso_id as number;
  const assuntos = (await (await prof.get(`/api/assuntos?curso_id=${cursoId}`)).json()) as Array<{
    id: number;
    qtd_questoes: number;
  }>;
  const comQuestoes = assuntos
    .filter((a) => a.qtd_questoes >= 3)
    .sort((a, b) => b.qtd_questoes - a.qtd_questoes);
  expect(comQuestoes.length, "assunto com ao menos 3 questoes no seed").toBeGreaterThan(0);
  assuntoId = comQuestoes[0].id;

  const reservado = assuntos.find((a) => a.id !== assuntoId && a.qtd_questoes >= 1);
  expect(reservado, "segundo assunto com questoes no seed").toBeTruthy();
  assuntoUI = reservado!.id;

  await prof.dispose();
});

test.afterAll(async () => {
  for (const provaId of provasCriadas) {
    const tentativas = await prisma.tentativa.findMany({
      where: { prova_id: provaId },
      select: { id: true },
    });
    const ids = tentativas.map((t) => t.id);
    if (ids.length > 0) {
      await prisma.resposta.deleteMany({ where: { tentativa_id: { in: ids } } });
      await prisma.tentativa.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.provaQuestao.deleteMany({ where: { prova_id: provaId } });
    await prisma.provaAssunto.deleteMany({ where: { prova_id: provaId } });
    await prisma.prova.deleteMany({ where: { id: provaId } });
  }
  for (const turma of turmasCriadas) {
    // provas criadas pela UI dentro da turma tambem saem daqui (rede de seguranca)
    const provas = await prisma.prova.findMany({ where: { turma_id: turma }, select: { id: true } });
    for (const p of provas) {
      const tentativas = await prisma.tentativa.findMany({
        where: { prova_id: p.id },
        select: { id: true },
      });
      const ids = tentativas.map((t) => t.id);
      if (ids.length > 0) {
        await prisma.resposta.deleteMany({ where: { tentativa_id: { in: ids } } });
        await prisma.tentativa.deleteMany({ where: { id: { in: ids } } });
      }
      await prisma.provaQuestao.deleteMany({ where: { prova_id: p.id } });
      await prisma.provaAssunto.deleteMany({ where: { prova_id: p.id } });
      await prisma.prova.deleteMany({ where: { id: p.id } });
    }
    await prisma.inscricao.deleteMany({ where: { turma_id: turma } });
    await prisma.material.deleteMany({ where: { turma_id: turma } });
    await prisma.turma.deleteMany({ where: { id: turma } });
  }
  for (const email of alunosCriados) {
    const u = await prisma.usuario.findUnique({ where: { email } });
    if (!u) continue;
    await prisma.inscricao.deleteMany({ where: { aluno_id: u.id } });
    const tentativas = await prisma.tentativa.findMany({
      where: { aluno_id: u.id },
      select: { id: true },
    });
    const ids = tentativas.map((t) => t.id);
    if (ids.length > 0) {
      await prisma.resposta.deleteMany({ where: { tentativa_id: { in: ids } } });
      await prisma.tentativa.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.aluno.deleteMany({ where: { usuario_id: u.id } });
    await prisma.usuario.deleteMany({ where: { id: u.id } });
  }
  for (const email of professoresCriados) {
    const u = await prisma.usuario.findUnique({ where: { email } });
    if (!u) continue;
    await prisma.professor.deleteMany({ where: { usuario_id: u.id } });
    await prisma.usuario.deleteMany({ where: { id: u.id } });
  }
  await prisma.$disconnect();
});

// ===========================================================================
// Item 5 · editar prova em rascunho
// ===========================================================================

test("professor edita titulo, prazo e tempo de uma prova em rascunho pela UI", async ({
  page,
  playwright,
}) => {
  const prova = await criarProva(playwright, { publicada: false, duracaoMin: 60 });

  await loginProfessor(page);
  await page.goto(`/professor/turmas/${turmaId}/provas/${prova.id}`);
  await expect(page.getByRole("heading", { name: prova.titulo })).toBeVisible();

  await page.getByRole("button", { name: "Editar" }).click();
  const dialogo = page.getByRole("dialog", { name: "Editar prova" });
  await expect(dialogo).toBeVisible();
  // o aviso de que as questoes nao mudam aqui faz parte do contrato da tela
  await expect(dialogo).toContainText("As questões não mudam aqui");

  const novoTitulo = `Prova R2 editada ${Date.now()}`;
  const novoPrazoLocal = paraDatetimeLocal(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000));
  await dialogo.getByLabel("Título").fill(novoTitulo);
  await dialogo.getByLabel("Prazo (data e hora)").fill(novoPrazoLocal);
  await dialogo.getByLabel("Tempo (min)").fill("90");
  await dialogo.getByRole("button", { name: "Salvar alterações" }).click();

  // a tela recarrega do servidor com os dados novos
  await expect(page.getByRole("heading", { name: novoTitulo })).toBeVisible();
  await expect(page.locator('[data-teste="resumo-prova"]')).toContainText("90 min");

  // e o banco confirma (autoridade no servidor)
  const noBanco = await prisma.prova.findUniqueOrThrow({ where: { id: prova.id } });
  expect(noBanco.titulo).toBe(novoTitulo);
  expect(noBanco.duracao_min).toBe(90);
  expect(noBanco.prazo.getTime()).toBe(new Date(novoPrazoLocal).getTime());
  expect(noBanco.status).toBe("rascunho");

  // as questoes NAO foram re-sorteadas pela edicao
  const questoes = await prisma.provaQuestao.count({ where: { prova_id: prova.id } });
  expect(questoes).toBe(3);
});

test("editar prova publicada da 409; prazo no passado e corpo vazio dao 400", async ({
  playwright,
}) => {
  const rascunho = await criarProva(playwright, { publicada: false });
  const publicada = await criarProva(playwright, { publicada: true });
  const prof = await ctxProfessor(playwright);

  const respPublicada = await prof.put(`/api/provas/${publicada.id}`, {
    data: { titulo: "nao deveria entrar" },
  });
  expect(respPublicada.status()).toBe(409);

  const respPassado = await prof.put(`/api/provas/${rascunho.id}`, {
    data: { prazo: new Date(Date.now() - 60 * 60 * 1000).toISOString() },
  });
  expect(respPassado.status()).toBe(400);

  const respVazio = await prof.put(`/api/provas/${rascunho.id}`, { data: {} });
  expect(respVazio.status()).toBe(400);

  // so o titulo: prazo e duracao ficam como estavam (edicao parcial)
  const respParcial = await prof.put(`/api/provas/${rascunho.id}`, { data: { titulo: "So o titulo" } });
  expect(respParcial.status()).toBe(200);
  const noBanco = await prisma.prova.findUniqueOrThrow({ where: { id: rascunho.id } });
  expect(noBanco.titulo).toBe("So o titulo");
  expect(noBanco.duracao_min).toBe(60);

  // professor nao-dono nao edita
  const outro = await professorAvulso(playwright);
  const respOutro = await outro.put(`/api/provas/${rascunho.id}`, { data: { titulo: "invasao" } });
  expect(respOutro.status()).toBe(403);

  await prof.dispose();
  await outro.dispose();
});

// ===========================================================================
// Item 6 · estender/reabrir prazo
// ===========================================================================

test("prazo estendido reabre a prova encerrada para quem ainda nao fez", async ({ playwright }) => {
  const prova = await criarProva(playwright, { publicada: true });
  const aluno = await alunoNovo(playwright, "Aluno sem tentativa");

  // TIME-TRAVEL: o prazo venceu e a prova foi marcada encerrada.
  await prisma.prova.update({
    where: { id: prova.id },
    data: { prazo: new Date(Date.now() - 60 * 60 * 1000), status: "encerrada" },
  });

  const bloqueado = await aluno.ctx.post(`/api/provas/${prova.id}/tentativas`);
  expect(bloqueado.status()).toBe(409);

  const prof = await ctxProfessor(playwright);
  const novoPrazo = emISO(3 * 24 * 60 * 60 * 1000);
  const respPatch = await prof.patch(`/api/provas/${prova.id}/prazo`, { data: { prazo: novoPrazo } });
  const patch = await respPatch.json();
  expect(respPatch.status(), JSON.stringify(patch)).toBe(200);
  // encerrada volta a publicada (reabertura) e o prazo novo vale
  expect(patch.status).toBe("publicada");
  expect(new Date(patch.prazo).getTime()).toBe(new Date(novoPrazo).getTime());

  const liberado = await aluno.ctx.post(`/api/provas/${prova.id}/tentativas`);
  expect(liberado.status()).toBe(201);

  await prof.dispose();
  await aluno.ctx.dispose();
});

test("prazo novo nao mexe em tentativa entregue e volta a bloquear o resultado", async ({
  playwright,
}) => {
  const prova = await criarProva(playwright, { publicada: true });
  const aluno = await alunoNovo(playwright, "Aluno que entregou");
  const { tentativaId, nota } = await iniciarResponderEntregar(aluno.ctx, prova.id);
  const entregaOriginal = (await prisma.tentativa.findUniqueOrThrow({ where: { id: tentativaId } }))
    .entregue_em;

  // prazo vence: o resultado libera pro aluno
  await prisma.prova.update({
    where: { id: prova.id },
    data: { prazo: new Date(Date.now() - 60 * 60 * 1000) },
  });
  const respLiberado = await aluno.ctx.get(`/api/tentativas/${tentativaId}/resultado`);
  expect(respLiberado.status()).toBe(200);

  // professora reabre: resultado volta a esperar o prazo novo
  const prof = await ctxProfessor(playwright);
  const respPatch = await prof.patch(`/api/provas/${prova.id}/prazo`, {
    data: { prazo: emISO(2 * 24 * 60 * 60 * 1000) },
  });
  expect(respPatch.status()).toBe(200);

  const respBloqueado = await aluno.ctx.get(`/api/tentativas/${tentativaId}/resultado`);
  expect(respBloqueado.status()).toBe(403);
  const respCorrecao = await aluno.ctx.get(`/api/tentativas/${tentativaId}/correcao`);
  expect(respCorrecao.status()).toBe(403);

  // a entrega continua entregue, com a MESMA nota e o mesmo horario
  const depois = await prisma.tentativa.findUniqueOrThrow({ where: { id: tentativaId } });
  expect(depois.status).toBe("entregue");
  expect(Number(depois.nota)).toBe(nota);
  expect(depois.entregue_em?.getTime()).toBe(entregaOriginal?.getTime());

  // e nao da pra refazer a prova reaberta
  const refazer = await aluno.ctx.post(`/api/provas/${prova.id}/tentativas`);
  expect(refazer.status()).toBe(409);

  await prof.dispose();
  await aluno.ctx.dispose();
});

test("alterar prazo: passado da 400, rascunho da 409 e nao-dono da 403", async ({ playwright }) => {
  const publicada = await criarProva(playwright, { publicada: true });
  const rascunho = await criarProva(playwright, { publicada: false });
  const prof = await ctxProfessor(playwright);

  const respPassado = await prof.patch(`/api/provas/${publicada.id}/prazo`, {
    data: { prazo: new Date(Date.now() - 60 * 1000).toISOString() },
  });
  expect(respPassado.status()).toBe(400);

  const respRascunho = await prof.patch(`/api/provas/${rascunho.id}/prazo`, {
    data: { prazo: emISO(24 * 60 * 60 * 1000) },
  });
  expect(respRascunho.status()).toBe(409);

  const outro = await professorAvulso(playwright);
  const respOutro = await outro.patch(`/api/provas/${publicada.id}/prazo`, {
    data: { prazo: emISO(24 * 60 * 60 * 1000) },
  });
  expect(respOutro.status()).toBe(403);

  await prof.dispose();
  await outro.dispose();
});

test("menu da prova publicada tem Alterar prazo, com o aviso do efeito", async ({
  page,
  playwright,
}) => {
  const prova = await criarProva(playwright, { publicada: true });

  await loginProfessor(page);
  await page.goto(`/professor/turmas/${turmaId}`);

  const card = page.locator("div.rounded-2xl", { hasText: prova.titulo }).first();
  await card.getByRole("button", { name: "Mais opcoes" }).click();
  await card.getByRole("menuitem", { name: "Alterar prazo" }).click();

  const dialogo = page.getByRole("dialog", { name: "Alterar prazo" });
  await expect(dialogo).toBeVisible();
  await expect(dialogo).toContainText("alunos que ainda não fizeram poderão fazer");
  await expect(dialogo).toContainText("notas já entregues não mudam");
  await expect(dialogo).toContainText("resultados só liberam no novo prazo");

  const novoPrazoLocal = paraDatetimeLocal(new Date(Date.now() + 5 * 24 * 60 * 60 * 1000));
  await dialogo.getByLabel("Novo prazo (data e hora)").fill(novoPrazoLocal);
  await dialogo.getByRole("button", { name: "Salvar prazo" }).click();
  await expect(dialogo).toBeHidden();

  const noBanco = await prisma.prova.findUniqueOrThrow({ where: { id: prova.id } });
  expect(noBanco.prazo.getTime()).toBe(new Date(novoPrazoLocal).getTime());
});

// ===========================================================================
// Item 10 · professor ve a prova corrigida de um aluno
// ===========================================================================

test("professor lista quem fez a prova e abre a correcao do aluno mesmo antes do prazo", async ({
  page,
  playwright,
}) => {
  // prazo bem no futuro: o aluno AINDA nao pode ver o gabarito, o professor pode.
  const prova = await criarProva(playwright, { publicada: true });
  const aluno = await alunoNovo(playwright, "Aluno corrigido");
  const { tentativaId, nota } = await iniciarResponderEntregar(aluno.ctx, prova.id);

  const prof = await ctxProfessor(playwright);
  const respLista = await prof.get(`/api/provas/${prova.id}/tentativas`);
  const lista = await respLista.json();
  expect(respLista.status(), JSON.stringify(lista)).toBe(200);
  expect(lista.tentativas).toHaveLength(1);
  expect(lista.tentativas[0]).toMatchObject({
    tentativa_id: tentativaId,
    aluno_nome: aluno.nome,
    matricula: aluno.matricula,
    status: "entregue",
    nota,
  });
  expect(lista.tentativas[0].entregue_em).not.toBeNull();

  // aluno: bloqueado antes do prazo. Professor dono: liberado.
  const respAluno = await aluno.ctx.get(`/api/tentativas/${tentativaId}/correcao`);
  expect(respAluno.status()).toBe(403);

  const respProf = await prof.get(`/api/tentativas/${tentativaId}/correcao`);
  const correcao = await respProf.json();
  expect(respProf.status(), JSON.stringify(correcao)).toBe(200);
  expect(correcao.questoes).toHaveLength(3);
  expect(correcao.aluno.nome).toBe(aluno.nome);
  expect(correcao.questoes[0].alternativas[0]).toHaveProperty("justificativa");

  // autoridade: aluno nao lista tentativas da prova; professor nao-dono nao ve a correcao.
  const respAlunoLista = await aluno.ctx.get(`/api/provas/${prova.id}/tentativas`);
  expect(respAlunoLista.status()).toBe(403);
  const outro = await professorAvulso(playwright);
  const respOutro = await outro.get(`/api/tentativas/${tentativaId}/correcao`);
  expect(respOutro.status()).toBe(403);

  // UI: dashboard da prova > seleciona o aluno > "ver prova corrigida" > banner do professor
  await loginProfessor(page);
  await page.goto(`/professor/estatisticas/provas/${prova.id}`);
  await page.getByLabel("Aluno:").selectOption({ label: aluno.nome });
  await page.getByRole("link", { name: "ver prova corrigida" }).first().click();
  await page.waitForURL(`**/professor/tentativas/${tentativaId}/correcao`);
  await expect(page.getByText("Visão do professor")).toBeVisible();
  await expect(page.getByText(`aluno ${aluno.nome}`)).toBeVisible();
  await expect(page.getByText("Resposta correta:")).toBeVisible();

  await prof.dispose();
  await outro.dispose();
  await aluno.ctx.dispose();
});

// ===========================================================================
// Item 7 · aluno que entra na turma DEPOIS da prova publicada
// ===========================================================================

test("aluno que entra na turma depois da prova publicada ve e faz a prova no prazo", async ({
  page,
  playwright,
}) => {
  // a prova e publicada ANTES de o aluno existir na turma
  const prova = await criarProva(playwright, { publicada: true });
  const aluno = await alunoNovo(playwright, "Aluno atrasado");

  const respTurma = await aluno.ctx.get(`/api/turmas/${turmaId}`);
  const detalhe = await respTurma.json();
  expect(respTurma.status()).toBe(200);
  const naLista = (detalhe.turma.provas as Array<{ id: number }>).some((p) => p.id === prova.id);
  expect(naLista, "prova publicada antes da inscricao aparece pro aluno").toBe(true);

  // e a UI mostra o botao de iniciar
  await login(page, aluno.email, SENHA_SEED, "aluno");
  await page.goto(`/aluno/turmas/${turmaId}`);
  const card = page.locator("div.rounded-2xl", { hasText: prova.titulo }).first();
  await expect(card.getByRole("button", { name: "Iniciar prova" })).toBeVisible();

  // e ele consegue iniciar de fato (dentro do prazo)
  const respIniciar = await aluno.ctx.post(`/api/provas/${prova.id}/tentativas`);
  expect(respIniciar.status()).toBe(201);

  await aluno.ctx.dispose();
});

// ===========================================================================
// Item 8 · prazo chega no meio da tentativa (min(prazo, duracao))
// ===========================================================================

test("prazo no meio da tentativa: termina_em = prazo e auto-entrega parcial", async ({
  playwright,
}) => {
  // duracao longa e prazo curto: quem manda no fim e o PRAZO.
  const prazoISO = emISO(3 * 60 * 1000);
  const prova = await criarProva(playwright, { publicada: true, duracaoMin: 60, prazoISO });
  const aluno = await alunoNovo(playwright, "Aluno pego pelo prazo");

  const respInit = await aluno.ctx.post(`/api/provas/${prova.id}/tentativas`);
  const init = await respInit.json();
  expect(respInit.status(), JSON.stringify(init)).toBe(201);
  const tentativaId = init.tentativa.id as number;
  // min(iniciada_em + 60min, prazo) = prazo
  expect(new Date(init.termina_em).getTime()).toBe(new Date(prazoISO).getTime());

  // responde SO 1 das 3 questoes (com a alternativa correta): entrega parcial previsivel
  const q1 = init.questoes[0] as { id: number };
  const correta = await prisma.alternativa.findFirstOrThrow({
    where: { questao_id: q1.id, correta: true },
  });
  const respPut = await aluno.ctx.put(`/api/tentativas/${tentativaId}/respostas`, {
    data: { questao_id: q1.id, alternativa_id: correta.id },
  });
  expect(respPut.status()).toBe(200);

  // TIME-TRAVEL: o prazo chega no meio da tentativa.
  const prazoVencido = new Date(Date.now() - 60 * 1000);
  await prisma.prova.update({ where: { id: prova.id }, data: { prazo: prazoVencido } });

  const respEstado = await aluno.ctx.get(`/api/tentativas/${tentativaId}`);
  const estado = await respEstado.json();
  expect(respEstado.status()).toBe(200);
  expect(estado.tentativa.status).toBe("entregue");
  expect(estado.tempo_restante_s).toBe(0);
  expect(new Date(estado.termina_em).getTime()).toBe(prazoVencido.getTime());

  // auto-entrega no horario do PRAZO (nao no de agora) e nota parcial (1 certa de 3)
  const noBanco = await prisma.tentativa.findUniqueOrThrow({ where: { id: tentativaId } });
  expect(noBanco.status).toBe("entregue");
  expect(noBanco.entregue_em?.getTime()).toBe(prazoVencido.getTime());
  expect(Number(noBanco.nota)).toBeCloseTo(33.33, 2);

  // depois de entregue, nao grava mais resposta
  const respTarde = await aluno.ctx.put(`/api/tentativas/${tentativaId}/respostas`, {
    data: { questao_id: q1.id, alternativa_id: correta.id },
  });
  expect(respTarde.status()).toBe(409);

  await aluno.ctx.dispose();
});

// ===========================================================================
// Item 9 · fuso horario (contexto fixado em America/Manaus, UTC-4)
// ===========================================================================

test.describe("fuso horario do prazo", () => {
  test.use({ timezoneId: "America/Manaus", locale: "pt-BR" });

  test("prazo digitado em hora local vira UTC no banco e volta em hora local na tela", async ({
    page,
  }) => {
    await loginProfessor(page);
    await page.goto(`/professor/turmas/${turmaId}`);

    // 14/03/2027 23:00 em Manaus (UTC-4) = 15/03/2027 03:00 UTC.
    const LOCAL = "2027-03-14T23:00";
    const UTC_ESPERADO = "2027-03-15T03:00:00.000Z";
    const titulo = `Prova fuso ${Date.now()}`;

    await page.getByRole("button", { name: "Criar prova" }).click();
    const modal = page.getByRole("dialog", { name: "Criar prova" });
    await modal.getByLabel("Título").fill(titulo);
    await modal.getByLabel("Prazo (data e hora)").fill(LOCAL);
    await modal.getByLabel("Tempo (min)").fill("30");
    await modal.getByLabel("Adicionar assunto").selectOption(String(assuntoUI));
    await modal.getByRole("button", { name: "Gerar prova" }).click();

    await page.waitForURL(/\/professor\/turmas\/\d+\/provas\/\d+$/);
    const provaId = Number(page.url().split("/").pop());
    provasCriadas.add(provaId);

    // gravado em UTC, pelo INSTANTE (nao pela string local)
    const noBanco = await prisma.prova.findUniqueOrThrow({ where: { id: provaId } });
    expect(noBanco.prazo.toISOString()).toBe(UTC_ESPERADO);

    // exibido no fuso local de quem le
    await expect(page.locator('[data-teste="resumo-prova"]')).toContainText(/14\/03\/2027,? 23:00/);

    // e o formulario de edicao volta com a MESMA hora local (round-trip sem deriva)
    await page.getByRole("button", { name: "Editar" }).click();
    const edicao = page.getByRole("dialog", { name: "Editar prova" });
    await expect(edicao.getByLabel("Prazo (data e hora)")).toHaveValue(LOCAL);
  });

  test("comparacao de prazo e por instante, nao pela hora local", async ({ playwright }) => {
    const prova = await criarProva(playwright, { publicada: true });
    const prof = await ctxProfessor(playwright);

    // 1 minuto no passado em UTC: recusado mesmo com a hora local parecendo "hoje ainda".
    const respPassado = await prof.patch(`/api/provas/${prova.id}/prazo`, {
      data: { prazo: new Date(Date.now() - 60 * 1000).toISOString() },
    });
    expect(respPassado.status()).toBe(400);

    // 1 minuto no futuro em UTC: aceito.
    const futuro = emISO(60 * 1000);
    const respFuturo = await prof.patch(`/api/provas/${prova.id}/prazo`, { data: { prazo: futuro } });
    expect(respFuturo.status()).toBe(200);
    const noBanco = await prisma.prova.findUniqueOrThrow({ where: { id: prova.id } });
    expect(noBanco.prazo.toISOString()).toBe(new Date(futuro).toISOString());

    await prof.dispose();
  });
});
