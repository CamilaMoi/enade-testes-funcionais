import { test, expect, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

// E2E de recuperacao de senha (driver de email = console).
// Fluxo feliz: pede recuperacao, le o token do buffer do adaptador console (via endpoint de
// debug, sem depender do banco), redefine a senha, loga com a nova, e a antiga NAO funciona mais.
// Seguranca: token expirado rejeitado, token reusado rejeitado, email inexistente ainda 200.
//
// Isolamento: cada usuario e criado pelo PROPRIO teste (via cadastro) e limpo no afterAll; o seed
// nao e tocado.

const DB_URL =
  process.env.DATABASE_URL ??
  "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";
const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });

const SENHA_ANTIGA = "senhaAntiga1";
const SENHA_NOVA = "senhaNova12345";
const emailsCriados = new Set<string>();

// IP unico por teste, via x-forwarded-for: isola cada teste do balde compartilhado do rate limit
// (a chave do limitador e ip + rota), como no spec de rate limit (h3).
function ipUnico(): string {
  return `198.51.100.${Math.floor(Math.random() * 240) + 10}`;
}

// Cria um aluno novo via cadastro e devolve suas credenciais. Email/matricula unicos por chamada.
async function criarAluno(req: APIRequestContext, ip: string): Promise<{ email: string }> {
  const ofertasRes = await req.get("/api/cursos/ofertas");
  const ofertas = (await ofertasRes.json()) as Array<{ id: number }>;
  const carimbo = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const email = `rec.${carimbo}@uea.edu.br`;
  const res = await req.post("/api/auth/cadastro", {
    headers: { "x-forwarded-for": ip },
    data: {
      tipo: "aluno",
      nome: "Aluno Recuperacao",
      email,
      senha: SENHA_ANTIGA,
      matricula: `REC${carimbo}`,
      curso_oferta_id: ofertas[0].id,
    },
  });
  expect(res.status(), "cadastro do aluno de teste").toBe(201);
  emailsCriados.add(email);
  return { email };
}

// Le o ultimo email do buffer do adaptador console e extrai o token cru do link.
async function tokenDoUltimoEmail(req: APIRequestContext): Promise<string> {
  const res = await req.get("/api/dev/ultimo-email");
  expect(res.status(), "endpoint de debug do ultimo email").toBe(200);
  const { email } = (await res.json()) as { email: { texto: string } | null };
  expect(email, "deve haver um email no buffer").not.toBeNull();
  const m = email!.texto.match(/redefinir-senha\?token=([^\s"&]+)/);
  expect(m, "link de redefinicao no corpo do email").not.toBeNull();
  return decodeURIComponent(m![1]);
}

test.afterAll(async () => {
  for (const email of emailsCriados) {
    const u = await prisma.usuario.findUnique({ where: { email } });
    if (!u) continue;
    await prisma.tokenRecuperacaoSenha.deleteMany({ where: { usuario_id: u.id } });
    await prisma.aluno.deleteMany({ where: { usuario_id: u.id } });
    await prisma.usuario.deleteMany({ where: { id: u.id } });
  }
  await prisma.$disconnect();
});

test("fluxo feliz: recupera, redefine, loga com a nova senha e a antiga para de funcionar", async ({
  request,
}) => {
  const ip = ipUnico();
  const { email } = await criarAluno(request, ip);

  // pede recuperacao: resposta neutra 200 { ok: true }.
  const pedido = await request.post("/api/auth/recuperar", {
    headers: { "x-forwarded-for": ip },
    data: { email },
  });
  expect(pedido.status()).toBe(200);
  expect(await pedido.json()).toEqual({ ok: true });

  const token = await tokenDoUltimoEmail(request);

  // redefine a senha com o token.
  const redef = await request.post("/api/auth/redefinir", {
    data: { token, senha_nova: SENHA_NOVA },
  });
  expect(redef.status()).toBe(200);

  // loga com a NOVA senha: ok.
  const loginNova = await request.post("/api/auth/login", {
    headers: { "x-forwarded-for": ip },
    data: { identificador: email, senha: SENHA_NOVA },
  });
  expect(loginNova.status()).toBe(200);

  // a senha ANTIGA nao funciona mais.
  const loginAntiga = await request.post("/api/auth/login", {
    headers: { "x-forwarded-for": ip },
    data: { identificador: email, senha: SENHA_ANTIGA },
  });
  expect(loginAntiga.status()).toBe(401);
});

test("seguranca: token expirado e rejeitado (400)", async ({ request }) => {
  const ip = ipUnico();
  const { email } = await criarAluno(request, ip);
  await request.post("/api/auth/recuperar", { headers: { "x-forwarded-for": ip }, data: { email } });
  const token = await tokenDoUltimoEmail(request);

  // envelhece o token no banco (expira_em no passado).
  const u = await prisma.usuario.findUniqueOrThrow({ where: { email } });
  await prisma.tokenRecuperacaoSenha.updateMany({
    where: { usuario_id: u.id, usado_em: null },
    data: { expira_em: new Date(Date.now() - 60 * 60 * 1000) },
  });

  const redef = await request.post("/api/auth/redefinir", {
    data: { token, senha_nova: SENHA_NOVA },
  });
  expect(redef.status()).toBe(400);
  expect((await redef.json()).erro).toBeTruthy();
});

test("seguranca: token reusado e rejeitado na segunda vez (400)", async ({ request }) => {
  const ip = ipUnico();
  const { email } = await criarAluno(request, ip);
  await request.post("/api/auth/recuperar", { headers: { "x-forwarded-for": ip }, data: { email } });
  const token = await tokenDoUltimoEmail(request);

  const primeira = await request.post("/api/auth/redefinir", {
    data: { token, senha_nova: SENHA_NOVA },
  });
  expect(primeira.status()).toBe(200);

  const segunda = await request.post("/api/auth/redefinir", {
    data: { token, senha_nova: "outraSenha987" },
  });
  expect(segunda.status()).toBe(400);
});

test("seguranca: senha fraca e rejeitada (422)", async ({ request }) => {
  const ip = ipUnico();
  const { email } = await criarAluno(request, ip);
  await request.post("/api/auth/recuperar", { headers: { "x-forwarded-for": ip }, data: { email } });
  const token = await tokenDoUltimoEmail(request);

  const redef = await request.post("/api/auth/redefinir", {
    data: { token, senha_nova: "curta" },
  });
  expect(redef.status()).toBe(422);
});

test("anti-enumeracao: email inexistente ainda responde 200 { ok: true }", async ({ request }) => {
  const res = await request.post("/api/auth/recuperar", {
    headers: { "x-forwarded-for": ipUnico() },
    data: { email: `naoexiste.${Date.now()}@uea.edu.br` },
  });
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});
