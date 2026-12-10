import { test, expect, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { promises as fs } from "fs";
import path from "path";
import AdmZip from "adm-zip";
import { SENHA_SEED, login, loginProfessor } from "./helpers";

// E2E da rodada R6: TIPOS DE QUESTAO (discursiva com correcao manual) e IMAGENS.
//  (1) professor cria uma questao discursiva com resposta_esperada pela UI e anexa uma imagem
//      (PNG minima gerada aqui) no detalhe da questao;
//  (2) gera uma prova MISTA pela UI (toggle "incluir discursivas" ligado) e publica;
//  (3) a aluna faz a prova: marca a objetiva, escreve a discursiva (autosave sobrevive a um
//      refresh), ve a imagem no enunciado e entrega;
//  (4) pos-prazo (time-travel no banco) o resultado dela mostra "aguardando correcao do
//      professor" e a nota da tentativa continua null;
//  (5) o professor abre a fila de correcao, da nota 80 com comentario, e o servidor recalcula
//      a nota da tentativa (objetiva certa 100 + discursiva 80 = 90);
//  (6) a aluna ve a nota 90, o comentario e a resposta esperada na correcao;
//  (7) no dashboard, discursiva com nota 80 conta como CERTA (>= 60) e a serie por aluno traz
//      aluno_id; (8) imagem da questao da 403 para aluno que nao faz a prova;
//  (9) toggle desligado sorteia so multipla escolha;
//  (10-17) import: CSV com coluna tipo (misto, rejeicao de discursiva sem resposta_esperada,
//      CSV antigo sem as colunas novas) e pacote .zip com imagens (import ok, imagem faltando,
//      zip sem csv, CSV puro com coluna imagem, path traversal bloqueado).
// Isolamento: a suite cria a PROPRIA turma, os PROPRIOS assuntos e as proprias questoes.
// afterAll: limpeza cirurgica (respostas, tentativas, provas, questoes, assuntos, inscricoes,
// turma, usuarios e os arquivos de imagem gravados no volume).

const DB_URL =
  process.env.DATABASE_URL ?? "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";
const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });

const BASE = "http://localhost:3100";
const PASTA_IMAGENS = path.join(process.cwd(), "uploads", "questoes");

// PNG 1x1 valido (magic bytes 89 50 4E 47 ...): fixture de imagem gerada no proprio teste.
const PNG_MINIMO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const provasCriadas = new Set<number>();
const turmasCriadas = new Set<number>();
const assuntosCriados = new Set<number>();
const alunosCriados = new Set<string>();

let turmaId = 0;
let cursoId = 0;
let codigoConvite = "";
// assunto exclusivo da prova (pool controlado: 1 multipla escolha + 1 discursiva).
let assuntoProva = 0;
let nomeAssuntoProva = "";
// assunto exclusivo dos testes de import (CSV e zip).
let assuntoImport = 0;

let questaoMcId = 0;
let textoAlternativaCorreta = "";
let questaoDiscursivaId = 0;
let provaId = 0;
let tentativaId = 0;

let aluna: { ctx: APIRequestContext; email: string; nome: string; id: number };

const ENUNCIADO_DISCURSIVA = `Explique, com suas palavras, a diferenca entre pilha e fila (R6 ${Date.now()})`;
const RESPOSTA_ESPERADA =
  "Espera-se que o aluno diga que pilha e LIFO e fila e FIFO, citando um uso de cada.";
const TEXTO_DA_ALUNA =
  "A pilha atende LIFO, o ultimo a entrar sai primeiro, como a pilha de chamadas. A fila atende FIFO, o primeiro a entrar sai primeiro, como uma fila de impressao.";
const COMENTARIO_PROFESSOR = "Boa resposta, faltou citar complexidade das operacoes.";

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

// Cadastra um aluno novo e (por padrao) o inscreve na turma da suite.
async function alunoNovo(
  playwright: any,
  rotulo: string,
  entrarNaTurma = true,
): Promise<{ ctx: APIRequestContext; email: string; nome: string; id: number }> {
  const carimbo = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `aluno-r6-${carimbo}@uea.edu.br`;
  const matricula = `R6${carimbo}`.slice(0, 15);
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

  if (entrarNaTurma) {
    const entrar = await ctx.post("/api/turmas/entrar", { data: { codigo_convite: codigoConvite } });
    expect([200, 201]).toContain(entrar.status());
  }
  return { ctx, email, nome, id: cad.usuario.id as number };
}

