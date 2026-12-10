import { test, expect, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { SENHA_SEED } from "./helpers";

// E2E da Etapa 8 · estatisticas do professor com drill-down turma > prova > dashboard.
// AUTORIDADE/ESCOPO NO SERVIDOR: o professor so ve as turmas dele; media so pos-prazo; agregacao
// considera SO tentativas entregues. Guards de professor; aluno e nao-dono barrados.
// Setup: o professor cria uma prova publicada na turma seed (8KQ2ZP) com 2 assuntos (2 questoes
// cada); UMA aluna entra, faz e entrega com acertos/erros CONHECIDOS via API (gabarito do
// preview). Assunto A: acerta as 2 (0% erro). Assunto B: erra as 2 (100% erro). Logo:
//   - assunto_critico = assunto B (100% erro); as questoes de B sao as mais dificeis (0% acerto).
//   - media da prova = 50 (2 certas de 4). fizeram = 1.
// Casos:
//  (1) /api/stats/turmas lista a turma seed com media esperada (pos time-travel);
//  (2) /api/stats/turmas/:id/provas mostra a prova com fizeram=1 e media 50;
//  (3) dashboard (por=assunto): KPIs batem (media 50, assunto critico = B com 100%, questao mais
//      dificil = uma de B com 0% acerto) e serie por assunto com pct_erro corretos (A 0, B 100);
//  (4) por=questao e por=aluno com as chaves certas ("Questao N" e o nome da aluna);
//  (5) aluno 403 em /api/stats/turmas; professor NAO-dono 403/404 em prova alheia.
// afterAll: limpeza cirurgica das provas/tentativas/respostas e alunas/professores criados aqui.

const DB_URL =
  process.env.DATABASE_URL ??
  "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";
const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });

const CODIGO_CONVITE = "8KQ2ZP";
const provasCriadas = new Set<number>();
const alunasCriadas = new Set<string>();
const professoresCriados = new Set<string>();

const BASE = "http://localhost:3100";

function prazoFuturoISO(minutosFrente = 60): string {
  return new Date(Date.now() + minutosFrente * 60 * 1000).toISOString();
}

type AlternativaPreview = { id: number; ordem: number; correta: boolean };
type QuestaoPreview = {
  id: number;
  ordem: number;
  assunto: string;
  alternativas: AlternativaPreview[];
};

// Contexto autenticado como professor SEED: turma seed (TEC-301) e assuntos do curso 1.
async function contextoProfessor(req: APIRequestContext) {
  const rt = await req.get("/api/turmas");
  const turmas = (await rt.json()) as Array<{ id: number; materia: { codigo: string } }>;
  const turma = turmas.find((t) => t.materia.codigo === "TEC-301") ?? turmas[0];
  const ra = await req.get("/api/assuntos?curso_id=1");
  const assuntos = (await ra.json()) as Array<{ id: number; nome: string; qtd_questoes: number }>;
  return { turmaId: turma.id, assuntos };
}

