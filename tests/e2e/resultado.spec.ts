import { test, expect, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { SENHA_SEED } from "./helpers";

// E2E da Etapa 7 · resultado + correcao (SO POS-PRAZO) + historico do aluno, ponta a ponta.
// AUTORIDADE NO SERVIDOR: nada de nota/gabarito antes de prova.prazo, mesmo entregue.
// Setup: o professor cria uma prova publicada com prazo FUTURO curto na turma seed (8KQ2ZP);
// a aluna faz e entrega respondendo com acertos e erros CONHECIDOS via API (o teste sabe o
// gabarito pelo preview do professor). Casos:
//  (1) resultado antes do prazo da 403 e a UI mostra "aguardando";
//  (2) time-travel do prazo (prova.prazo pro passado) -> resultado abre com nota/certas/erradas
//      e erros_por_assunto ordenado desc;
//  (3) correcao mostra todas as alternativas com justificativa, a correta verde e a marcada
//      errada com "Sua resposta"; sidebar mostra check/X por questao;
//  (4) historico lista a turma e a prova com nota, navega ate o resultado;
//  (5) outro aluno recebe 403 no resultado alheio.
// afterAll: limpeza cirurgica das provas/tentativas/respostas e alunas criadas aqui.

const DB_URL =
  process.env.DATABASE_URL ??
  "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";
const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });

const CODIGO_CONVITE = "8KQ2ZP";
const provasCriadas = new Set<number>();
const alunasCriadas = new Set<string>();

// prazo futuro curto (o teste move pro passado quando quer liberar o resultado).
function prazoFuturoISO(minutosFrente = 60): string {
  return new Date(Date.now() + minutosFrente * 60 * 1000).toISOString();
}

type AlternativaPreview = { id: number; ordem: number; correta: boolean };
type QuestaoPreview = { id: number; ordem: number; assunto: string; alternativas: AlternativaPreview[] };

// Contexto autenticado como professor: id da turma seed e assuntos do curso.
async function contextoProfessor(req: APIRequestContext) {
  const rt = await req.get("/api/turmas");
  const turmas = (await rt.json()) as Array<{ id: number; materia: { codigo: string } }>;
  const turma = turmas.find((t) => t.materia.codigo === "TEC-301") ?? turmas[0];
  const ra = await req.get("/api/assuntos?curso_id=1");
  const assuntos = (await ra.json()) as Array<{ id: number; nome: string; qtd_questoes: number }>;
  return { turmaId: turma.id, assuntos };
}