// Multipart do import (CSV ou ZIP: a rota decide pelos magic bytes).
async function importar(
  ctx: APIRequestContext,
  assuntoId: number,
  nome: string,
  buffer: Buffer,
  mimeType: string,
): Promise<{ status: number; body: any }> {
  const resp = await ctx.post("/api/questoes/importar", {
    multipart: {
      assunto_id: String(assuntoId),
      arquivo: { name: nome, mimeType, buffer },
    },
  });
  return { status: resp.status(), body: await resp.json().catch(() => ({})) };
}

// ZIP "cru" (metodo stored), montado a mao para poder criar nomes que uma lib de zip
// sanitiza na escrita (o caso de path traversal). Formato: local headers + diretorio
// central + EOCD, tudo sem compressao.
// CRC32 (polinomio 0xEDB88320) proprio: evita depender de zlib.crc32, que so existe em
// versoes recentes do Node e nem sempre esta nos tipos.
function crc32(dados: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < dados.length; i++) {
    c ^= dados[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function zipCru(entradas: { nome: string; dados: Buffer }[]): Buffer {
  const locais: Buffer[] = [];
  const centrais: Buffer[] = [];
  let offset = 0;
  for (const { nome, dados } of entradas) {
    const nomeBuf = Buffer.from(nome, "utf-8");
    const crc = crc32(dados);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dados.length, 18);
    local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nomeBuf.length, 26);
    locais.push(local, nomeBuf, dados);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dados.length, 20);
    central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(nomeBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrais.push(central, nomeBuf);
    offset += local.length + nomeBuf.length + dados.length;
  }
  const corpoLocais = Buffer.concat(locais);
  const corpoCentrais = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(entradas.length, 8);
  fim.writeUInt16LE(entradas.length, 10);
  fim.writeUInt32LE(corpoCentrais.length, 12);
  fim.writeUInt32LE(corpoLocais.length, 16);
  return Buffer.concat([corpoLocais, corpoCentrais, fim]);
}

function zipDe(entradas: { nome: string; dados: Buffer }[]): Buffer {
  const zip = new AdmZip();
  for (const e of entradas) zip.addFile(e.nome, e.dados);
  return zip.toBuffer();
}

// CSV com BOM ausente e separador virgula (o parser detecta sozinho).
function csvDe(linhas: string[]): Buffer {
  return Buffer.from(linhas.join("\n"), "utf-8");
}

// ---------------------------------------------------------------------------
// Setup e limpeza
// ---------------------------------------------------------------------------

test.beforeAll(async ({ playwright }) => {
  const prof = await ctxProfessor(playwright);

  const materias = (await (await prof.get("/api/materias")).json()) as Array<{ id: number }>;
  expect(materias.length, "catalogo de materias do seed").toBeGreaterThan(0);

  const respTurma = await prof.post("/api/turmas", {
    data: { materia_id: materias[0].id, periodo: `R6-${Date.now()}` },
  });
  const criada = await respTurma.json();
  expect(respTurma.status(), JSON.stringify(criada)).toBe(201);
  turmaId = criada.turma.id as number;
  codigoConvite = criada.turma.codigo_convite as string;
  turmasCriadas.add(turmaId);

  const detalhe = await (await prof.get(`/api/turmas/${turmaId}`)).json();
  cursoId = detalhe.turma.curso_id as number;

  // assuntos proprios: pool controlado (sem questao do seed entrando no sorteio).
  nomeAssuntoProva = `R6 Prova ${Date.now()}`;
  const a1 = await prisma.assunto.create({
    data: { curso_id: cursoId, nome: nomeAssuntoProva },
  });
  assuntoProva = a1.id;
  assuntosCriados.add(a1.id);

  const a2 = await prisma.assunto.create({
    data: { curso_id: cursoId, nome: `R6 Import ${Date.now()}` },
  });
  assuntoImport = a2.id;
  assuntosCriados.add(a2.id);

  // a unica questao de multipla escolha do pool, com textos reconheciveis na tela.
  textoAlternativaCorreta = "Pilha usa LIFO e fila usa FIFO";
  const respMc = await prof.post("/api/questoes", {
    data: {
      tipo: "multipla_escolha",
      assunto_id: assuntoProva,
      enunciado: "Qual afirmacao sobre pilha e fila esta correta?",
      fonte: "R6",
      correta: 2,
      alternativas: [
        { ordem: 1, texto: "As duas usam FIFO", justificativa: "Pilha nao e FIFO." },
        { ordem: 2, texto: textoAlternativaCorreta, justificativa: "Correto." },
        { ordem: 3, texto: "As duas usam LIFO", justificativa: "Fila nao e LIFO." },
        { ordem: 4, texto: "Nenhuma tem ordem definida", justificativa: "Ambas tem ordem." },
      ],
    },
  });
  const mc = await respMc.json();
  expect(respMc.status(), JSON.stringify(mc)).toBe(201);
  questaoMcId = mc.id as number;

  aluna = await alunoNovo(playwright, "Aluna R6");

  await prof.dispose();
});

