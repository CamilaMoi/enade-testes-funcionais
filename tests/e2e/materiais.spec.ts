import { test, expect, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { promises as fs } from "fs";
import path from "path";
import { SENHA_SEED, EMAIL_ALUNA, loginAluna, loginProfessor } from "./helpers";

// E2E da onda 2 · feature 2: materiais de estudo da turma (contrato v1.4).
// AUTORIDADE NO SERVIDOR: so o professor DONO envia/exclui; so dono ou aluno com inscricao
// ativa lista e le o PDF. Validacao do arquivo: content-type E magic bytes (%PDF-), 20MB.
// Casos:
//  (1) professor envia PDF pela UI (aba "Material de estudo") e ve na lista;
//  (2) aluna inscrita ve o material e o link "Ler" serve o PDF (200 + application/pdf);
//  (3) rejeicoes: nao-PDF 422 (por tipo e por magic bytes), acima de 20MB 413, aluno enviando 403;
//  (4) aluna de FORA da turma: 403 na lista e 403 no arquivo;
//  (5) professor exclui pela UI (modal destrutivo) e o arquivo some do disco.
// Isolamento: a suite cria a PROPRIA turma (nao mexe na turma seed usada em teste manual).
// afterAll: apaga materiais, arquivos, inscricoes, turma e a aluna de fora criada aqui.

const DB_URL =
  process.env.DATABASE_URL ?? "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";
const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });

const BASE = "http://localhost:3100";
const PASTA_MATERIAIS = path.join(process.cwd(), "uploads", "materiais");

const materiaisCriados = new Set<number>();
const turmasCriadas = new Set<number>();
const alunasCriadas = new Set<string>();

let turmaId = 0;
let codigoConvite = "";

// PDF minimo valido o suficiente para o contrato: comeca com %PDF- (magic bytes).
function pdfMinimo(rotulo = "material de teste"): Buffer {
  const corpo = [
    "%PDF-1.4",
    "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
    "2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj",
    `% ${rotulo}`,
    "trailer<</Root 1 0 R>>",
    "%%EOF",
    "",
  ].join("\n");
  return Buffer.from(corpo, "utf-8");
}

// Buffer em memoria acima do limite (20MB + 1KB), com header de PDF valido:
// so o tamanho deve reprovar. Sem fixture gigante no repositorio.
function pdfAcimaDoLimite(): Buffer {
  const limite = 20 * 1024 * 1024;
  const buf = Buffer.alloc(limite + 1024, 0x20);
  buf.write("%PDF-1.4\n", 0, "utf-8");
  return buf;
}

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

const ctxProfessorSeed = (playwright: any) =>
  contextoAutenticado(playwright, "prof@uea.edu.br");
const ctxAlunaSeed = (playwright: any) => contextoAutenticado(playwright, EMAIL_ALUNA);

