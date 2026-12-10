import { test, expect, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { SENHA_SEED, EMAIL_ALUNA, loginProfessor } from "./helpers";

// E2E da rodada R1 dos gaps mapeados (itens 1-3): gestao de turma pelo professor.
//  (1) lista de alunos da turma na aba "Alunos" (busca no client, aluna do seed presente);
//  (2) remocao de aluno pela UI: some da lista de ativos e o aluno deixa de ver a turma;
//  (3) edicao da turma (periodo) pelo menu "..." do card, com a materia travada;
//  (4) copiar o codigo de convite (topbar da turma e card da home) escreve no clipboard
//      sem navegar para a turma;
//  (5) autoridade: aluno 403 na lista e na remocao; professor nao-dono 403.
// Isolamento: a suite cria a PROPRIA turma (nao mexe na turma seed usada em teste manual).
// afterAll: apaga inscricoes, a turma criada e os usuarios criados aqui.

const DB_URL =
  process.env.DATABASE_URL ?? "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";
const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });

const BASE = "http://localhost:3100";

// clipboard-read e necessario para conferir o que o botao de copiar escreveu.
test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const turmasCriadas = new Set<number>();
const alunosCriados = new Set<string>();
const professoresCriados = new Set<string>();

let turmaId = 0;
let codigoConvite = "";
let materiaNome = "";
// o periodo muda no teste de edicao; os testes seguintes usam o valor corrente.
let periodoAtual = "";

async function contextoAutenticado(
  playwright: any,
  identificador: string,
): Promise<APIRequestContext> {
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const resp = await ctx.post("/api/auth/login", {
    data: { identificador, senha: SENHA_SEED },
  });
  expect(resp.status(), await resp.text()).toBe(200);
  return ctx;
}

const ctxProfessorSeed = (playwright: any) => contextoAutenticado(playwright, "prof@uea.edu.br");
const ctxAlunaSeed = (playwright: any) => contextoAutenticado(playwright, EMAIL_ALUNA);

// Cadastra um aluno novo e o inscreve na turma da suite pelo codigo de convite.
async function alunoInscritoNovo(
  playwright: any,
  rotulo: string,
): Promise<{ ctx: APIRequestContext; nome: string; usuarioId: number; matricula: string }> {
  const carimbo = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `aluno-gt-${carimbo}@uea.edu.br`;
  const matricula = `GT${carimbo}`.slice(0, 15);
  const nome = `${rotulo} ${carimbo.slice(-4)}`;
  alunosCriados.add(email);

  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const ofertas = (await (await ctx.get("/api/cursos/ofertas")).json()) as Array<{ id: number }>;
  const respCad = await ctx.post("/api/auth/cadastro", {
    data: {
      tipo: "aluno",
      nome,
      email,
      senha: SENHA_SEED,
      matricula,
      curso_oferta_id: ofertas[0].id,
    },
  });
  const cad = await respCad.json();
  expect(respCad.status(), JSON.stringify(cad)).toBe(201);

  const respEntrar = await ctx.post("/api/turmas/entrar", {
    data: { codigo_convite: codigoConvite },
  });
  expect([200, 201]).toContain(respEntrar.status());

  return { ctx, nome, usuarioId: cad.usuario.id as number, matricula };
}

// Professor novo (codigo institucional valido de dev) que NAO administra a turma da suite.
async function professorAvulso(playwright: any): Promise<APIRequestContext> {
  const email = `prof-gt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@uea.edu.br`;
  professoresCriados.add(email);
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const resp = await ctx.post("/api/auth/cadastro", {
    data: {
      tipo: "professor",
      nome: "Professor Avulso GT",
      email,
      senha: SENHA_SEED,
      codigo_professor: "PROF-UEA001",
    },
  });
  expect(resp.status(), await resp.text()).toBe(201);
  return ctx;
}