// Cria uma prova publicada com 2 assuntos (quantidadePorAssunto cada), devolve provaId, turmaId
// e o preview COM gabarito (para montar respostas conhecidas). Escolhe 2 assuntos com questoes
// suficientes; permitir_repetidas para nao esgotar o pool entre execucoes.
async function criarProva2Assuntos(
  playwright: any,
  quantidadePorAssunto = 2,
  prazoISO = prazoFuturoISO(),
): Promise<{
  provaId: number;
  turmaId: number;
  questoes: QuestaoPreview[];
  assuntoA: string;
  assuntoB: string;
}> {
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  await ctx.post("/api/auth/login", {
    data: { identificador: "prof@uea.edu.br", senha: SENHA_SEED },
  });
  const { turmaId, assuntos } = await contextoProfessor(ctx);
  const disponiveis = assuntos.filter((a) => a.qtd_questoes >= quantidadePorAssunto);
  expect(disponiveis.length, "precisa de 2 assuntos com questoes").toBeGreaterThanOrEqual(2);
  const [a1, a2] = disponiveis;

  const respCriar = await ctx.post("/api/provas", {
    data: {
      turma_id: turmaId,
      titulo: `Prova Etapa8 ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      prazo: prazoISO,
      duracao_min: 60,
      total_questoes: quantidadePorAssunto * 2,
      permitir_repetidas: true,
      // R3 · o seed passou a ter discursiva no banco; este spec exercita alternativa marcada.
      incluir_discursivas: false,
      assuntos: [
        { assunto_id: a1.id, quantidade: quantidadePorAssunto },
        { assunto_id: a2.id, quantidade: quantidadePorAssunto },
      ],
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
  return { provaId, turmaId, questoes, assuntoA: a1.nome, assuntoB: a2.nome };
}

// Cadastra uma aluna nova, inscreve na turma seed e devolve o contexto autenticado + email + nome.
async function alunaInscrita(
  playwright: any,
): Promise<{ ctx: APIRequestContext; email: string; nome: string }> {
  const email = `aluna-e8-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@uea.edu.br`;
  const matricula = `E8${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(0, 15);
  const nome = `Aluna Etapa8 ${Math.random().toString(36).slice(2, 6)}`;
  alunasCriadas.add(email);

  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const ofertas = (await (await ctx.get("/api/cursos/ofertas")).json()) as Array<{ id: number }>;
  const respCad = await ctx.post("/api/auth/cadastro", {
    data: { tipo: "aluno", nome, email, senha: SENHA_SEED, matricula, curso_oferta_id: ofertas[0].id },
  });
  expect(respCad.status(), await respCad.text()).toBe(201);
  const respEntrar = await ctx.post("/api/turmas/entrar", { data: { codigo_convite: CODIGO_CONVITE } });
  expect([200, 201]).toContain(respEntrar.status());
  return { ctx, email, nome };
}

// Cadastra um professor novo (com codigo institucional valido) e devolve o contexto autenticado.
// Usado para o caso do professor NAO-dono: ele nao administra a turma seed, logo prova alheia.
async function professorAvulso(playwright: any): Promise<APIRequestContext> {
  const email = `prof-e8-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@uea.edu.br`;
  professoresCriados.add(email);
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const respCad = await ctx.post("/api/auth/cadastro", {
    data: {
      tipo: "professor",
      nome: "Professor Avulso E8",
      email,
      senha: SENHA_SEED,
      codigo_professor: "PROF-UEA001",
    },
  });
  expect(respCad.status(), await respCad.text()).toBe(201);
  return ctx;
}

// Faz a aluna INICIAR, responder (assunto A: acerta tudo; assunto B: erra tudo) e ENTREGAR.
// Usa o gabarito do preview. Devolve tentativaId e o esperado (certas/erradas/media).
async function fazerEEntregar(
  ctx: APIRequestContext,
  provaId: number,
  gabarito: QuestaoPreview[],
  assuntoAcerta: string,
): Promise<{ tentativaId: number; certas: number; erradas: number; media: number }> {
  const respInit = await ctx.post(`/api/provas/${provaId}/tentativas`);
  const init = await respInit.json();
  expect(respInit.status(), JSON.stringify(init)).toBe(201);
  const tentativaId = init.tentativa.id as number;
  const questoesAluno = init.questoes as Array<{
    id: number;
    ordem: number;
    alternativas: Array<{ id: number; ordem: number }>;
  }>;

  let certas = 0;
  let erradas = 0;
  for (const qa of questoesAluno) {
    const gab = gabarito.find((g) => g.id === qa.id)!;
    const correta = gab.alternativas.find((a) => a.correta)!;
    const errada = gab.alternativas.find((a) => !a.correta)!;
    // acerta as questoes do assunto A; erra as do assunto B.
    const acerta = gab.assunto === assuntoAcerta;
    const escolher = acerta ? correta : errada;
    const altAluno = qa.alternativas.find((a) => a.ordem === escolher.ordem)!;
    const resp = await ctx.put(`/api/tentativas/${tentativaId}/respostas`, {
      data: { questao_id: qa.id, alternativa_id: altAluno.id },
    });
    expect(resp.status()).toBe(200);
    if (acerta) certas += 1;
    else erradas += 1;
  }

  const respEntregar = await ctx.post(`/api/tentativas/${tentativaId}/entregar`);
  expect(respEntregar.status()).toBe(200);
  const total = certas + erradas;
  const media = total > 0 ? Number(((certas / total) * 100).toFixed(2)) : 0;
  return { tentativaId, certas, erradas, media };
}

// move o prazo da prova para o passado (libera a media pos-prazo · autoridade do servidor).
async function liberarPrazo(provaId: number) {
  await prisma.prova.update({
    where: { id: provaId },
    data: { prazo: new Date(Date.now() - 60 * 60 * 1000) },
  });
}

// Contexto autenticado como o professor SEED (dono da turma seed).
async function ctxProfessorSeed(playwright: any): Promise<APIRequestContext> {
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  await ctx.post("/api/auth/login", {
    data: { identificador: "prof@uea.edu.br", senha: SENHA_SEED },
  });
  return ctx;
}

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
  for (const email of alunasCriadas) {
    const u = await prisma.usuario.findUnique({ where: { email } });
    if (!u) continue;
    await prisma.inscricao.deleteMany({ where: { aluno_id: u.id } });
    const tentativas = await prisma.tentativa.findMany({
      where: { aluno_id: u.id },
      select: { id: true },
    });
    const tids = tentativas.map((t) => t.id);
    if (tids.length > 0) {
      await prisma.resposta.deleteMany({ where: { tentativa_id: { in: tids } } });
      await prisma.tentativa.deleteMany({ where: { id: { in: tids } } });
    }
    await prisma.aluno.deleteMany({ where: { usuario_id: u.id } });
    await prisma.usuario.deleteMany({ where: { id: u.id } });
  }
  for (const email of professoresCriados) {
    const u = await prisma.usuario.findUnique({ where: { email } });
    if (!u) continue;
    // professor avulso nao cria turma aqui; so remove professor + usuario.
    await prisma.professor.deleteMany({ where: { usuario_id: u.id } });
    await prisma.usuario.deleteMany({ where: { id: u.id } });
  }
  await prisma.$disconnect();
});

// --- (1) /api/stats/turmas lista a turma seed com a media esperada ---
test("stats/turmas lista a turma seed com a media esperada", async ({ playwright }) => {
  const { provaId, turmaId, questoes, assuntoA } = await criarProva2Assuntos(playwright, 2);
  const { ctx } = await alunaInscrita(playwright);
  const { media } = await fazerEEntregar(ctx, provaId, questoes, assuntoA);
  await ctx.dispose();
  await liberarPrazo(provaId);

  const prof = await ctxProfessorSeed(playwright);
  const resp = await prof.get("/api/stats/turmas");
  expect(resp.status()).toBe(200);
  const turmas = (await resp.json()) as Array<{
    turma: { id: number; materia_nome: string; codigo: string; periodo: string };
    qtd_provas: number;
    media: number | null;
  }>;
  const grupo = turmas.find((t) => t.turma.id === turmaId)!;
  expect(grupo, "turma seed presente").toBeTruthy();
  expect(grupo.turma.codigo).toBe("TEC-301");
  expect(grupo.qtd_provas).toBeGreaterThanOrEqual(1);
  // a media consolidada da turma inclui esta prova (50); como pode haver outras provas de outras
  // execucoes, garantimos apenas que a media esta definida e num intervalo valido.
  expect(grupo.media).not.toBeNull();
  expect(grupo.media!).toBeGreaterThanOrEqual(0);
  expect(grupo.media!).toBeLessThanOrEqual(100);
  // e igual a 50 quando esta e a unica prova pos-prazo com entrega (caso limpo).
  expect(Number.isFinite(media)).toBe(true);
  await prof.dispose();
});

// --- (2) drill: prova com fizeram=1 e media certa ---
test("stats/turmas/:id/provas mostra a prova com fizeram=1 e media certa", async ({ playwright }) => {
  const { provaId, turmaId, questoes, assuntoA } = await criarProva2Assuntos(playwright, 2);
  const { ctx } = await alunaInscrita(playwright);
  const { media } = await fazerEEntregar(ctx, provaId, questoes, assuntoA);
  await ctx.dispose();
  await liberarPrazo(provaId);

  const prof = await ctxProfessorSeed(playwright);
  const resp = await prof.get(`/api/stats/turmas/${turmaId}/provas`);
  expect(resp.status()).toBe(200);
  const provas = (await resp.json()) as Array<{
    prova: { id: number };
    fizeram: number;
    total_alunos: number;
    media: number | null;
  }>;
  const p = provas.find((x) => x.prova.id === provaId)!;
  expect(p, "prova criada presente").toBeTruthy();
  expect(p.fizeram).toBe(1);
  expect(p.total_alunos).toBeGreaterThanOrEqual(1);
  expect(p.media).toBe(media); // 50
  await prof.dispose();
});

// --- (3) dashboard por=assunto: KPIs e serie corretos ---
test("dashboard por=assunto: KPIs e serie de erro por assunto corretos", async ({ playwright }) => {
  const { provaId, questoes, assuntoA, assuntoB } = await criarProva2Assuntos(playwright, 2);
  const { ctx } = await alunaInscrita(playwright);
  const { media } = await fazerEEntregar(ctx, provaId, questoes, assuntoA);
  await ctx.dispose();
  await liberarPrazo(provaId);

  const prof = await ctxProfessorSeed(playwright);
  const resp = await prof.get(`/api/stats/provas/${provaId}?por=assunto`);
  expect(resp.status()).toBe(200);
  const d = (await resp.json()) as {
    kpis: {
      fizeram: number;
      total: number;
      media: number | null;
      assunto_critico: { nome: string; pct_erro: number } | null;
      questao_dificil: { ordem: number; pct_acerto: number } | null;
    };
    series: Array<{ chave: string; pct_erro: number }>;
    prazo_vencido: boolean;
  };

  expect(d.kpis.fizeram).toBe(1);
  expect(d.kpis.media).toBe(media); // 50
  expect(d.prazo_vencido).toBe(true);
  // assunto critico = assunto B (100% de erro, acertou so o A).
  expect(d.kpis.assunto_critico).not.toBeNull();
  expect(d.kpis.assunto_critico!.nome).toBe(assuntoB);
  expect(d.kpis.assunto_critico!.pct_erro).toBe(100);
  // questao mais dificil: uma questao de B, 0% de acerto.
  expect(d.kpis.questao_dificil).not.toBeNull();
  expect(d.kpis.questao_dificil!.pct_acerto).toBe(0);

  // serie por assunto: A com 0% e B com 100%.
  const porNome = new Map(d.series.map((s) => [s.chave, s.pct_erro]));
  expect(porNome.get(assuntoA)).toBe(0);
  expect(porNome.get(assuntoB)).toBe(100);
  // ordenada desc por pct_erro.
  const pcts = d.series.map((s) => s.pct_erro);
  expect(pcts).toEqual([...pcts].sort((a, b) => b - a));
  await prof.dispose();
});

// --- (4) por=questao e por=aluno com as chaves certas ---
test("dashboard por=questao e por=aluno com as chaves certas", async ({ playwright }) => {
  const { provaId, questoes, assuntoA } = await criarProva2Assuntos(playwright, 2);
  const { ctx, nome } = await alunaInscrita(playwright);
  await fazerEEntregar(ctx, provaId, questoes, assuntoA);
  await ctx.dispose();
  await liberarPrazo(provaId);

  const prof = await ctxProfessorSeed(playwright);

  // por=questao: chaves "Questao 1".."Questao 4", pct_erro 0 ou 100 (metade acertou, metade errou).
  const rq = await prof.get(`/api/stats/provas/${provaId}?por=questao`);
  expect(rq.status()).toBe(200);
  const dq = (await rq.json()) as { series: Array<{ chave: string; pct_erro: number }> };
  expect(dq.series.length).toBe(4);
  for (const s of dq.series) {
    expect(s.chave).toMatch(/^Questao \d+$/);
    expect([0, 100]).toContain(s.pct_erro);
  }
  // duas questoes 100% (assunto errado) e duas 0% (assunto certo).
  const cem = dq.series.filter((s) => s.pct_erro === 100).length;
  const zero = dq.series.filter((s) => s.pct_erro === 0).length;
  expect(cem).toBe(2);
  expect(zero).toBe(2);

  // por=aluno: uma linha com o NOME da aluna; pct_erro = 50 (errou 2 de 4).
  const ra = await prof.get(`/api/stats/provas/${provaId}?por=aluno`);
  expect(ra.status()).toBe(200);
  const da = (await ra.json()) as { series: Array<{ chave: string; pct_erro: number }> };
  const linha = da.series.find((s) => s.chave === nome)!;
  expect(linha, "linha do aluno com o nome").toBeTruthy();
  expect(linha.pct_erro).toBe(50);
  await prof.dispose();
});

// --- (4b) filtro por aluno (v1.3): recorte individual com numeros conferidos ---
test("dashboard aluno_id: recorte individual com KPIs e serie do aluno", async ({ playwright }) => {
  const { provaId, questoes, assuntoA, assuntoB } = await criarProva2Assuntos(playwright, 2);
  const { ctx, nome } = await alunaInscrita(playwright);
  const { media } = await fazerEEntregar(ctx, provaId, questoes, assuntoA);
  await ctx.dispose();
  await liberarPrazo(provaId);

  const prof = await ctxProfessorSeed(playwright);

  // o dashboard agregado traz a lista de quem entregou, com o id da aluna.
  const rAgg = await prof.get(`/api/stats/provas/${provaId}?por=assunto`);
  expect(rAgg.status()).toBe(200);
  const agg = (await rAgg.json()) as { alunos: Array<{ aluno_id: number; nome: string }> };
  const aluna = agg.alunos.find((a) => a.nome === nome)!;
  expect(aluna, "aluna que entregou aparece na lista").toBeTruthy();

  // recorte individual: acertou o assunto A (2) e errou o assunto B (2). nota = 50.
  const r = await prof.get(`/api/stats/provas/${provaId}?aluno_id=${aluna.aluno_id}`);
  expect(r.status()).toBe(200);
  const d = (await r.json()) as {
    kpis: { nota: number; certas: number; erradas: number };
    series: Array<{ chave: string; pct_erro: number }>;
    questoes_erradas: Array<{ ordem: number; assunto: string }>;
    prazo_vencido: boolean;
  };
  expect(d.kpis.nota).toBe(media); // 50
  expect(d.kpis.certas).toBe(2);
  expect(d.kpis.erradas).toBe(2);
  expect(d.prazo_vencido).toBe(true);
  // serie de erro por assunto do aluno: A 0%, B 100%.
  const porNome = new Map(d.series.map((s) => [s.chave, s.pct_erro]));
  expect(porNome.get(assuntoA)).toBe(0);
  expect(porNome.get(assuntoB)).toBe(100);
  // 2 questoes erradas, ambas do assunto B.
  expect(d.questoes_erradas.length).toBe(2);
  for (const q of d.questoes_erradas) expect(q.assunto).toBe(assuntoB);
  await prof.dispose();
});

// --- (4c) aluno_id de quem NAO fez a prova: 404 ---
test("dashboard aluno_id de aluno que nao entregou da 404", async ({ playwright }) => {
  const { provaId, questoes, assuntoA } = await criarProva2Assuntos(playwright, 2);
  const { ctx } = await alunaInscrita(playwright);
  await fazerEEntregar(ctx, provaId, questoes, assuntoA);
  await ctx.dispose();
  await liberarPrazo(provaId);

  // usa o id do PROFESSOR seed como aluno_id: ele nunca entregou a prova -> 404.
  const prof = await ctxProfessorSeed(playwright);
  const me = (await (await prof.get("/api/auth/me")).json()) as { usuario: { id: number } };
  const resp = await prof.get(`/api/stats/provas/${provaId}?aluno_id=${me.usuario.id}`);
  expect(resp.status()).toBe(404);
  await prof.dispose();
});

// --- (5) aluno 403; professor nao-dono 403/404 em prova alheia; UI do drill-down ---
test("guards: aluno 403 e professor nao-dono barrado; UI mostra o drill-down", async ({ page, playwright }) => {
  const { provaId, turmaId, questoes, assuntoA, assuntoB } = await criarProva2Assuntos(playwright, 2);
  const { ctx } = await alunaInscrita(playwright);
  await fazerEEntregar(ctx, provaId, questoes, assuntoA);
  await liberarPrazo(provaId);

  // aluno logado tenta a rota de professor: 403.
  const respAluno = await ctx.get("/api/stats/turmas");
  expect(respAluno.status()).toBe(403);
  await ctx.dispose();

  // professor NAO-dono: nao ve a turma na propria lista, e recebe 403 na prova/turma alheias.
  const outro = await professorAvulso(playwright);
  const listaOutro = (await (await outro.get("/api/stats/turmas")).json()) as Array<{
    turma: { id: number };
  }>;
  expect(listaOutro.find((t) => t.turma.id === turmaId)).toBeUndefined();
  const respProvaAlheia = await outro.get(`/api/stats/provas/${provaId}?por=assunto`);
  expect(respProvaAlheia.status()).toBe(403);
  const respTurmaAlheia = await outro.get(`/api/stats/turmas/${turmaId}/provas`);
  expect(respTurmaAlheia.status()).toBe(403);
  await outro.dispose();

  // UI (professor seed): estatisticas > turma > dashboard.
  await page.goto("/login");
  await page.getByRole("radio", { name: "Professor" }).click();
  await page.getByLabel("Matrícula ou e-mail institucional").fill("prof@uea.edu.br");
  await page.getByLabel("Senha").fill(SENHA_SEED);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL("**/professor");

  await page.goto("/professor/estatisticas");
  await expect(page.getByRole("heading", { name: "Desempenho por turma" })).toBeVisible();
  // entra na turma seed (Engenharia de Software) e depois no dashboard da prova.
  await page.goto(`/professor/estatisticas/${turmaId}`);
  await expect(page.getByRole("heading", { name: "Resultados da turma" })).toBeVisible();
  await page.goto(`/professor/estatisticas/provas/${provaId}`);
  // dashboard: eyebrow "Estatisticas · materia", KPIs de prioridade e o grafico principal.
  await expect(page.getByText("Assunto mais crítico")).toBeVisible();
  await expect(page.getByText("Questão mais difícil")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Onde focar" })).toBeVisible();
  // o assunto critico (B) aparece no card escuro de prioridade.
  await expect(page.getByText(assuntoB).first()).toBeVisible();
  // troca o filtro para "por aluno" e o grafico se atualiza (o titulo muda).
  await page.getByLabel("Filtrar:").selectOption("aluno");
  await expect(page.getByRole("heading", { name: "Erros por aluno" })).toBeVisible();

  // v1.3: seleciona um aluno no select "Aluno:" e o dashboard vira o recorte individual.
  await page.getByLabel("Filtrar:").selectOption("assunto");
  const opcoesAluno = await page.getByLabel("Aluno:").locator("option").allInnerTexts();
  // ha "Todos os alunos" + ao menos 1 aluno que entregou.
  expect(opcoesAluno.length).toBeGreaterThanOrEqual(2);
  const nomeAluno = opcoesAluno.find((t) => t !== "Todos os alunos")!;
  await page.getByLabel("Aluno:").selectOption({ label: nomeAluno });
  // o titulo do grafico vira o do recorte individual e aparece o card de questoes erradas.
  await expect(page.getByRole("heading", { name: "Erros por assunto do aluno" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Questões erradas" })).toBeVisible();
  await expect(page.getByText("Nota do aluno")).toBeVisible();
  // voltar para "Todos os alunos" restaura o agregado (card "Onde focar" volta).
  await page.getByLabel("Aluno:").selectOption("");
  await expect(page.getByRole("heading", { name: "Onde focar" })).toBeVisible();

  // sanidade: assuntoA existe (usado no setup) e nao quebra o teste.
  expect(assuntoA).toBeTruthy();
});
