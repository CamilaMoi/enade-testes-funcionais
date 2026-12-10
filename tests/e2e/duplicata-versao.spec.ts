import { test, expect, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import AdmZip from "adm-zip";
import { loginAluna, loginProfessor } from "./helpers";

// E2E da R5 · import sem duplicata e versao de questao usada (contrato v1.10).
// Cobre: (a) linha cujo enunciado normalizado ja existe NO MESMO ASSUNTO e rejeitada com
// "duplicada da questão N", valendo para CSV e para .zip, e duplicata DENTRO do proprio
// arquivo vira "duplicada da linha N"; a normalizacao ignora caixa e espacos repetidos, mas
// nao junta assuntos diferentes; (b) POST /api/questoes/:id/versao clona a questao travada
// por uso em prova numa questao nova editavel, com sufixo (v2)/(v3) no enunciado.
// Limpeza cirurgica: cada teste apaga o que criou no assunto alvo (nada do seed e tocado).

const DB_URL =
  process.env.DATABASE_URL ?? "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";

const HEADER =
  "enunciado,alternativa_a,alternativa_b,alternativa_c,alternativa_d,correta," +
  "justificativa_a,justificativa_b,justificativa_c,justificativa_d,fonte";

function linha(enunciado: string): string {
  const campo = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return [
    campo(enunciado),
    campo("Alternativa A"),
    campo("Alternativa B"),
    campo("Alternativa C"),
    campo("Alternativa D"),
    "A",
    campo("Justificativa A"),
    campo("Justificativa B"),
    campo("Justificativa C"),
    campo("Justificativa D"),
    campo("Fonte R5"),
  ].join(",");
}

function csv(...enunciados: string[]): Buffer {
  return Buffer.from([HEADER, ...enunciados.map(linha)].join("\n"), "utf-8");
}

type Resultado = { importadas: number; rejeitadas: { linha: number; motivo: string }[] };

let assuntoA = 0;
let assuntoB = 0;
// TODAS as questoes que ja existiam antes da suite. O snapshot e do banco inteiro (nao so dos
// assuntos alvo) porque a copia criada por "nova versao" nasce no assunto da questao original,
// que e outro. Nada fora deste conjunto sobrevive ao afterEach; nada dele e tocado.
const preExistentes = new Set<number>();

function prismaCliente() {
  return new PrismaClient({ datasources: { db: { url: DB_URL } } });
}

test.beforeAll(async () => {
  const prisma = prismaCliente();
  try {
    const assuntos = await prisma.assunto.findMany({ orderBy: { id: "asc" }, take: 2 });
    expect(assuntos.length).toBeGreaterThanOrEqual(2);
    assuntoA = assuntos[0].id;
    assuntoB = assuntos[1].id;
    for (const q of await prisma.questao.findMany({ select: { id: true } })) {
      preExistentes.add(q.id);
    }
  } finally {
    await prisma.$disconnect();
  }
});

// limpeza entre testes: sem isso, o que um teste importou faria o proximo ver duplicata.
test.afterEach(async () => {
  const prisma = prismaCliente();
  try {
    const agora = await prisma.questao.findMany({ select: { id: true } });
    const ids = agora.map((q) => q.id).filter((id) => !preExistentes.has(id));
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

async function importar(
  req: APIRequestContext,
  assuntoId: number,
  arquivo: { name: string; mimeType: string; buffer: Buffer },
): Promise<{ status: number; body: Resultado & { erro?: string } }> {
  const resp = await req.post("/api/questoes/importar", {
    multipart: { assunto_id: String(assuntoId), arquivo },
  });
  return { status: resp.status(), body: await resp.json() };
}

function comoCsv(nome: string, buffer: Buffer) {
  return { name: nome, mimeType: "text/csv", buffer };
}

// ===========================================================================
// (a) duplicata no import
// ===========================================================================

test("reimportar a mesma questao no mesmo assunto rejeita a linha como duplicada", async ({
  page,
}) => {
  await loginProfessor(page);
  const enunciado = `R5 duplicata base ${Date.now()}`;

  const primeiro = await importar(page.request, assuntoA, comoCsv("r5.csv", csv(enunciado)));
  expect(primeiro.status).toBe(200);
  expect(primeiro.body.importadas).toBe(1);
  expect(primeiro.body.rejeitadas).toHaveLength(0);

  const segundo = await importar(page.request, assuntoA, comoCsv("r5.csv", csv(enunciado)));
  expect(segundo.status).toBe(200);
  expect(segundo.body.importadas).toBe(0);
  expect(segundo.body.rejeitadas).toHaveLength(1);
  expect(segundo.body.rejeitadas[0].linha).toBe(2);
  expect(segundo.body.rejeitadas[0].motivo).toMatch(/^duplicada da questão \d+$/);
});

test("duplicata ignora caixa e espacos repetidos, mas o mesmo enunciado em outro assunto passa", async ({
  page,
}) => {
  await loginProfessor(page);
  const enunciado = `R5 normalizacao ${Date.now()}`;

  expect((await importar(page.request, assuntoA, comoCsv("a.csv", csv(enunciado)))).body.importadas)
    .toBe(1);

  // mesma questao com caixa trocada e espacos a mais: continua sendo a mesma questao.
  const variante = `   ${enunciado.toUpperCase().replace(/ /g, "   ")}  `;
  const disfarcada = await importar(page.request, assuntoA, comoCsv("a.csv", csv(variante)));
  expect(disfarcada.body.importadas).toBe(0);
  expect(disfarcada.body.rejeitadas[0].motivo).toMatch(/duplicada da questão/);

  // o MESMO enunciado em OUTRO assunto e legitimo (assuntos tem bancos independentes).
  const outroAssunto = await importar(page.request, assuntoB, comoCsv("b.csv", csv(enunciado)));
  expect(outroAssunto.body.importadas).toBe(1);
  expect(outroAssunto.body.rejeitadas).toHaveLength(0);
});

test("duas linhas iguais no mesmo arquivo: a primeira entra, a segunda e rejeitada", async ({
  page,
}) => {
  await loginProfessor(page);
  const enunciado = `R5 duplicata interna ${Date.now()}`;
  const outra = `R5 questao distinta ${Date.now()}`;

  const { body } = await importar(
    page.request,
    assuntoA,
    comoCsv("interno.csv", csv(enunciado, outra, enunciado)),
  );
  expect(body.importadas).toBe(2);
  expect(body.rejeitadas).toHaveLength(1);
  expect(body.rejeitadas[0].linha).toBe(4);
  expect(body.rejeitadas[0].motivo).toMatch(/duplicada da linha 2/);
});

test("linha duplicada nao contamina o resto do arquivo", async ({ page }) => {
  await loginProfessor(page);
  const repetida = `R5 ja existe ${Date.now()}`;
  expect((await importar(page.request, assuntoA, comoCsv("x.csv", csv(repetida)))).body.importadas)
    .toBe(1);

  const { body } = await importar(
    page.request,
    assuntoA,
    comoCsv("y.csv", csv(`R5 nova 1 ${Date.now()}`, repetida, `R5 nova 2 ${Date.now()}`)),
  );
  expect(body.importadas).toBe(2);
  expect(body.rejeitadas).toHaveLength(1);
  expect(body.rejeitadas[0].linha).toBe(3);
});

test("a regra de duplicata tambem vale no pacote .zip", async ({ page }) => {
  await loginProfessor(page);
  const enunciado = `R5 duplicata no zip ${Date.now()}`;

  function zipCom(...enunciados: string[]): Buffer {
    const zip = new AdmZip();
    zip.addFile("questoes.csv", csv(...enunciados));
    return zip.toBuffer();
  }

  const primeiro = await importar(page.request, assuntoA, {
    name: "pacote.zip",
    mimeType: "application/zip",
    buffer: zipCom(enunciado),
  });
  expect(primeiro.status).toBe(200);
  expect(primeiro.body.importadas).toBe(1);

  const segundo = await importar(page.request, assuntoA, {
    name: "pacote.zip",
    mimeType: "application/zip",
    buffer: zipCom(enunciado),
  });
  expect(segundo.body.importadas).toBe(0);
  expect(segundo.body.rejeitadas[0].motivo).toMatch(/duplicada da questão/);
});

// ===========================================================================
// (b) criar nova versao de questao usada em prova
// ===========================================================================

type QuestaoDetalhe = {
  id: number;
  enunciado: string;
  assunto_id: number;
  fonte: string | null;
  tipo: "multipla_escolha" | "discursiva";
  usada_em_provas: number;
  resposta_esperada: string | null;
  alternativas: { ordem: number; texto: string; justificativa: string; correta: boolean }[];
};

// Corpo do PUT /api/questoes/:id montado conforme o TIPO da questao (discursiva manda a
// resposta esperada; multipla escolha manda as 4 alternativas e a correta).
function corpoEdicao(q: QuestaoDetalhe, enunciado: string) {
  const comum = { assunto_id: q.assunto_id, enunciado, fonte: q.fonte ?? "Fonte revisada R5" };
  if (q.tipo === "discursiva") {
    return { ...comum, resposta_esperada: q.resposta_esperada ?? "Resposta esperada revisada" };
  }
  return {
    ...comum,
    correta: q.alternativas.find((a) => a.correta)?.ordem ?? 1,
    alternativas: q.alternativas.map((a) => ({
      ordem: a.ordem,
      texto: a.texto,
      justificativa: a.justificativa,
    })),
  };
}

// Acha uma questao do seed que ja esta em alguma prova (a que fica travada para edicao).
async function questaoUsada(req: APIRequestContext): Promise<{ id: number; enunciado: string }> {
  for (let pagina = 1; pagina <= 5; pagina++) {
    const resp = await req.get(`/api/questoes?pagina=${pagina}`);
    expect(resp.status()).toBe(200);
    const lista = (await resp.json()) as {
      questoes: { id: number; enunciado: string; usada_em_provas: number }[];
      paginas: number;
    };
    const usada = lista.questoes.find((q) => q.usada_em_provas > 0);
    if (usada) return { id: usada.id, enunciado: usada.enunciado };
    if (pagina >= lista.paginas) break;
  }
  throw new Error("Seed sem questao usada em prova");
}

test("criar nova versao clona a questao travada numa questao nova e editavel", async ({ page }) => {
  await loginProfessor(page);
  const original = await questaoUsada(page.request);

  const detalheOriginal = (await (
    await page.request.get(`/api/questoes/${original.id}`)
  ).json()) as QuestaoDetalhe;

  const resp = await page.request.post(`/api/questoes/${original.id}/versao`);
  expect(resp.status()).toBe(201);
  const versao = (await resp.json()) as QuestaoDetalhe;

  expect(versao.id).not.toBe(original.id);
  expect(versao.assunto_id).toBe(detalheOriginal.assunto_id);
  expect(versao.usada_em_provas).toBe(0);
  expect(versao.enunciado).toMatch(/ \(v2\)$/);
  expect(versao.alternativas).toHaveLength(detalheOriginal.alternativas.length);

  // a original continua intacta e travada
  const depois = (await (
    await page.request.get(`/api/questoes/${original.id}`)
  ).json()) as QuestaoDetalhe;
  expect(depois.enunciado).toBe(detalheOriginal.enunciado);
  expect(depois.usada_em_provas).toBeGreaterThan(0);
  const edicaoBloqueada = await page.request.put(`/api/questoes/${original.id}`, {
    data: corpoEdicao(depois, depois.enunciado),
  });
  expect(edicaoBloqueada.status()).toBe(409);

  // versionar de novo, com a (v2) ainda no banco, avanca para (v3) sem empilhar "(v2) (v3)".
  // Ordem importa: isto roda ANTES de editar a copia, porque editar o enunciado da (v2)
  // libera o slot e a proxima copia volta a ser (v2) (comportamento correto).
  const terceira = await page.request.post(`/api/questoes/${original.id}/versao`);
  expect(terceira.status()).toBe(201);
  const enunciadoTerceira = ((await terceira.json()) as { enunciado: string }).enunciado;
  expect(enunciadoTerceira).toMatch(/ \(v3\)$/);
  expect(enunciadoTerceira).not.toMatch(/\(v2\)/);

  // a copia e editavel de verdade (a original ficou no 409 acima)
  const edicaoLiberada = await page.request.put(`/api/questoes/${versao.id}`, {
    data: corpoEdicao(versao, `${versao.enunciado} editada`),
  });
  expect(edicaoLiberada.status(), await edicaoLiberada.text()).toBe(200);
});

test("aluno recebe 403 ao tentar criar versao de questao", async ({ page }) => {
  await loginAluna(page);
  const resp = await page.request.post("/api/questoes/1/versao");
  expect(resp.status()).toBe(403);
});

test("botao Criar nova versao abre a copia ja em modo de edicao", async ({ page }) => {
  await loginProfessor(page);
  const original = await questaoUsada(page.request);

  await page.goto("/professor/questoes");
  // busca pelo trecho do enunciado ate a lista convergir para um cartao so (mesmo padrao do
  // spec do CRUD), em vez de clicar no primeiro texto que casa.
  const termo = original.enunciado.replace(/\.\.\.$/, "").slice(0, 40);
  await page.getByLabel("Buscar no enunciado").fill(termo);
  const cartoes = page.getByRole("button", { name: /^Abrir questão/ });
  await expect(cartoes).toHaveCount(1);
  await cartoes.first().click();

  const detalhe = page.getByRole("dialog", { name: "Detalhe da questão" });
  await expect(detalhe).toBeVisible();
  // questao usada em prova: editar e excluir travados, "Criar nova versão" disponivel
  await expect(detalhe.getByRole("button", { name: "Editar" })).toBeDisabled();
  await detalhe.getByRole("button", { name: "Criar nova versão" }).click();

  const formulario = page.getByRole("dialog", { name: "Editar questão" });
  await expect(formulario).toBeVisible();
  await expect(formulario.getByLabel("Enunciado", { exact: true })).toHaveValue(/ \(v2\)$/);
});