test.beforeAll(async ({ playwright }) => {
  const prof = await ctxProfessorSeed(playwright);
  const materias = (await (await prof.get("/api/materias")).json()) as Array<{
    id: number;
    nome: string;
  }>;
  expect(materias.length, "catalogo de materias do seed").toBeGreaterThan(0);
  materiaNome = materias[0].nome;

  periodoAtual = `GT${Date.now()}`;
  const respTurma = await prof.post("/api/turmas", {
    data: { materia_id: materias[0].id, periodo: periodoAtual },
  });
  const criada = await respTurma.json();
  expect(respTurma.status(), JSON.stringify(criada)).toBe(201);
  turmaId = criada.turma.id as number;
  codigoConvite = criada.turma.codigo_convite as string;
  turmasCriadas.add(turmaId);
  await prof.dispose();

  // aluna seed entra na turma da suite (aparece na lista de alunos)
  const aluna = await ctxAlunaSeed(playwright);
  const respEntrar = await aluna.post("/api/turmas/entrar", {
    data: { codigo_convite: codigoConvite },
  });
  expect([200, 201]).toContain(respEntrar.status());
  await aluna.dispose();
});

test("professor ve a lista de alunos da turma e filtra pela busca", async ({ page }) => {
  await loginProfessor(page);
  await page.goto(`/professor/turmas/${turmaId}`);

  await page.getByRole("tab", { name: "Alunos" }).click();
  await expect(page.getByRole("heading", { name: "Inscritos na turma" })).toBeVisible();

  // a aluna do seed (que entrou no beforeAll) aparece com nome, matricula e curso.
  await expect(page.getByText("Aluna Teste")).toBeVisible();
  await expect(page.getByText("2318080001", { exact: false })).toBeVisible();

  // busca por nome mantem a linha; busca por matricula tambem; termo inexistente esvazia.
  const busca = page.getByLabel("Buscar aluno");
  await busca.fill("aluna");
  await expect(page.getByText("Aluna Teste")).toBeVisible();
  await busca.fill("2318080001");
  await expect(page.getByText("Aluna Teste")).toBeVisible();
  await busca.fill("zzz-nao-existe");
  await expect(page.getByText("Aluna Teste")).toHaveCount(0);
  await expect(page.getByText("Nenhum aluno encontrado")).toBeVisible();
  await busca.fill("");
  await expect(page.getByText("Aluna Teste")).toBeVisible();
});

test("professor remove um aluno pela UI e ele deixa de ver a turma", async ({
  page,
  playwright,
}) => {
  const aluno = await alunoInscritoNovo(playwright, "Aluno Removivel");

  // antes: o aluno enxerga a turma na propria lista e no detalhe.
  const antes = (await (await aluno.ctx.get("/api/turmas")).json()) as Array<{ id: number }>;
  expect(antes.some((t) => t.id === turmaId), "aluno ve a turma antes da remocao").toBe(true);
  expect((await aluno.ctx.get(`/api/turmas/${turmaId}`)).status()).toBe(200);

  await loginProfessor(page);
  await page.goto(`/professor/turmas/${turmaId}`);
  await page.getByRole("tab", { name: "Alunos" }).click();
  await expect(page.getByText(aluno.nome)).toBeVisible();

  await page.getByRole("button", { name: `Remover ${aluno.nome} da turma` }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole("button", { name: "Remover da turma", exact: true }).click();

  // a linha some da lista de ativos e passa a exibir o estado de saida.
  await expect(page.getByRole("button", { name: `Remover ${aluno.nome} da turma` })).toHaveCount(0);
  const linha = page.locator("li", { hasText: aluno.nome });
  await expect(linha.getByText("Saiu da turma")).toBeVisible();

  // depois: o aluno nao ve mais a turma nem acessa o detalhe.
  const depois = (await (await aluno.ctx.get("/api/turmas")).json()) as Array<{ id: number }>;
  expect(depois.some((t) => t.id === turmaId), "aluno nao ve mais a turma").toBe(false);
  expect((await aluno.ctx.get(`/api/turmas/${turmaId}`)).status()).toBe(403);

  // a inscricao foi cancelada, nao apagada (historico preservado).
  const inscricao = await prisma.inscricao.findUnique({
    where: { aluno_id_turma_id: { aluno_id: aluno.usuarioId, turma_id: turmaId } },
  });
  expect(inscricao?.status).toBe("cancelada");

  await aluno.ctx.dispose();
});

test("professor edita o periodo da turma e o card reflete", async ({ page }) => {
  await loginProfessor(page);
  await page.goto("/professor");

  // exact: true porque o periodo novo contem o antigo como prefixo (GT... e GT...-EDIT).
  const cardAntes = page.getByRole("button", {
    name: `Turma ${materiaNome} · período ${periodoAtual}`,
    exact: true,
  });
  await expect(cardAntes).toBeVisible();

  await cardAntes.getByRole("button", { name: "Mais opcoes" }).click();
  await page.getByRole("menuitem", { name: "Editar" }).click();

  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toBeVisible();
  // a materia nao muda: campo travado e o motivo dito no modal.
  await expect(dialogo.getByLabel("Matéria")).toBeDisabled();
  await expect(dialogo.getByText("crie outra turma")).toBeVisible();

  const novoPeriodo = `${periodoAtual}-EDIT`;
  await dialogo.getByLabel("Período").fill(novoPeriodo);
  await dialogo.getByRole("button", { name: "Salvar" }).click();

  await expect(
    page.getByRole("button", { name: `Turma ${materiaNome} · período ${novoPeriodo}`, exact: true }),
  ).toBeVisible();
  await expect(cardAntes).toHaveCount(0);
  periodoAtual = novoPeriodo;

  // o servidor guardou a mudanca (nao e so estado de tela).
  const turma = await prisma.turma.findUnique({ where: { id: turmaId } });
  expect(turma?.periodo).toBe(novoPeriodo);
});

test("copiar o codigo de convite escreve na area de transferencia", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE });
  await loginProfessor(page);

  // (a) topbar da pagina da turma
  await page.goto(`/professor/turmas/${turmaId}`);
  await page.getByRole("button", { name: "Copiar código de convite" }).click();
  await expect(page.getByRole("status")).toHaveText("Copiado");
  const daTopbar = await page.evaluate(() => navigator.clipboard.readText());
  expect(daTopbar).toBe(codigoConvite);

  // (b) card da home: copiar NAO pode navegar para a turma
  await page.goto("/professor");
  const card = page.getByRole("button", {
    name: `Turma ${materiaNome} · período ${periodoAtual}`,
    exact: true,
  });
  await expect(card).toBeVisible();
  // limpa a area de transferencia para o proximo copiar nao passar por inercia
  await page.evaluate(async () => {
    try {
      await navigator.clipboard.writeText("vazio");
    } catch {
      // sem foco de documento: o proprio clique do teste escreve o valor esperado
    }
  });
  await card.getByRole("button", { name: /^Copiar código de convite/ }).click();
  await expect(card.getByRole("status")).toHaveText("Copiado");
  await expect(page).toHaveURL(/\/professor$/);
  const doCard = await page.evaluate(() => navigator.clipboard.readText());
  expect(doCard).toBe(codigoConvite);
});