// Aluna nova que NAO entra na turma da suite: caso do aluno de fora.
async function ctxAlunaDeFora(playwright: any): Promise<APIRequestContext> {
  const email = `aluna-mat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@uea.edu.br`;
  const matricula = `MAT${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(0, 15);
  alunasCriadas.add(email);

  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const ofertas = (await (await ctx.get("/api/cursos/ofertas")).json()) as Array<{ id: number }>;
  const resp = await ctx.post("/api/auth/cadastro", {
    data: {
      tipo: "aluno",
      nome: "Aluna De Fora",
      email,
      senha: SENHA_SEED,
      matricula,
      curso_oferta_id: ofertas[0].id,
    },
  });
  expect(resp.status(), await resp.text()).toBe(201);
  return ctx;
}

// Envia um material pela API (atalho para os casos que nao testam o formulario).
async function enviarMaterialAPI(
  ctx: APIRequestContext,
  titulo: string,
): Promise<{ id: number; tamanho_bytes: number }> {
  const resp = await ctx.post(`/api/turmas/${turmaId}/materiais`, {
    multipart: {
      titulo,
      assunto_id: "",
      arquivo: { name: "apostila.pdf", mimeType: "application/pdf", buffer: pdfMinimo(titulo) },
    },
  });
  const dados = await resp.json();
  expect(resp.status(), JSON.stringify(dados)).toBe(201);
  materiaisCriados.add(dados.id as number);
  return { id: dados.id as number, tamanho_bytes: dados.tamanho_bytes as number };
}

async function arquivoExiste(materialId: number): Promise<boolean> {
  try {
    await fs.stat(path.join(PASTA_MATERIAIS, `${materialId}.pdf`));
    return true;
  } catch {
    return false;
  }
}

test.beforeAll(async ({ playwright }) => {
  const prof = await ctxProfessorSeed(playwright);
  const materias = (await (await prof.get("/api/materias")).json()) as Array<{ id: number }>;
  expect(materias.length, "catalogo de materias do seed").toBeGreaterThan(0);

  const respTurma = await prof.post("/api/turmas", {
    data: { materia_id: materias[0].id, periodo: `MAT${Date.now()}` },
  });
  const criada = await respTurma.json();
  expect(respTurma.status(), JSON.stringify(criada)).toBe(201);
  turmaId = criada.turma.id as number;
  codigoConvite = criada.turma.codigo_convite as string;
  turmasCriadas.add(turmaId);
  await prof.dispose();

  // aluna seed entra na turma da suite
  const aluna = await ctxAlunaSeed(playwright);
  const respEntrar = await aluna.post("/api/turmas/entrar", {
    data: { codigo_convite: codigoConvite },
  });
  expect([200, 201]).toContain(respEntrar.status());
  await aluna.dispose();
});

test("professor envia PDF pela aba Material de estudo e ve na lista", async ({ page }) => {
  await loginProfessor(page);
  await page.goto(`/professor/turmas/${turmaId}`);

  await page.getByRole("tab", { name: "Material de estudo" }).click();
  // o badge "onda 2" nao existe mais em nenhuma das duas visoes
  await expect(page.getByText("onda 2")).toHaveCount(0);
  await expect(page.getByText("Nenhum material ainda")).toBeVisible();

  const titulo = `Apostila E2E ${Date.now()}`;
  await page.getByLabel("Título").fill(titulo);
  await page.getByLabel("Carregar arquivo PDF").setInputFiles({
    name: "apostila.pdf",
    mimeType: "application/pdf",
    buffer: pdfMinimo(titulo),
  });
  await page.getByRole("button", { name: "Enviar material" }).click();

  await expect(page.getByText(titulo).first()).toBeVisible();
  await expect(page.getByRole("status")).toContainText("enviado");

  // registra o id para limpeza e confere que o arquivo foi para o disco
  const lista = (await (await page.request.get(`/api/turmas/${turmaId}/materiais`)).json()) as Array<{
    id: number;
    titulo: string;
    assunto: string | null;
    tamanho_bytes: number;
  }>;
  const material = lista.find((m) => m.titulo === titulo);
  expect(material, "material aparece na lista da API").toBeTruthy();
  materiaisCriados.add(material!.id);
  expect(material!.assunto).toBeNull();
  expect(material!.tamanho_bytes).toBeGreaterThan(0);
  expect(await arquivoExiste(material!.id)).toBe(true);
});

test("aluna inscrita ve o material e abre o PDF inline", async ({ page, playwright }) => {
  const prof = await ctxProfessorSeed(playwright);
  const titulo = `Resumo E2E ${Date.now()}`;
  const material = await enviarMaterialAPI(prof, titulo);
  await prof.dispose();

  await loginAluna(page);
  await page.goto(`/aluno/turmas/${turmaId}`);
  await page.getByRole("tab", { name: "Material de estudo" }).click();
  await expect(page.getByText("onda 2")).toHaveCount(0);

  await expect(page.getByText(titulo)).toBeVisible();
  const link = page.locator(`a[href="/api/materiais/${material.id}/arquivo"]`);
  await expect(link).toBeVisible();
  await expect(link).toHaveText("Ler");
  await expect(link).toHaveAttribute("target", "_blank");

  // o PDF e servido inline com o content-type certo (mesma sessao da aluna)
  const resp = await page.request.get(`/api/materiais/${material.id}/arquivo`);
  expect(resp.status()).toBe(200);
  expect(resp.headers()["content-type"]).toContain("application/pdf");
  expect(resp.headers()["content-disposition"]).toContain("inline");
  const corpo = await resp.body();
  expect(corpo.subarray(0, 5).toString("utf-8")).toBe("%PDF-");
});

test("rejeicoes de envio: nao-PDF 422, acima de 20MB 413, aluno 403", async ({ playwright }) => {
  const prof = await ctxProfessorSeed(playwright);

  // (a) arquivo de texto declarado como texto: 422
  const respTexto = await prof.post(`/api/turmas/${turmaId}/materiais`, {
    multipart: {
      titulo: "Nao e PDF",
      assunto_id: "",
      arquivo: {
        name: "notas.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("isto nao e um pdf", "utf-8"),
      },
    },
  });
  expect(respTexto.status(), await respTexto.text()).toBe(422);

  // (b) content-type MENTINDO que e PDF, bytes de texto: magic bytes reprovam com 422
  const respMentira = await prof.post(`/api/turmas/${turmaId}/materiais`, {
    multipart: {
      titulo: "PDF falso",
      assunto_id: "",
      arquivo: {
        name: "falso.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("PK zip disfarcado", "utf-8"),
      },
    },
  });
  expect(respMentira.status(), await respMentira.text()).toBe(422);

  // (c) acima de 20MB: 413 (buffer em memoria, sem fixture gigante no repo)
  const respGrande = await prof.post(`/api/turmas/${turmaId}/materiais`, {
    multipart: {
      titulo: "Gigante",
      assunto_id: "",
      arquivo: { name: "gigante.pdf", mimeType: "application/pdf", buffer: pdfAcimaDoLimite() },
    },
  });
  expect(respGrande.status(), await respGrande.text()).toBe(413);

  await prof.dispose();

  // (d) aluno enviando material: 403 (rota e de professor)
  const aluna = await ctxAlunaSeed(playwright);
  const respAluna = await aluna.post(`/api/turmas/${turmaId}/materiais`, {
    multipart: {
      titulo: "Aluna tentando",
      assunto_id: "",
      arquivo: { name: "a.pdf", mimeType: "application/pdf", buffer: pdfMinimo() },
    },
  });
  expect(respAluna.status(), await respAluna.text()).toBe(403);
  await aluna.dispose();

  // nada disso criou registro
  const lista = await prisma.material.findMany({ where: { turma_id: turmaId } });
  for (const m of lista) materiaisCriados.add(m.id);
  expect(lista.some((m) => ["Nao e PDF", "PDF falso", "Gigante", "Aluna tentando"].includes(m.titulo))).toBe(
    false,
  );
});

test("aluna de fora da turma nao lista nem baixa o material", async ({ playwright }) => {
  const prof = await ctxProfessorSeed(playwright);
  const material = await enviarMaterialAPI(prof, `Restrito ${Date.now()}`);
  await prof.dispose();

  const deFora = await ctxAlunaDeFora(playwright);
  const respLista = await deFora.get(`/api/turmas/${turmaId}/materiais`);
  expect([403, 404]).toContain(respLista.status());

  const respArquivo = await deFora.get(`/api/materiais/${material.id}/arquivo`);
  expect([403, 404]).toContain(respArquivo.status());
  await deFora.dispose();
});

test("professor exclui pela UI e o arquivo some do disco", async ({ page, playwright }) => {
  const prof = await ctxProfessorSeed(playwright);
  const titulo = `Para excluir ${Date.now()}`;
  const material = await enviarMaterialAPI(prof, titulo);
  await prof.dispose();
  expect(await arquivoExiste(material.id)).toBe(true);

  await loginProfessor(page);
  await page.goto(`/professor/turmas/${turmaId}`);
  await page.getByRole("tab", { name: "Material de estudo" }).click();
  await expect(page.getByText(titulo).first()).toBeVisible();

  await page.getByRole("button", { name: `Excluir material ${titulo}` }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole("button", { name: "Excluir material", exact: true }).click();

  await expect(page.getByText(titulo)).toHaveCount(0);
  expect(await arquivoExiste(material.id)).toBe(false);

  const registro = await prisma.material.findUnique({ where: { id: material.id } });
  expect(registro).toBeNull();
  materiaisCriados.delete(material.id);
});

test.afterAll(async () => {
  for (const turma of turmasCriadas) {
    const materiais = await prisma.material.findMany({ where: { turma_id: turma } });
    for (const m of materiais) materiaisCriados.add(m.id);
  }
  for (const id of materiaisCriados) {
    await prisma.material.deleteMany({ where: { id } });
    await fs.unlink(path.join(PASTA_MATERIAIS, `${id}.pdf`)).catch(() => undefined);
  }
  for (const turma of turmasCriadas) {
    await prisma.inscricao.deleteMany({ where: { turma_id: turma } });
    await prisma.turma.deleteMany({ where: { id: turma } });
  }
  for (const email of alunasCriadas) {
    const u = await prisma.usuario.findUnique({ where: { email } });
    if (!u) continue;
    await prisma.inscricao.deleteMany({ where: { aluno_id: u.id } });
    await prisma.aluno.deleteMany({ where: { usuario_id: u.id } });
    await prisma.usuario.deleteMany({ where: { id: u.id } });
  }
  await prisma.$disconnect();
});