test.afterAll(async () => {
  // arquivos de imagem gravados pelas questoes desta suite
  const comImagem = await prisma.questao.findMany({
    where: { assunto_id: { in: Array.from(assuntosCriados) }, imagem_url: { not: null } },
    select: { imagem_url: true },
  });
  for (const q of comImagem) {
    if (!q.imagem_url) continue;
    await fs.unlink(path.join(PASTA_IMAGENS, path.basename(q.imagem_url))).catch(() => undefined);
  }

  for (const turma of Array.from(turmasCriadas)) {
    const provas = await prisma.prova.findMany({ where: { turma_id: turma }, select: { id: true } });
    for (const p of provas) provasCriadas.add(p.id);
  }
  for (const prova of Array.from(provasCriadas)) {
    const tentativas = await prisma.tentativa.findMany({
      where: { prova_id: prova },
      select: { id: true },
    });
    const ids = tentativas.map((t) => t.id);
    if (ids.length > 0) {
      await prisma.resposta.deleteMany({ where: { tentativa_id: { in: ids } } });
      await prisma.tentativa.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.provaQuestao.deleteMany({ where: { prova_id: prova } });
    await prisma.provaAssunto.deleteMany({ where: { prova_id: prova } });
    await prisma.prova.deleteMany({ where: { id: prova } });
  }
  for (const turma of Array.from(turmasCriadas)) {
    await prisma.inscricao.deleteMany({ where: { turma_id: turma } });
    await prisma.material.deleteMany({ where: { turma_id: turma } });
    await prisma.turma.deleteMany({ where: { id: turma } });
  }
  for (const assunto of Array.from(assuntosCriados)) {
    const questoes = await prisma.questao.findMany({
      where: { assunto_id: assunto },
      select: { id: true },
    });
    const ids = questoes.map((q) => q.id);
    if (ids.length > 0) {
      await prisma.resposta.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.alternativa.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.questao.deleteMany({ where: { id: { in: ids } } });
    }
    await prisma.provaAssunto.deleteMany({ where: { assunto_id: assunto } });
    await prisma.material.updateMany({
      where: { assunto_id: assunto },
      data: { assunto_id: null },
    });
    await prisma.assunto.deleteMany({ where: { id: assunto } });
  }
  for (const email of Array.from(alunosCriados)) {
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
  await prisma.$disconnect();
});

// ===========================================================================
// Fluxo ponta a ponta da discursiva com imagem (ordem importa: modo serial).
// ===========================================================================
test.describe.configure({ mode: "serial" });

test("professor cria questao discursiva com resposta esperada e anexa imagem pela UI", async ({
  page,
}) => {
  await loginProfessor(page);
  await page.goto("/professor/questoes");

  await page.getByRole("button", { name: "Nova questão" }).click();
  const dialogo = page.getByRole("dialog", { name: "Nova questão" });
  await expect(dialogo).toBeVisible();

  await dialogo.getByLabel("Tipo de questão").selectOption("discursiva");
  await dialogo.getByLabel("Assunto da questão").selectOption(String(assuntoProva));
  await dialogo.getByLabel("Enunciado").fill(ENUNCIADO_DISCURSIVA);
  await dialogo.getByLabel("Resposta esperada").fill(RESPOSTA_ESPERADA);
  await dialogo.getByRole("button", { name: "Criar questão" }).click();

  // a criacao abre o detalhe da questao nova (caminho natural para anexar a imagem)
  const detalhe = page.getByRole("dialog", { name: "Detalhe da questão" });
  await expect(detalhe).toBeVisible();
  await expect(detalhe).toContainText(RESPOSTA_ESPERADA);

  const noBanco = await prisma.questao.findFirstOrThrow({
    where: { assunto_id: assuntoProva, tipo: "discursiva" },
  });
  questaoDiscursivaId = noBanco.id;
  expect(noBanco.resposta_esperada).toBe(RESPOSTA_ESPERADA);
  expect(noBanco.imagem_url).toBeNull();
  // discursiva nasce sem alternativa nenhuma
  expect(await prisma.alternativa.count({ where: { questao_id: noBanco.id } })).toBe(0);

  // anexa a imagem: o input aceita o arquivo e o servidor valida por magic bytes
  await detalhe
    .locator('input[aria-label="Anexar imagem"]')
    .setInputFiles({ name: "grafico.png", mimeType: "image/png", buffer: PNG_MINIMO });

  await expect(detalhe.getByRole("img", { name: "Imagem da questão" })).toBeVisible();
  await expect(detalhe.getByRole("button", { name: "Remover imagem" })).toBeVisible();

  const comImagem = await prisma.questao.findUniqueOrThrow({ where: { id: questaoDiscursivaId } });
  expect(comImagem.imagem_url).toBe(`questoes/${questaoDiscursivaId}.png`);
  const noDisco = await fs.stat(path.join(PASTA_IMAGENS, `${questaoDiscursivaId}.png`));
  expect(noDisco.size).toBe(PNG_MINIMO.byteLength);
});

test("professor gera prova mista pela UI com o toggle de discursivas ligado e publica", async ({
  page,
}) => {
  await loginProfessor(page);
  await page.goto(`/professor/turmas/${turmaId}`);

  await page.getByRole("button", { name: "Criar prova" }).click();
  const modal = page.getByRole("dialog", { name: "Criar prova" });
  const titulo = `Prova R6 ${Date.now()}`;
  await modal.getByLabel("Título").fill(titulo);
  await modal
    .getByLabel("Prazo (data e hora)")
    .fill(paraDatetimeLocal(new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)));
  await modal.getByLabel("Tempo (min)").fill("60");
  await modal.getByLabel("Adicionar assunto").selectOption(String(assuntoProva));
  await modal.getByLabel(`Quantidade de ${nomeAssuntoProva}`).fill("2");

  // o toggle nasce ligado (prova mista)
  await expect(modal.getByLabel("Incluir questões discursivas")).toBeChecked();
  await modal.getByRole("button", { name: "Gerar prova" }).click();

  await page.waitForURL(/\/professor\/turmas\/\d+\/provas\/\d+$/);
  provaId = Number(page.url().split("/").pop());
  provasCriadas.add(provaId);

  // o preview do professor mostra a discursiva com o guia de correcao e a imagem
  await expect(page.getByText("Discursiva").first()).toBeVisible();
  await expect(page.getByText("Resposta esperada").first()).toBeVisible();
  await expect(page.getByText(RESPOSTA_ESPERADA)).toBeVisible();
  await expect(page.getByRole("img", { name: "Imagem da questão" })).toBeVisible();

  const questoes = await prisma.provaQuestao.findMany({
    where: { prova_id: provaId },
    include: { questao: { select: { id: true, tipo: true } } },
  });
  expect(questoes).toHaveLength(2);
  expect(questoes.map((q) => q.questao.tipo).sort()).toEqual(["discursiva", "multipla_escolha"]);

  await page.getByRole("button", { name: "Publicar" }).click();
  await page.waitForURL(`**/professor/turmas/${turmaId}`);
  const noBanco = await prisma.prova.findUniqueOrThrow({ where: { id: provaId } });
  expect(noBanco.status).toBe("publicada");
});

test("aluna responde objetiva e discursiva, o texto sobrevive ao refresh, e entrega", async ({
  page,
}) => {
  // beforeunload da prova: aceita o dialogo para o reload realmente acontecer
  page.on("dialog", (d) => void d.accept());

  await login(page, aluna.email, SENHA_SEED, "aluno");
  await page.goto(`/aluno/turmas/${turmaId}`);
  await page.getByRole("button", { name: "Iniciar prova" }).first().click();
  // a tela confirma antes de comecar o cronometro
  await page
    .getByRole("dialog", { name: "Iniciar prova?" })
    .getByRole("button", { name: "Iniciar", exact: true })
    .click();
  await page.waitForURL(/\/aluno\/provas\/\d+$/);
  tentativaId = Number(page.url().split("/").pop());

  // as questoes vem em ordem sorteada: descobre qual e a discursiva percorrendo a lista
  let ordemDiscursiva = 0;
  for (const ordem of [1, 2]) {
    await page.getByRole("button", { name: `Questão ${ordem}` }).click();
    const campo = page.getByLabel("Sua resposta");
    if ((await campo.count()) > 0) {
      ordemDiscursiva = ordem;
      // a imagem do enunciado aparece pro aluno (servida pela API, com autorizacao)
      await expect(page.getByRole("img", { name: "Imagem da questão" })).toBeVisible();
      await campo.fill(TEXTO_DA_ALUNA);
      await expect(page.getByText(`${TEXTO_DA_ALUNA.length} de 5000 caracteres`)).toBeVisible();
    } else {
      await page.locator("label", { hasText: textoAlternativaCorreta }).click();
    }
  }
  expect(ordemDiscursiva, "a prova mista tem uma discursiva").toBeGreaterThan(0);

  // autosave: o estado da topbar confirma a gravacao no servidor
  await expect(page.getByText("· salvo")).toBeVisible();

  // ... e o texto sobrevive a um refresh (o servidor devolve a resposta salva)
  await page.reload();
  await page.getByRole("button", { name: `Questão ${ordemDiscursiva}` }).click();
  await expect(page.getByLabel("Sua resposta")).toHaveValue(TEXTO_DA_ALUNA);

  const salva = await prisma.resposta.findFirstOrThrow({
    where: { tentativa_id: tentativaId, questao_id: questaoDiscursivaId },
  });
  expect(salva.texto).toBe(TEXTO_DA_ALUNA);

  // entrega: a discursiva com texto conta como respondida, entao o botao libera
  await page.getByRole("button", { name: "Questão 2" }).click();
  await page.getByRole("button", { name: "Entregar" }).first().click();
  const confirmar = page.getByRole("dialog", { name: "Entregar prova?" });
  await confirmar.getByRole("button", { name: "Entregar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Prova entregue" })).toBeVisible();

  const tentativa = await prisma.tentativa.findUniqueOrThrow({ where: { id: tentativaId } });
  expect(tentativa.status).toBe("entregue");
  // nota fica NULL: falta a correcao manual da discursiva
  expect(tentativa.nota).toBeNull();
});

