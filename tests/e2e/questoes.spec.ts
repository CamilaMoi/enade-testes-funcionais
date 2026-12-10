import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { loginProfessor, loginAluna } from "./helpers";

// Limpeza cirurgica (importar Prisma direto e permitido em teste): as questoes importadas nos
// runs deste spec ficavam no banco e se acumulavam (ex: no assunto "Banco de Dados" alem das 2
// do seed). Este afterAll apaga toda questao cujo enunciado casa com os enunciados de teste
// abaixo (e suas alternativas/respostas), o que cobre tanto o run atual quanto os residuos ja
// acumulados de runs anteriores. Nao toca em nenhuma questao do seed.
const DB_URL =
  process.env.DATABASE_URL ??
  "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";

// enunciados exatos gerados por este spec (funcao linha() + CSVs de teste).
const ENUNCIADOS_TESTE = [
  "Questao um, com virgula no enunciado",
  "Questao dois",
  "Questao tres",
  "Valida um",
  "Valida dois",
  "Invalida (correta Z)", // rejeitada no import, mas incluida por seguranca
  "q", // usado no teste de 403 (aluno), tambem rejeitado por autoridade
];

test.afterAll(async () => {
  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  try {
    const questoes = await prisma.questao.findMany({
      where: { enunciado: { in: ENUNCIADOS_TESTE } },
      select: { id: true },
    });
    const ids = questoes.map((q) => q.id);
    if (ids.length > 0) {
      // apaga respostas -> prova_questao -> alternativas -> questoes (sem cascade no schema).
      await prisma.resposta.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.provaQuestao.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.alternativa.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.questao.deleteMany({ where: { id: { in: ids } } });
    }
  } finally {
    await prisma.$disconnect();
  }
});

// E2E da Etapa 4 · banco de questoes via import CSV, ponta a ponta.
// Cobre: professor abre a aba "Adicionar questoes"; baixa o template (200 + attachment);
// importa CSV valido (3 questoes) e ve o sucesso; importa CSV com 1 linha invalida e ve o
// relatorio com a linha e o motivo; aluno recebe 403 no endpoint de import.
// Seed: prof@uea.edu.br dono da turma "Engenharia de Software" (curso 1); 4 assuntos do curso 1.

// header canonico + N linhas de dados
const HEADER =
  "enunciado,alternativa_a,alternativa_b,alternativa_c,alternativa_d,correta,justificativa_a,justificativa_b,justificativa_c,justificativa_d,fonte";

function linha(enunciado: string, correta: string, fonte = ""): string {
  // usa aspas no enunciado para exercitar o parser (pode conter virgula)
  return [
    `"${enunciado}"`,
    "Alternativa A",
    "Alternativa B",
    "Alternativa C",
    "Alternativa D",
    correta,
    "Justificativa A",
    "Justificativa B",
    "Justificativa C",
    "Justificativa D",
    fonte,
  ].join(",");
}

const CSV_VALIDO = [
  HEADER,
  linha("Questao um, com virgula no enunciado", "B", "ENADE 2023"),
  linha("Questao dois", "A"),
  linha("Questao tres", "D", "Prova propria"),
].join("\n");

// 2 validas + 1 invalida (coluna correta = "Z", fora de A-D) na linha 4 do arquivo
const CSV_COM_INVALIDA = [
  HEADER,
  linha("Valida um", "A"),
  linha("Valida dois", "C"),
  linha("Invalida (correta Z)", "Z"),
].join("\n");

async function abrirAbaQuestoes(page: import("@playwright/test").Page) {
  await loginProfessor(page);
  // abre a turma seed (materia "Engenharia de Software")
  const card = page
    .locator("[role='button']")
    .filter({ hasText: "Engenharia de Software" })
    .first();
  await expect(card).toBeVisible();
  await card.click();
  await expect(page).toHaveURL(/\/professor\/turmas\/\d+$/);
  // vai para a aba "Adicionar questoes"
  await page.getByRole("tab", { name: "Adicionar questões" }).click();
  await expect(page.getByRole("heading", { name: "Adicionar questões ao banco" })).toBeVisible();
}

test("professor importa CSV valido e ve N questoes adicionadas", async ({ page }) => {
  await abrirAbaQuestoes(page);

  // seleciona o primeiro assunto real (option com value != "")
  const select = page.getByLabel("Assunto");
  await expect(select.locator("option:not([value=''])").first()).toBeAttached();
  await select.selectOption({ index: 1 });

  // anexa o CSV valido pelo input de arquivo (escondido)
  await page.getByLabel("Carregar arquivo CSV").setInputFiles({
    name: "questoes-validas.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(CSV_VALIDO, "utf-8"),
  });

  await page.getByRole("button", { name: "Adicionar ao banco" }).click();

  // resultado: 3 questões adicionadas, sem tabela de rejeitadas
  await expect(page.getByRole("status")).toContainText("3 questões adicionadas");
  await expect(page.getByText(/linha rejeitada|linhas rejeitadas/)).toHaveCount(0);
});

test("professor importa CSV com linha invalida e ve o relatorio de rejeitadas", async ({
  page,
}) => {
  await abrirAbaQuestoes(page);

  const select = page.getByLabel("Assunto");
  await expect(select.locator("option:not([value=''])").first()).toBeAttached();
  await select.selectOption({ index: 1 });

  await page.getByLabel("Carregar arquivo CSV").setInputFiles({
    name: "questoes-mistas.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(CSV_COM_INVALIDA, "utf-8"),
  });

  await page.getByRole("button", { name: "Adicionar ao banco" }).click();

  // 2 validas importadas
  await expect(page.getByRole("status")).toContainText("2 questões adicionadas");
  // tabela de rejeitadas: 1 linha, a de numero 4 (header = linha 1), motivo sobre "correta"
  await expect(page.getByText("1 linha rejeitada")).toBeVisible();
  const tabela = page.locator("table");
  await expect(tabela).toContainText("4");
  await expect(tabela).toContainText(/correta/i);
});

test("baixar template devolve 200 com Content-Disposition attachment", async ({ page }) => {
  await loginProfessor(page);
  const resp = await page.request.get("/api/questoes/template");
  expect(resp.status()).toBe(200);
  const disposition = resp.headers()["content-disposition"] ?? "";
  expect(disposition).toContain("attachment");
  const corpo = await resp.text();
  // header canonico presente no template
  expect(corpo).toContain("enunciado");
  expect(corpo).toContain("alternativa_a");
  expect(corpo).toContain("correta");
});

test("aluno recebe 403 no endpoint de import de questoes", async ({ page }) => {
  await loginAluna(page);
  // monta um multipart minimo (assunto_id + arquivo) e envia como aluno
  const resp = await page.request.post("/api/questoes/importar", {
    multipart: {
      assunto_id: "1",
      arquivo: {
        name: "x.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(`${HEADER}\n${linha("q", "A")}`, "utf-8"),
      },
    },
  });
  expect(resp.status()).toBe(403);
});
