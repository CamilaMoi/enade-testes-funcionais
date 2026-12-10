import { test, expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { loginProfessor, loginAluna } from "./helpers";

// E2E do CRUD do banco de questoes (contrato v1.4, onda 2).
// Cobre: item "Banco de questoes" na sidebar do professor; lista e filtro por assunto; busca por
// texto achando questao do seed; detalhe com alternativas, correta e justificativas; criar uma
// questao por import (CSV pequeno) e edita-la pela UI; questao ja usada em prova (as 10 do
// simulado do seed) travada na UI e devolvendo 409 no PUT e no DELETE; exclusao da questao
// importada; e aluno recebendo 403 na API.
// Seed: prof@uea.edu.br dono das turmas do curso "Engenharia de Computacao"; 4 assuntos, 10
// questoes, e a turma SIMUL1 com um simulado que USA as 10 questoes.

const DB_URL =
  process.env.DATABASE_URL ??
  "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";

// prefixo unico das questoes criadas por este spec (base da limpeza cirurgica do afterAll)
const PREFIXO = "Questao CRUD e2e";
const ENUNCIADO_NOVO = `${PREFIXO} alfa`;
const ENUNCIADO_EDITADO = `${PREFIXO} alfa editada`;

// assunto alvo do import: "Redes de Computadores" (nao colide com os specs de import, que usam
// o primeiro assunto por id e o primeiro por ordem alfabetica).
const ASSUNTO_IMPORT = "Redes de Computadores";
// assunto usado no teste de filtro (o mesmo serve: as questoes dele sao do seed)
let assuntoImportId = 0;
// quantas questoes esse assunto tem ANTES da suite (deixa o teste de filtro deterministico)
let questoesDoAssunto = 0;
// questao do seed que o simulado usa (travada para edicao/exclusao)
let questaoUsadaId = 0;
let questaoUsadaEnunciado = "";

function prismaTeste() {
  return new PrismaClient({ datasources: { db: { url: DB_URL } } });
}

test.beforeAll(async () => {
  const prisma = prismaTeste();
  try {
    const assunto = await prisma.assunto.findFirst({ where: { nome: ASSUNTO_IMPORT } });
    if (!assunto) throw new Error(`Seed sem o assunto "${ASSUNTO_IMPORT}"`);
    assuntoImportId = assunto.id;
    questoesDoAssunto = await prisma.questao.count({ where: { assunto_id: assunto.id } });

    // a questao de AVL do seed entra no simulado da turma SIMUL1, logo esta "usada em prova".
    // R3 · o termo de busca virou "fator de balanceamento" porque o banco do seed cresceu e
    // passou a ter outra questao com a sigla AVL no enunciado (a discursiva de arvores):
    // buscar por "AVL" devolvia duas, e o spec assume UMA.
    const usada = await prisma.questao.findFirst({
      where: { enunciado: { contains: "fator de balanceamento" } },
      include: { _count: { select: { prova_questoes: true } } },
    });
    if (!usada) throw new Error("Seed sem a questao de AVL");
    if (usada._count.prova_questoes === 0) {
      throw new Error("A questao de AVL do seed nao esta em nenhuma prova (rode o seed)");
    }
    questaoUsadaId = usada.id;
    questaoUsadaEnunciado = usada.enunciado;
  } finally {
    await prisma.$disconnect();
  }
});

test.afterAll(async () => {
  // Limpeza cirurgica: apaga so as questoes criadas por este spec (prefixo proprio), com as
  // alternativas e eventuais vinculos. Nao toca no seed.
  const prisma = prismaTeste();
  try {
    const questoes = await prisma.questao.findMany({
      where: { enunciado: { startsWith: PREFIXO } },
      select: { id: true },
    });
    const ids = questoes.map((q) => q.id);
    if (ids.length > 0) {
      await prisma.resposta.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.provaQuestao.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.alternativa.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.questao.deleteMany({ where: { id: { in: ids } } });
    }
  } finally {
    await prisma.$disconnect();
  }
});

// ---------------------------------------------------------------------------
// helpers do spec
// ---------------------------------------------------------------------------

// Login + navegacao pela sidebar (valida tambem o item novo do menu).
async function abrirBancoDeQuestoes(page: Page) {
  await loginProfessor(page);
  await page.getByRole("link", { name: "Banco de questões" }).click();
  await expect(page).toHaveURL(/\/professor\/questoes$/);
  await expect(page.getByRole("heading", { name: "Questões do banco" })).toBeVisible();
}

const cartoes = (page: Page) => page.getByRole("button", { name: /^Abrir questão/ });

// Busca por texto e espera a lista convergir para exatamente um cartao.
async function buscarUnica(page: Page, termo: string) {
  const campo = page.getByLabel("Buscar no enunciado");
  await campo.fill(termo);
  await expect(cartoes(page)).toHaveCount(1);
  return cartoes(page).first();
}

// CSV minimo de uma questao (mesmo formato do import ja existente).
const HEADER =
  "enunciado,alternativa_a,alternativa_b,alternativa_c,alternativa_d,correta,justificativa_a,justificativa_b,justificativa_c,justificativa_d,fonte";

const CSV_UMA_QUESTAO = [
  HEADER,
  [
    `"${ENUNCIADO_NOVO}"`,
    "Alternativa A",
    "Alternativa B",
    "Alternativa C",
    "Alternativa D",
    "C",
    "Justificativa A",
    "Justificativa B",
    "Justificativa C",
    "Justificativa D",
    "Fonte de teste",
  ].join(","),
].join("\n");

// ---------------------------------------------------------------------------
// 1 · lista e filtro por assunto
// ---------------------------------------------------------------------------
test("professor lista o banco e filtra por assunto", async ({ page }) => {
  await abrirBancoDeQuestoes(page);

  // lista completa: ao menos as 10 questoes do seed (respeita o teto de 20 por pagina)
  await expect(cartoes(page).first()).toBeVisible();
  const totalSemFiltro = await cartoes(page).count();
  expect(totalSemFiltro).toBeGreaterThan(0);
  expect(totalSemFiltro).toBeLessThanOrEqual(20);

  // filtra pelo assunto alvo: o contador converge para a contagem real e todo cartao listado
  // tem que ser daquele assunto
  await page.getByLabel("Filtrar por assunto").selectOption(String(assuntoImportId));
  await expect(cartoes(page)).toHaveCount(questoesDoAssunto);
  for (let i = 0; i < questoesDoAssunto; i++) {
    await expect(cartoes(page).nth(i)).toContainText(ASSUNTO_IMPORT);
  }
});

// ---------------------------------------------------------------------------
// 2 · busca por texto acha questao do seed
// ---------------------------------------------------------------------------
test("busca por texto acha a questao do seed", async ({ page }) => {
  await abrirBancoDeQuestoes(page);
  const cartao = await buscarUnica(page, "fator de balanceamento");
  await expect(cartao).toContainText("AVL");
  await expect(cartao).toContainText("Estruturas de Dados");
});

// ---------------------------------------------------------------------------
// 3 · detalhe com alternativas, correta e justificativas
// ---------------------------------------------------------------------------
test("detalhe da questao mostra alternativas, a correta e as justificativas", async ({
  page,
}) => {
  await abrirBancoDeQuestoes(page);
  const cartao = await buscarUnica(page, "fator de balanceamento");
  await cartao.click();

  const dialogo = page.getByRole("dialog", { name: "Detalhe da questão" });
  await expect(dialogo).toBeVisible();
  await expect(dialogo).toContainText(questaoUsadaEnunciado);
  // 4 alternativas, uma marcada como Correta
  await expect(dialogo.getByText("Correta", { exact: true })).toHaveCount(1);
  // justificativa do gabarito do seed (propriedade AVL)
  await expect(dialogo).toContainText("A propriedade AVL exige");
});

// ---------------------------------------------------------------------------
// 4 · cria por import e edita pela UI
// ---------------------------------------------------------------------------
test("professor cria questao por import e edita ela com sucesso", async ({ page }) => {
  await loginProfessor(page);

  // cria a questao pelo fluxo de import ja existente (fixture minima, 1 questao)
  const resp = await page.request.post("/api/questoes/importar", {
    multipart: {
      assunto_id: String(assuntoImportId),
      arquivo: {
        name: "crud-e2e.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(CSV_UMA_QUESTAO, "utf-8"),
      },
    },
  });
  expect(resp.status()).toBe(200);
  expect(((await resp.json()) as { importadas: number }).importadas).toBe(1);

  await page.goto("/professor/questoes");
  const cartao = await buscarUnica(page, ENUNCIADO_NOVO);
  await expect(cartao).toContainText("Fonte de teste");
  await cartao.click();

  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toBeVisible();
  // questao nova nao esta em prova nenhuma: botoes liberados
  await expect(dialogo.getByRole("button", { name: "Editar" })).toBeEnabled();
  await dialogo.getByRole("button", { name: "Editar" }).click();

  // o formulario e escopado ao dialogo: o campo de busca da lista tambem casa com "Enunciado"
  const formulario = page.getByRole("dialog", { name: "Editar questão" });
  await expect(formulario).toBeVisible();
  await formulario.getByLabel("Enunciado", { exact: true }).fill(ENUNCIADO_EDITADO);
  await formulario.getByLabel("Fonte", { exact: true }).fill("Fonte revisada");
  await formulario.getByLabel("Texto da alternativa A").fill("Alternativa A revisada");
  await formulario.getByLabel("Marcar D como correta").check();
  await formulario.getByRole("button", { name: "Salvar alterações" }).click();

  // volta ao modo de leitura com o conteudo novo
  const detalhe = page.getByRole("dialog", { name: "Detalhe da questão" });
  await expect(detalhe).toBeVisible();
  await expect(detalhe).toContainText(ENUNCIADO_EDITADO);
  await expect(detalhe).toContainText("Fonte revisada");
  await expect(detalhe).toContainText("Alternativa A revisada");
  await expect(detalhe.getByText("Correta", { exact: true })).toHaveCount(1);

  // persistiu de fato no servidor
  const conferencia = await page.request.get("/api/questoes?busca=" + encodeURIComponent(PREFIXO));
  expect(conferencia.status()).toBe(200);
  const lista = (await conferencia.json()) as {
    total: number;
    questoes: { enunciado: string }[];
  };
  expect(lista.total).toBe(1);
  expect(lista.questoes[0].enunciado).toContain(ENUNCIADO_EDITADO);
});

// ---------------------------------------------------------------------------
// 5 · questao usada em prova: travada na UI e 409 na API
// ---------------------------------------------------------------------------
test("questao usada em prova nao pode ser editada nem excluida", async ({ page }) => {
  await abrirBancoDeQuestoes(page);

  const cartao = await buscarUnica(page, "fator de balanceamento");
  await expect(cartao).toContainText(/usada em \d+ prova/);
  await cartao.click();

  const dialogo = page.getByRole("dialog", { name: "Detalhe da questão" });
  await expect(dialogo).toBeVisible();
  // aviso explicando o travamento + botoes desabilitados
  await expect(dialogo.getByRole("alert")).toContainText("histórico das provas aplicadas");
  await expect(dialogo.getByRole("button", { name: "Editar" })).toBeDisabled();
  await expect(dialogo.getByRole("button", { name: "Excluir" })).toBeDisabled();

  // a autoridade e do servidor: mesmo forcando a chamada, PUT e DELETE devolvem 409
  type AlternativaApi = { ordem: number; texto: string; correta: boolean; justificativa: string };
  const detalheApi = (await (
    await page.request.get(`/api/questoes/${questaoUsadaId}`)
  ).json()) as {
    assunto_id: number;
    fonte: string | null;
    alternativas: AlternativaApi[];
  };
  const corpo = {
    assunto_id: detalheApi.assunto_id,
    enunciado: `${PREFIXO} tentativa de burlar`,
    fonte: detalheApi.fonte,
    correta: detalheApi.alternativas.filter((a) => a.correta)[0]?.ordem ?? 1,
    alternativas: detalheApi.alternativas.map((a) => ({
      ordem: a.ordem,
      texto: a.texto,
      justificativa: a.justificativa,
    })),
  };

  const put = await page.request.put(`/api/questoes/${questaoUsadaId}`, { data: corpo });
  expect(put.status()).toBe(409);
  expect(((await put.json()) as { erro: string }).erro).toContain("crie uma nova questão");

  const del = await page.request.delete(`/api/questoes/${questaoUsadaId}`);
  expect(del.status()).toBe(409);
  expect(((await del.json()) as { erro: string }).erro).toContain("não pode ser excluída");

  // nada mudou no banco
  const conferencia = (await (
    await page.request.get(`/api/questoes/${questaoUsadaId}`)
  ).json()) as { enunciado: string };
  expect(conferencia.enunciado).toBe(questaoUsadaEnunciado);
});

// ---------------------------------------------------------------------------
// 6 · exclusao da questao importada
// ---------------------------------------------------------------------------
test("professor exclui a questao importada pelo modal destrutivo", async ({ page }) => {
  await abrirBancoDeQuestoes(page);

  const cartao = await buscarUnica(page, ENUNCIADO_EDITADO);
  await cartao.click();

  const dialogo = page.getByRole("dialog", { name: "Detalhe da questão" });
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole("button", { name: "Excluir" }).click();

  const confirmacao = page.getByRole("dialog", { name: "Excluir questão" });
  await expect(confirmacao).toBeVisible();
  await expect(confirmacao).toContainText("não pode ser desfeita");
  await confirmacao.getByRole("button", { name: "Excluir questão" }).click();

  // some da lista e do servidor
  await expect(page.getByText("Nenhuma questão encontrada")).toBeVisible();
  const conferencia = await page.request.get("/api/questoes?busca=" + encodeURIComponent(PREFIXO));
  expect(((await conferencia.json()) as { total: number }).total).toBe(0);
});

// ---------------------------------------------------------------------------
// 7 · guard de perfil
// ---------------------------------------------------------------------------
test("aluno recebe 403 nos endpoints do CRUD de questoes", async ({ page }) => {
  await loginAluna(page);

  const lista = await page.request.get("/api/questoes");
  expect(lista.status()).toBe(403);

  const detalhe = await page.request.get(`/api/questoes/${questaoUsadaId}`);
  expect(detalhe.status()).toBe(403);

  const del = await page.request.delete(`/api/questoes/${questaoUsadaId}`);
  expect(del.status()).toBe(403);
});