test("pos-prazo, o resultado da aluna mostra que aguarda a correcao do professor", async ({
  page,
}) => {
  // TIME-TRAVEL: o prazo vence.
  await prisma.prova.update({
    where: { id: provaId },
    data: { prazo: new Date(Date.now() - 60 * 60 * 1000) },
  });

  const resp = await aluna.ctx.get(`/api/tentativas/${tentativaId}/resultado`);
  expect(resp.status(), "resultado sem correcao completa nao inventa nota").toBe(409);

  await login(page, aluna.email, SENHA_SEED, "aluno");
  await page.goto(`/aluno/resultados/${tentativaId}`);
  await expect(
    page.getByRole("heading", { name: "Aguardando correção do professor" }),
  ).toBeVisible();

  // e o historico da turma diz o mesmo
  await page.goto(`/aluno/historico/${turmaId}`);
  await expect(page.getByText("aguardando correção do professor")).toBeVisible();
});

test("professor corrige a discursiva na fila e o servidor recalcula a nota da tentativa", async ({
  page,
}) => {
  await loginProfessor(page);

  // o card da prova ganha o badge de pendencia, que leva a fila
  await page.goto(`/professor/turmas/${turmaId}`);
  await page.getByRole("button", { name: "1 correção pendente" }).click();
  await page.waitForURL(`**/professor/provas/${provaId}/correcoes`);

  const item = page.locator(`[data-teste="correcao-${tentativaId}-${questaoDiscursivaId}"]`);
  await expect(item).toBeVisible();
  await expect(item).toContainText(aluna.nome);
  await expect(item).toContainText(TEXTO_DA_ALUNA);
  await expect(item).toContainText(RESPOSTA_ESPERADA);

  await item.locator('input[type="number"]').fill("80");
  await item.locator("textarea").fill(COMENTARIO_PROFESSOR);
  await item.getByRole("button", { name: "Salvar correção" }).click();

  await expect(page.locator('[data-teste="pendentes-correcao"]')).toHaveText("Tudo corrigido");

  const resposta = await prisma.resposta.findFirstOrThrow({
    where: { tentativa_id: tentativaId, questao_id: questaoDiscursivaId },
  });
  expect(Number(resposta.nota_manual)).toBe(80);
  expect(resposta.comentario_professor).toBe(COMENTARIO_PROFESSOR);
  expect(resposta.corrigida_em).not.toBeNull();

  // nota composta: objetiva certa (100) + discursiva (80), media = 90
  const tentativa = await prisma.tentativa.findUniqueOrThrow({ where: { id: tentativaId } });
  expect(Number(tentativa.nota)).toBe(90);
});