// Cria uma prova publicada (3 questoes de UM assunto, permitir_repetidas p/ nao esgotar o pool),
// devolve provaId, turmaId e o preview COM gabarito (para o teste montar respostas conhecidas).
async function criarProvaComGabarito(
  playwright: any,
  totalQuestoes = 3,
  prazoISO = prazoFuturoISO(),
): Promise<{ provaId: number; turmaId: number; questoes: QuestaoPreview[] }> {
  const ctx = await playwright.request.newContext({ baseURL: "http://localhost:3100" });
  await ctx.post("/api/auth/login", { data: { identificador: "prof@uea.edu.br", senha: SENHA_SEED } });
  const { turmaId, assuntos } = await contextoProfessor(ctx);
  const assunto = assuntos.find((a) => a.qtd_questoes >= totalQuestoes) ?? assuntos[0];

  const respCriar = await ctx.post("/api/provas", {
    data: {
      turma_id: turmaId,
      titulo: `Prova Etapa7 ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      prazo: prazoISO,
      duracao_min: 60,
      total_questoes: totalQuestoes,
      permitir_repetidas: true,
      // R3 · o seed passou a ter discursiva no banco; este spec exercita alternativa marcada.
      incluir_discursivas: false,
      assuntos: [{ assunto_id: assunto.id, quantidade: totalQuestoes }],
    },
  });
  const criada = await respCriar.json();
  expect(respCriar.status(), JSON.stringify(criada)).toBe(201);
  const provaId = criada.id as number;
  provasCriadas.add(provaId);
  const questoes = criada.questoes as QuestaoPreview[];

  const respPub = await ctx.post(`/api/provas/${provaId}/publicar`);
  expect(respPub.status()).toBe(200);

  await ctx.dispose();
  return { provaId, turmaId, questoes };
}

// Cadastra uma aluna nova, inscreve na turma seed e devolve o contexto autenticado + email.
async function alunaInscrita(playwright: any): Promise<{ ctx: APIRequestContext; email: string }> {
  const email = `aluna-e7-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@uea.edu.br`;
  const matricula = `E7${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(0, 15);
  alunasCriadas.add(email);

  const ctx = await playwright.request.newContext({ baseURL: "http://localhost:3100" });
  const ofertas = (await (await ctx.get("/api/cursos/ofertas")).json()) as Array<{ id: number }>;
  const respCad = await ctx.post("/api/auth/cadastro", {
    data: {
      tipo: "aluno",
      nome: "Aluna Etapa7",
      email,
      senha: SENHA_SEED,
      matricula,
      curso_oferta_id: ofertas[0].id,
    },
  });
  expect(respCad.status(), await respCad.text()).toBe(201);
  const respEntrar = await ctx.post("/api/turmas/entrar", { data: { codigo_convite: CODIGO_CONVITE } });
  // entrar cria inscricao nova -> 201 (idempotente para ja inscrito, mas aluna e recem-criada).
  expect([200, 201]).toContain(respEntrar.status());
  return { ctx, email };
}

// Faz a aluna INICIAR, responder (q1 CERTA, demais ERRADAS quando possivel) e ENTREGAR.
// Usa o gabarito do preview do professor. Devolve o tentativaId e o esperado (certas/erradas).
async function fazerEEntregar(
  ctx: APIRequestContext,
  provaId: number,
  gabarito: QuestaoPreview[],
): Promise<{ tentativaId: number; certas: number; erradas: number }> {
  const respInit = await ctx.post(`/api/provas/${provaId}/tentativas`);
  const init = await respInit.json();
  expect(respInit.status(), JSON.stringify(init)).toBe(201);
  const tentativaId = init.tentativa.id as number;
  // as questoes vem na MESMA ordem no init e no gabarito (ordem da prova).
  const questoesAluno = init.questoes as Array<{ id: number; ordem: number; alternativas: Array<{ id: number; ordem: number }> }>;

  let certas = 0;
  let erradas = 0;
  for (let i = 0; i < questoesAluno.length; i++) {
    const qa = questoesAluno[i];
    const gab = gabarito.find((g) => g.id === qa.id)!;
    const correta = gab.alternativas.find((a) => a.correta)!;
    const errada = gab.alternativas.find((a) => !a.correta)!;
    // q1 responde certo; as demais respondem errado (garante erradas > 0 e certas > 0).
    const escolher = i === 0 ? correta : errada;
    // mapeia o id da alternativa do gabarito para o id na visao do aluno pela ORDEM.
    const altAluno = qa.alternativas.find((a) => a.ordem === escolher.ordem)!;
    const resp = await ctx.put(`/api/tentativas/${tentativaId}/respostas`, {
      data: { questao_id: qa.id, alternativa_id: altAluno.id },
    });
    expect(resp.status()).toBe(200);
    if (i === 0) certas += 1;
    else erradas += 1;
  }

  const respEntregar = await ctx.post(`/api/tentativas/${tentativaId}/entregar`);
  expect(respEntregar.status()).toBe(200);
  return { tentativaId, certas, erradas };
}

// move o prazo da prova para o passado (libera resultado/gabarito · autoridade do servidor).
async function liberarPrazo(provaId: number) {
  await prisma.prova.update({
    where: { id: provaId },
    data: { prazo: new Date(Date.now() - 60 * 60 * 1000) },
  });
}

test.afterAll(async () => {
  for (const provaId of provasCriadas) {
    const tentativas = await prisma.tentativa.findMany({ where: { prova_id: provaId }, select: { id: true } });
    const ids = tentativas.map((t) => t.id);
    if (ids.length > 0) {
      await prisma.resposta.deleteMany({ where: { tentativa_id: { in: ids } } });
      await prisma.tentativa.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.provaQuestao.deleteMany({ where: { prova_id: provaId } });
    await prisma.provaAssunto.deleteMany({ where: { prova_id: provaId } });
    await prisma.prova.deleteMany({ where: { id: provaId } });
  }
  for (const email of alunasCriadas) {
    const u = await prisma.usuario.findUnique({ where: { email } });
    if (!u) continue;
    await prisma.inscricao.deleteMany({ where: { aluno_id: u.id } });
    const tentativas = await prisma.tentativa.findMany({ where: { aluno_id: u.id }, select: { id: true } });
    const tids = tentativas.map((t) => t.id);
    if (tids.length > 0) {
      await prisma.resposta.deleteMany({ where: { tentativa_id: { in: tids } } });
      await prisma.tentativa.deleteMany({ where: { id: { in: tids } } });
    }
    await prisma.aluno.deleteMany({ where: { usuario_id: u.id } });
    await prisma.usuario.deleteMany({ where: { id: u.id } });
  }
  await prisma.$disconnect();
});

// --- (1) resultado antes do prazo: 403 na API e "aguardando" na UI ---
test("resultado antes do prazo da 403 e a UI mostra aguardando", async ({ page, playwright }) => {
  const { provaId, questoes } = await criarProvaComGabarito(playwright, 3);
  const { ctx, email } = await alunaInscrita(playwright);
  const { tentativaId } = await fazerEEntregar(ctx, provaId, questoes);

  // API: resultado e correcao dao 403 antes do prazo (mesmo entregue).
  const respResult = await ctx.get(`/api/tentativas/${tentativaId}/resultado`);
  expect(respResult.status()).toBe(403);
  const respCorr = await ctx.get(`/api/tentativas/${tentativaId}/correcao`);
  expect(respCorr.status()).toBe(403);
  await ctx.dispose();

  // UI: faz login como essa aluna e abre o resultado -> tela "Aguardando resultado".
  await login(page, email);
  await page.goto(`/aluno/resultados/${tentativaId}`);
  await expect(page.getByRole("heading", { name: "Aguardando resultado" })).toBeVisible();
  await expect(page.getByText(/liberam após o prazo/)).toBeVisible();
});

// --- (2) pos-prazo: resultado abre com nota/certas/erradas e erros_por_assunto ordenado ---
test("pos-prazo: resultado mostra nota, certas/erradas e erros por assunto", async ({ page, playwright }) => {
  const { provaId, questoes: gab } = await criarProvaComGabarito(playwright, 3);
  const { ctx, email } = await alunaInscrita(playwright);
  const { tentativaId, certas, erradas } = await fazerEEntregar(ctx, provaId, gab);
  await liberarPrazo(provaId);

  // API: resultado libera com os agregados corretos.
  const resp = await ctx.get(`/api/tentativas/${tentativaId}/resultado`);
  expect(resp.status()).toBe(200);
  const r = await resp.json();
  expect(r.certas).toBe(certas);
  expect(r.erradas).toBe(erradas);
  expect(typeof r.nota).toBe("number");
  // erros_por_assunto ordenado desc por pct_erro.
  const pcts = (r.erros_por_assunto as Array<{ pct_erro: number }>).map((e) => e.pct_erro);
  const ordenado = [...pcts].sort((a, b) => b - a);
  expect(pcts).toEqual(ordenado);
  await ctx.dispose();

  // UI: abre o resultado e ve "Sua nota", % e "Erros por assunto".
  await login(page, email);
  await page.goto(`/aluno/resultados/${tentativaId}`);
  await expect(page.getByRole("heading", { name: "Sua nota" })).toBeVisible();
  await expect(page.getByText(`Certas · ${certas}`)).toBeVisible();
  await expect(page.getByText(`Erradas · ${erradas}`)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Erros por assunto" })).toBeVisible();
});

// --- (3) correcao: alternativas com justificativa, correta verde, marcada errada "Sua resposta" ---
test("correcao mostra alternativas com justificativa e sidebar com check/X", async ({ page, playwright }) => {
  const { provaId, questoes: gab } = await criarProvaComGabarito(playwright, 3);
  const { ctx, email } = await alunaInscrita(playwright);
  const { tentativaId } = await fazerEEntregar(ctx, provaId, gab);
  await liberarPrazo(provaId);
  await ctx.dispose();

  await login(page, email);
  await page.goto(`/aluno/resultados/${tentativaId}/correcao`);

  // chip "Resposta correta: X"
  await expect(page.getByText(/Resposta correta:/)).toBeVisible();
  // pelo menos uma alternativa marcada como "Correta" e a justificativa ("Por que:")
  await expect(page.getByText("Correta").first()).toBeVisible();
  await expect(page.getByText(/Por que:/).first()).toBeVisible();
  // a questao 1 foi respondida CERTA -> item 1 da sidebar acertou (aria-label)
  await expect(page.getByRole("button", { name: /Questão 1, acertou/ })).toBeVisible();
  // ha ao menos uma questao errada -> algum item da sidebar com "errou"
  await expect(page.getByRole("button", { name: /errou/ }).first()).toBeVisible();

  // navega para a questao 2 (errada) e ve a tag "Sua resposta" na alternativa marcada errada.
  await page.getByRole("button", { name: /Questão 2, errou/ }).click();
  await expect(page.getByText("Sua resposta")).toBeVisible();
});

// --- (4) historico lista a turma e a prova com nota, e navega ate o resultado ---
test("historico lista a turma e a prova com nota e navega ao resultado", async ({ page, playwright }) => {
  const { provaId, turmaId, questoes: gab } = await criarProvaComGabarito(playwright, 3);
  const { ctx, email } = await alunaInscrita(playwright);
  const { tentativaId } = await fazerEEntregar(ctx, provaId, gab);
  await liberarPrazo(provaId);

  // API do historico: a turma aparece com a prova e nota nao-nula (pos-prazo).
  const respH = await ctx.get("/api/historico");
  expect(respH.status()).toBe(200);
  const historico = (await respH.json()) as Array<{
    turma: { id: number };
    provas: Array<{ tentativa_id: number; nota: number | null }>;
  }>;
  const grupo = historico.find((g) => g.turma.id === turmaId)!;
  expect(grupo).toBeTruthy();
  const provaHist = grupo.provas.find((p) => p.tentativa_id === tentativaId)!;
  expect(provaHist).toBeTruthy();
  expect(provaHist.nota).not.toBeNull();
  await ctx.dispose();

  // UI: historico -> turma -> ver resultado.
  await login(page, email);
  await page.goto("/aluno/historico");
  await page.getByText("Engenharia de Software").first().click();
  await page.waitForURL(new RegExp(`/aluno/historico/${turmaId}$`));
  await page.getByRole("button", { name: "Ver resultado" }).first().click();
  await page.waitForURL(new RegExp(`/aluno/resultados/${tentativaId}$`));
  await expect(page.getByRole("heading", { name: "Sua nota" })).toBeVisible();
});

// --- (5) outro aluno recebe 403 no resultado alheio ---
test("outro aluno recebe 403 no resultado alheio", async ({ playwright }) => {
  const { provaId, questoes: gab } = await criarProvaComGabarito(playwright, 3);
  const dono = await alunaInscrita(playwright);
  const { tentativaId } = await fazerEEntregar(dono.ctx, provaId, gab);
  await liberarPrazo(provaId);
  await dono.ctx.dispose();

  // outra aluna inscrita tenta ler o resultado da tentativa da dona: 403 (nao e o dono).
  const outra = await alunaInscrita(playwright);
  const respResult = await outra.ctx.get(`/api/tentativas/${tentativaId}/resultado`);
  expect(respResult.status()).toBe(403);
  const respCorr = await outra.ctx.get(`/api/tentativas/${tentativaId}/correcao`);
  expect(respCorr.status()).toBe(403);
  const respHist = await outra.ctx.get(`/api/tentativas/${tentativaId}`); // estado alheio tambem
  expect(respHist.status()).toBe(403);
  await outra.ctx.dispose();
});

// Login pela UI usando a aluna de teste (email unico), sem depender do helper de aluna seed.
async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Matrícula ou e-mail institucional").fill(email);
  await page.getByLabel("Senha").fill(SENHA_SEED);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL("**/aluno");
}