test("guards: aluno 403 na lista e na remocao; professor nao-dono 403", async ({ playwright }) => {
  const aluna = await ctxAlunaSeed(playwright);
  const me = (await (await aluna.get("/api/auth/me")).json()) as { usuario: { id: number } };

  expect((await aluna.get(`/api/turmas/${turmaId}/alunos`)).status()).toBe(403);
  expect(
    (await aluna.delete(`/api/turmas/${turmaId}/alunos/${me.usuario.id}`)).status(),
  ).toBe(403);
  expect((await aluna.put(`/api/turmas/${turmaId}`, { data: { periodo: "hack" } })).status()).toBe(
    403,
  );
  await aluna.dispose();

  const outro = await professorAvulso(playwright);
  expect((await outro.get(`/api/turmas/${turmaId}/alunos`)).status()).toBe(403);
  expect((await outro.delete(`/api/turmas/${turmaId}/alunos/${me.usuario.id}`)).status()).toBe(403);
  expect((await outro.put(`/api/turmas/${turmaId}`, { data: { periodo: "alheio" } })).status()).toBe(
    403,
  );
  await outro.dispose();

  // a aluna do seed continua inscrita: nenhuma das tentativas acima teve efeito.
  const inscricao = await prisma.inscricao.findUnique({
    where: { aluno_id_turma_id: { aluno_id: me.usuario.id, turma_id: turmaId } },
  });
  expect(inscricao?.status).toBe("ativa");
  const turma = await prisma.turma.findUnique({ where: { id: turmaId } });
  expect(turma?.periodo).toBe(periodoAtual);
});

test.afterAll(async () => {
  for (const turma of turmasCriadas) {
    await prisma.inscricao.deleteMany({ where: { turma_id: turma } });
    await prisma.material.deleteMany({ where: { turma_id: turma } });
    await prisma.turma.deleteMany({ where: { id: turma } });
  }
  for (const email of alunosCriados) {
    const u = await prisma.usuario.findUnique({ where: { email } });
    if (!u) continue;
    await prisma.inscricao.deleteMany({ where: { aluno_id: u.id } });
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