test("aluna ve a nota recalculada, o comentario e a resposta esperada na correcao", async ({
  page,
}) => {
  const resp = await aluna.ctx.get(`/api/tentativas/${tentativaId}/resultado`);
  const resultado = await resp.json();
  expect(resp.status(), JSON.stringify(resultado)).toBe(200);
  expect(resultado.nota).toBe(90);
  // discursiva com 80 (>= 60) conta como certa: 2 certas, 0 erradas
  expect(resultado.certas).toBe(2);
  expect(resultado.erradas).toBe(0);

  await login(page, aluna.email, SENHA_SEED, "aluno");
  await page.goto(`/aluno/resultados/${tentativaId}`);
  await expect(page.locator('[data-teste="nota-final"]')).toContainText("90");

  await page.getByRole("button", { name: "Ver correção e gabarito" }).click();
  await page.waitForURL(`**/aluno/resultados/${tentativaId}/correcao`);

  // navega ate a discursiva na sidebar da correcao
  await page.getByRole("button", { name: /Questão \d, (acertou|errou)/ }).first().click();
  const paginaTemDiscursiva = page.getByText("Nota do professor: 80");
  if ((await paginaTemDiscursiva.count()) === 0) {
    await page.getByRole("button", { name: /Questão 2/ }).click();
  }
  await expect(page.getByText("Nota do professor: 80")).toBeVisible();
  await expect(page.getByText(TEXTO_DA_ALUNA)).toBeVisible();
  await expect(page.getByText(RESPOSTA_ESPERADA)).toBeVisible();
  await expect(page.getByText(COMENTARIO_PROFESSOR)).toBeVisible();
  await expect(page.getByRole("img", { name: "Imagem da questão" })).toBeVisible();
});

