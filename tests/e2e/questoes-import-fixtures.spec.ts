import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loginProfessor } from "./helpers";

// E2E do item 1a da onda 2 · import CSV robusto a arquivos do mundo real.
// Roda as 12 fixtures de tests/fixtures/csv/ contra o endpoint real POST /api/questoes/importar
// (multipart, autoridade no servidor) e valida contagem de importadas/rejeitadas, aviso de coluna
// assunto ignorada, mensagens de rejeicao com linha e motivo, encoding latin-1 (acentos), campo
// multilinha, separador ; do Excel BR, header fora de ordem, e os erros de arquivo vazio/so-header.
// As fixtures sao lidas como BYTES CRUS (Buffer) para preservar latin-1/BOM/CRLF ate o servidor.

const DB_URL =
  process.env.DATABASE_URL ??
  "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";

const DIR_FIXTURES = join(__dirname, "..", "fixtures", "csv");

function lerFixture(nome: string): Buffer {
  return readFileSync(join(DIR_FIXTURES, nome));
}

// assunto_id alvo do import: descoberto em runtime pela API (seed-agnostico). O curso do
// professor seed e "Engenharia de Computacao"; pegamos o primeiro assunto dele.
let assuntoIdAlvo = 0;
// ids das questoes que ja existiam no assunto alvo ANTES da suite (para nao apagar no cleanup).
let idsPreExistentes = new Set<number>();

test.beforeAll(async () => {
  // assunto alvo do import: primeiro assunto do seed (o professor seed administra o curso dele).
  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  try {
    const assunto = await prisma.assunto.findFirst({ orderBy: { id: "asc" } });
    if (!assunto) throw new Error("Seed sem assuntos");
    assuntoIdAlvo = assunto.id;
    const existentes = await prisma.questao.findMany({
      where: { assunto_id: assuntoIdAlvo },
      select: { id: true },
    });
    idsPreExistentes = new Set(existentes.map((q) => q.id));
  } finally {
    await prisma.$disconnect();
  }
});

// R5 · a limpeza passou de afterAll para afterEach. Varias fixtures repetem o MESMO enunciado
// de proposito (elas testam encoding, separador e ordem de coluna, nao conteudo). Com a regra
// nova de duplicata no import, o que a fixture anterior deixou no assunto faria a proxima
// rejeitar linhas e a contagem esperada quebrar. Limpando entre os testes, cada fixture volta
// a rodar contra o assunto no estado do seed, que e a premissa original desta suite.
test.afterEach(async () => {
  // Limpeza cirurgica: apaga do assunto alvo apenas as questoes criadas DURANTE o teste
  // (as que nao estavam em idsPreExistentes). Nao toca no seed nem em runs anteriores.
  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  try {
    const agora = await prisma.questao.findMany({
      where: { assunto_id: assuntoIdAlvo },
      select: { id: true },
    });
    const ids = agora.map((q) => q.id).filter((id) => !idsPreExistentes.has(id));
    if (ids.length > 0) {
      // sem cascade no schema: respostas -> prova_questao -> alternativas -> questoes.
      await prisma.resposta.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.provaQuestao.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.alternativa.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.questao.deleteMany({ where: { id: { in: ids } } });
    }
  } finally {
    await prisma.$disconnect();
  }
});

type Resultado = { importadas: number; rejeitadas: { linha: number; motivo: string }[]; aviso?: string };

// Faz o POST multipart do arquivo (bytes crus) e devolve status + corpo.
async function importar(
  request: any,
  fixture: string,
): Promise<{ status: number; body: Resultado & { erro?: string } }> {
  const buffer = lerFixture(fixture);
  const resp = await request.post("/api/questoes/importar", {
    multipart: {
      assunto_id: String(assuntoIdAlvo),
      arquivo: { name: fixture, mimeType: "text/csv", buffer },
    },
  });
  const body = await resp.json();
  return { status: resp.status(), body };
}

// --- casos felizes: contagem exata, sem rejeitadas ---

test("1. feliz-utf8-virgula · caso base UTF-8 virgula importa 3", async ({ page }) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "feliz-utf8-virgula.csv");
  expect(status).toBe(200);
  expect(body.importadas).toBe(3);
  expect(body.rejeitadas).toHaveLength(0);
});

test("2. feliz-pontovirgula · separador ; do Excel BR importa 3", async ({ page }) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "feliz-pontovirgula.csv");
  expect(status).toBe(200);
  expect(body.importadas).toBe(3);
  expect(body.rejeitadas).toHaveLength(0);
});

test("3. latin1-excel-br · windows-1252 preserva acentos e importa 3", async ({ page }) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "latin1-excel-br.csv");
  expect(status).toBe(200);
  expect(body.importadas).toBe(3);
  expect(body.rejeitadas).toHaveLength(0);
  // valida no banco que os acentos chegaram intactos (sem mojibake U+FFFD).
  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  try {
    const comCedilha = await prisma.questao.findFirst({
      where: { assunto_id: assuntoIdAlvo, enunciado: { contains: "dependência transitiva" } },
    });
    expect(comCedilha).not.toBeNull();
    expect(comCedilha?.enunciado ?? "").not.toContain("�");
  } finally {
    await prisma.$disconnect();
  }
});

test("4. com-bom-crlf · BOM UTF-8 + CRLF importa 3", async ({ page }) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "com-bom-crlf.csv");
  expect(status).toBe(200);
  expect(body.importadas).toBe(3);
  expect(body.rejeitadas).toHaveLength(0);
});