test("dashboard conta a discursiva corrigida como certa e a serie por aluno traz aluno_id", async ({
  playwright,
}) => {
  const prof = await ctxProfessor(playwright);

  const respQuestao = await prof.get(`/api/stats/provas/${provaId}?por=questao`);
  const porQuestao = await respQuestao.json();
  expect(respQuestao.status(), JSON.stringify(porQuestao)).toBe(200);
  expect(porQuestao.pendentes_correcao).toBe(0);
  expect(porQuestao.kpis.media).toBe(90);
  // nota 80 na discursiva = acerto: nenhuma questao tem erro
  expect(porQuestao.series.map((s: { pct_erro: number }) => s.pct_erro)).toEqual([0, 0]);

  const respAluno = await prof.get(`/api/stats/provas/${provaId}?por=aluno`);
  const porAluno = await respAluno.json();
  expect(respAluno.status()).toBe(200);
  expect(porAluno.series).toHaveLength(1);
  expect(porAluno.series[0].aluno_id).toBe(aluna.id);
  expect(porAluno.series[0].pct_erro).toBe(0);

  await prof.dispose();
});

test("imagem da questao: 403 para aluno que nao faz a prova, 200 para quem faz", async ({
  playwright,
}) => {
  const deFora = await alunoNovo(playwright, "Aluno de fora", false);

  const respFora = await deFora.ctx.get(`/api/questoes/${questaoDiscursivaId}/imagem`);
  expect(respFora.status()).toBe(403);

  const respAluna = await aluna.ctx.get(`/api/questoes/${questaoDiscursivaId}/imagem`);
  expect(respAluna.status()).toBe(200);
  expect(respAluna.headers()["content-type"]).toBe("image/png");

  await deFora.ctx.dispose();
});

test("toggle desligado sorteia so questao de multipla escolha", async ({ playwright }) => {
  const prof = await ctxProfessor(playwright);
  const resp = await prof.post("/api/provas", {
    data: {
      turma_id: turmaId,
      titulo: `Prova R6 so objetiva ${Date.now()}`,
      prazo: emISO(2 * 24 * 60 * 60 * 1000),
      duracao_min: 30,
      total_questoes: 1,
      permitir_repetidas: true,
      incluir_discursivas: false,
      assuntos: [{ assunto_id: assuntoProva, quantidade: 1 }],
    },
  });
  const criada = await resp.json();
  expect(resp.status(), JSON.stringify(criada)).toBe(201);
  provasCriadas.add(criada.id as number);
  expect(criada.questoes).toHaveLength(1);
  expect(criada.questoes[0].tipo).toBe("multipla_escolha");
  expect(criada.questoes[0].id).toBe(questaoMcId);

  await prof.dispose();
});

// ===========================================================================
// Import por CSV e por pacote .zip
// ===========================================================================

const HEADER_ANTIGO =
  "enunciado,alternativa_a,alternativa_b,alternativa_c,alternativa_d,correta,justificativa_a,justificativa_b,justificativa_c,justificativa_d,fonte";
const HEADER_NOVO = `${HEADER_ANTIGO},tipo,resposta_esperada,imagem`;

function linhaMc(enunciado: string, extras = ""): string {
  return `${enunciado},A1,A2,A3,A4,B,J1,J2,J3,J4,R6${extras}`;
}

test("CSV misto importa multipla escolha e discursiva na mesma planilha", async ({ playwright }) => {
  const prof = await ctxProfessor(playwright);
  const marca = `MISTO ${Date.now()}`;
  const arquivo = csvDe([
    HEADER_NOVO,
    linhaMc(`Objetiva ${marca}`, ",multipla_escolha,,"),
    `Discursiva ${marca},,,,,,,,,,R6,discursiva,Espera-se a definicao de LIFO e FIFO,`,
  ]);

  const { status, body } = await importar(
    prof,
    assuntoImport,
    "misto.csv",
    arquivo,
    "text/csv",
  );
  expect(status, JSON.stringify(body)).toBe(200);
  expect(body.importadas).toBe(2);
  expect(body.rejeitadas).toEqual([]);

  const discursiva = await prisma.questao.findFirstOrThrow({
    where: { assunto_id: assuntoImport, enunciado: `Discursiva ${marca}` },
  });
  expect(discursiva.tipo).toBe("discursiva");
  expect(discursiva.resposta_esperada).toBe("Espera-se a definicao de LIFO e FIFO");
  expect(await prisma.alternativa.count({ where: { questao_id: discursiva.id } })).toBe(0);

  const objetiva = await prisma.questao.findFirstOrThrow({
    where: { assunto_id: assuntoImport, enunciado: `Objetiva ${marca}` },
  });
  expect(objetiva.tipo).toBe("multipla_escolha");
  expect(await prisma.alternativa.count({ where: { questao_id: objetiva.id } })).toBe(4);

  await prof.dispose();
});

test("discursiva sem resposta_esperada e discursiva com alternativa sao rejeitadas com motivo", async ({
  playwright,
}) => {
  const prof = await ctxProfessor(playwright);
  const marca = `REJEITA ${Date.now()}`;
  const arquivo = csvDe([
    HEADER_NOVO,
    `Sem guia ${marca},,,,,,,,,,R6,discursiva,,`,
    `Com alternativa ${marca},A1,,,,,,,,,R6,discursiva,Guia qualquer,`,
    `Tipo torto ${marca},,,,,,,,,,R6,dissertativa,Guia,`,
  ]);

  const { status, body } = await importar(
    prof,
    assuntoImport,
    "rejeita.csv",
    arquivo,
    "text/csv",
  );
  expect(status, JSON.stringify(body)).toBe(200);
  expect(body.importadas).toBe(0);
  expect(body.rejeitadas).toHaveLength(3);
  expect(body.rejeitadas[0]).toMatchObject({ linha: 2 });
  expect(body.rejeitadas[0].motivo).toMatch(/resposta esperada/i);
  expect(body.rejeitadas[1]).toMatchObject({ linha: 3 });
  expect(body.rejeitadas[1].motivo).toMatch(/alternativas/i);
  expect(body.rejeitadas[2]).toMatchObject({ linha: 4 });
  expect(body.rejeitadas[2].motivo).toMatch(/tipo/i);

  await prof.dispose();
});

test("CSV antigo, sem as colunas novas, importa tudo como multipla escolha", async ({
  playwright,
}) => {
  const prof = await ctxProfessor(playwright);
  const marca = `ANTIGO ${Date.now()}`;
  const arquivo = csvDe([HEADER_ANTIGO, linhaMc(`Retro ${marca}`)]);

  const { status, body } = await importar(
    prof,
    assuntoImport,
    "antigo.csv",
    arquivo,
    "text/csv",
  );
  expect(status, JSON.stringify(body)).toBe(200);
  expect(body.importadas).toBe(1);

  const q = await prisma.questao.findFirstOrThrow({
    where: { assunto_id: assuntoImport, enunciado: `Retro ${marca}` },
  });
  expect(q.tipo).toBe("multipla_escolha");
  expect(q.resposta_esperada).toBeNull();
  expect(q.imagem_url).toBeNull();

  await prof.dispose();
});

test("CSV puro com a coluna imagem preenchida rejeita a linha pedindo o .zip", async ({
  playwright,
}) => {
  const prof = await ctxProfessor(playwright);
  const marca = `SEM ZIP ${Date.now()}`;
  const arquivo = csvDe([HEADER_NOVO, linhaMc(`Com imagem ${marca}`, ",multipla_escolha,,q1.png")]);

  const { status, body } = await importar(prof, assuntoImport, "sozinho.csv", arquivo, "text/csv");
  expect(status, JSON.stringify(body)).toBe(200);
  expect(body.importadas).toBe(0);
  expect(body.rejeitadas).toHaveLength(1);
  expect(body.rejeitadas[0].motivo).toMatch(/\.zip/i);

  await prof.dispose();
});