test("5. aspas-e-virgulas · aspas escapadas e virgula dentro de aspas importa 2", async ({
  page,
}) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "aspas-e-virgulas.csv");
  expect(status).toBe(200);
  expect(body.importadas).toBe(2);
  expect(body.rejeitadas).toHaveLength(0);
  // a virgula e as aspas dentro do campo nao quebraram a linha (senao daria rejeicao/coluna a mais).
  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  try {
    const q = await prisma.questao.findFirst({
      where: { assunto_id: assuntoIdAlvo, enunciado: { contains: "expressão regular" } },
    });
    expect(q?.enunciado ?? "").toContain('"'); // aspa literal preservada
    expect(q?.enunciado ?? "").toContain(",");
  } finally {
    await prisma.$disconnect();
  }
});

test("6. multilinha · quebra de linha dentro de aspas nao quebra a questao importa 2", async ({
  page,
}) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "multilinha.csv");
  expect(status).toBe(200);
  expect(body.importadas).toBe(2);
  expect(body.rejeitadas).toHaveLength(0);
  // o enunciado multilinha preserva a quebra interna.
  const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });
  try {
    const q = await prisma.questao.findFirst({
      where: { assunto_id: assuntoIdAlvo, enunciado: { contains: "Analise o trecho" } },
    });
    expect(q?.enunciado ?? "").toContain("\n");
  } finally {
    await prisma.$disconnect();
  }
});

test("7. colunas-fora-de-ordem · header em ordem diferente importa 3", async ({ page }) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "colunas-fora-de-ordem.csv");
  expect(status).toBe(200);
  expect(body.importadas).toBe(3);
  expect(body.rejeitadas).toHaveLength(0);
});

test("8. sem-fonte · coluna opcional ausente importa 3", async ({ page }) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "sem-fonte.csv");
  expect(status).toBe(200);
  expect(body.importadas).toBe(3);
  expect(body.rejeitadas).toHaveLength(0);
});

test("9. com-coluna-assunto · coluna assunto extra e ignorada com aviso importa 2", async ({
  page,
}) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "com-coluna-assunto.csv");
  expect(status).toBe(200);
  expect(body.importadas).toBe(2);
  expect(body.rejeitadas).toHaveLength(0);
  expect(body.aviso ?? "").toContain("assunto");
});

test("10. linhas-invalidas · importa as validas e rejeita as demais com linha e motivo", async ({
  page,
}) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "linhas-invalidas.csv");
  expect(status).toBe(200);
  // arquivo: header(1), valida(2), correta=E(3), valida(4), just C vazia(5), enunciado vazio(6), colunas faltando(7)
  expect(body.importadas).toBe(2);
  expect(body.rejeitadas).toHaveLength(4);
  const porLinha = new Map(body.rejeitadas.map((r) => [r.linha, r.motivo]));
  expect(porLinha.get(3) ?? "").toMatch(/correta/i);
  expect(porLinha.get(5) ?? "").toMatch(/justificativa c/i);
  expect(porLinha.get(6) ?? "").toMatch(/enunciado vazio/i);
  // linha 7 tem colunas faltando: cai como alternativa vazia (mensagem clara, com acento onde cabe).
  expect(porLinha.get(7) ?? "").toMatch(/alternativa|vazia/i);
});

test("11. grande-200 · 200 questoes validas em menos de 10s, contagem exata", async ({ page }) => {
  await loginProfessor(page);
  const t0 = Date.now();
  const { status, body } = await importar(page.request, "grande-200.csv");
  const dt = Date.now() - t0;
  expect(status).toBe(200);
  expect(body.importadas).toBe(200);
  expect(body.rejeitadas).toHaveLength(0);
  expect(dt).toBeLessThan(10_000);
});

test("12a. vazio · arquivo vazio da erro claro sem crash", async ({ page }) => {
  await loginProfessor(page);
  // arquivo de 0 bytes: o route barra antes (size === 0) com "Anexe um arquivo CSV".
  const resp = await page.request.post("/api/questoes/importar", {
    multipart: {
      assunto_id: String(assuntoIdAlvo),
      arquivo: { name: "vazio.csv", mimeType: "text/csv", buffer: lerFixture("vazio.csv") },
    },
  });
  expect(resp.status()).toBe(400);
  const body = await resp.json();
  expect(body.erro ?? "").toMatch(/arquivo/i);
});

test("12b. so-header · arquivo so com cabecalho da erro claro sem crash", async ({ page }) => {
  await loginProfessor(page);
  const { status, body } = await importar(page.request, "so-header.csv");
  expect(status).toBe(422);
  expect(body.erro ?? "").toMatch(/cabeçalho|questão/i);
});

// --- template servido bate com o contrato v1.1 e educa o formato ---

test("template servido tem colunas do contrato e exemplo com aspas e virgula", async ({ page }) => {
  await loginProfessor(page);
  const resp = await page.request.get("/api/questoes/template");
  expect(resp.status()).toBe(200);
  const corpo = await resp.text();
  // todas as colunas do contrato v1.1 (mesma lista da UI "Formato do arquivo").
  for (const col of [
    "enunciado",
    "alternativa_a",
    "alternativa_b",
    "alternativa_c",
    "alternativa_d",
    "correta",
    "justificativa_a",
    "justificativa_b",
    "justificativa_c",
    "justificativa_d",
    "fonte",
  ]) {
    expect(corpo).toContain(col);
  }
  // NAO deve ter a coluna assunto (vem do seletor, nao do CSV).
  const headerLinha = corpo.replace(/^﻿/, "").split(/\r?\n/)[0];
  expect(headerLinha.split(",")).not.toContain("assunto");
  // exemplo educa o escape: campo entre aspas contendo virgula, e aspas literais "".
  expect(corpo).toMatch(/"[^"]*,[^"]*"/);
  expect(corpo).toContain('""');
});