test("pacote .zip importa a questao com a imagem e avisa sobre imagem orfa", async ({
  playwright,
}) => {
  const prof = await ctxProfessor(playwright);
  const marca = `ZIP ${Date.now()}`;
  const csv = csvDe([
    HEADER_NOVO,
    linhaMc(`Com figura ${marca}`, ",multipla_escolha,,Q1.PNG"),
  ]);
  const pacote = zipDe([
    { nome: "planilha.csv", dados: csv },
    // subpasta + caixa diferente: o casamento e por nome, sem caminho e sem case
    { nome: "imagens/q1.png", dados: PNG_MINIMO },
    { nome: "imagens/sobrando.png", dados: PNG_MINIMO },
  ]);

  const { status, body } = await importar(
    prof,
    assuntoImport,
    "pacote.zip",
    pacote,
    "application/zip",
  );
  expect(status, JSON.stringify(body)).toBe(200);
  expect(body.importadas).toBe(1);
  expect(body.rejeitadas).toEqual([]);
  expect(body.aviso ?? "").toMatch(/sobrando\.png/);

  const q = await prisma.questao.findFirstOrThrow({
    where: { assunto_id: assuntoImport, enunciado: `Com figura ${marca}` },
  });
  expect(q.imagem_url).toBe(`questoes/${q.id}.png`);
  const noDisco = await fs.stat(path.join(PASTA_IMAGENS, `${q.id}.png`));
  expect(noDisco.size).toBe(PNG_MINIMO.byteLength);

  // e a imagem e servida pela API para o professor do curso
  const respImagem = await prof.get(`/api/questoes/${q.id}/imagem`);
  expect(respImagem.status()).toBe(200);
  expect(respImagem.headers()["content-type"]).toBe("image/png");

  await prof.dispose();
});

test("no .zip, linha com imagem ausente ou invalida e rejeitada sem derrubar as outras", async ({
  playwright,
}) => {
  const prof = await ctxProfessor(playwright);
  const marca = `ZIP PARCIAL ${Date.now()}`;
  const csv = csvDe([
    HEADER_NOVO,
    linhaMc(`Faltando ${marca}`, ",multipla_escolha,,nao-existe.png"),
    linhaMc(`Corrompida ${marca}`, ",multipla_escolha,,quebrada.png"),
    linhaMc(`Boa ${marca}`, ",multipla_escolha,,ok.png"),
  ]);
  const pacote = zipDe([
    { nome: "planilha.csv", dados: csv },
    { nome: "quebrada.png", dados: Buffer.from("isto nao e uma imagem") },
    { nome: "ok.png", dados: PNG_MINIMO },
  ]);

  const { status, body } = await importar(
    prof,
    assuntoImport,
    "parcial.zip",
    pacote,
    "application/zip",
  );
  expect(status, JSON.stringify(body)).toBe(200);
  expect(body.importadas).toBe(1);
  expect(body.rejeitadas).toHaveLength(2);
  expect(body.rejeitadas[0]).toMatchObject({ linha: 2 });
  expect(body.rejeitadas[0].motivo).toMatch(/não está no \.zip/i);
  expect(body.rejeitadas[1]).toMatchObject({ linha: 3 });
  expect(body.rejeitadas[1].motivo).toMatch(/inválida/i);

  const boa = await prisma.questao.findFirstOrThrow({
    where: { assunto_id: assuntoImport, enunciado: `Boa ${marca}` },
  });
  expect(boa.imagem_url).toBe(`questoes/${boa.id}.png`);

  await prof.dispose();
});

test("zip sem csv da 422 e zip com path traversal e bloqueado", async ({ playwright }) => {
  const prof = await ctxProfessor(playwright);

  const semCsv = zipDe([{ nome: "so-imagem.png", dados: PNG_MINIMO }]);
  const respSemCsv = await importar(
    prof,
    assuntoImport,
    "sem-csv.zip",
    semCsv,
    "application/zip",
  );
  expect(respSemCsv.status).toBe(422);
  expect(respSemCsv.body.erro).toMatch(/\.csv/i);

  // entrada com ".." (zip slip): montada com um zip cru, porque a lib sanitiza na escrita
  const comTraversal = zipCru([
    { nome: "planilha.csv", dados: csvDe([HEADER_NOVO, linhaMc("Traversal", ",,,")]) },
    { nome: "../evil.png", dados: PNG_MINIMO },
  ]);
  const respTraversal = await importar(
    prof,
    assuntoImport,
    "traversal.zip",
    comTraversal,
    "application/zip",
  );
  expect(respTraversal.status).toBe(422);
  expect(respTraversal.body.erro).toMatch(/caminho inválido/i);

  // e nada foi importado do pacote bloqueado
  const importadas = await prisma.questao.count({
    where: { assunto_id: assuntoImport, enunciado: "Traversal" },
  });
  expect(importadas).toBe(0);

  await prof.dispose();
});
