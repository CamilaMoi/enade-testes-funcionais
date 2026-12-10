import { test, expect, type APIRequestContext } from "@playwright/test";
import { loginAluna, loginProfessor, EMAIL_PROF, SENHA_SEED } from "./helpers";

// E2E da R4 · conta (contrato v1.10).
// Cobre: menu da conta na topbar levando ao perfil, edicao do nome (com a topbar refletindo o
// nome novo, ou seja, a sessao foi reemitida), upload/remocao de foto com validacao por magic
// bytes, leitura da foto por outro usuario autenticado (e 401 para anonimo) e troca de senha
// (401 com a senha atual errada, 200 com a certa, login funcionando com a nova).
// Limpeza cirurgica: todo teste devolve nome, foto e senha ao estado do seed no proprio corpo,
// e o afterAll repete a garantia (se um teste cair no meio, o seed nao fica corrompido).

// PNG 1x1 valido (assinatura correta): serve para exercitar o caminho feliz do upload.
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
// arquivo de texto com nome e mimeType de imagem: o servidor tem que barrar pelos BYTES.
const FALSA_IMAGEM = Buffer.from("isto nao e uma imagem", "utf-8");

const NOME_SEED_PROF = "Professor Teste";
const SENHA_NOVA = "senha-nova-r4";

type Perfil = {
  id: number;
  nome: string;
  email: string;
  tipo: "aluno" | "professor";
  matricula: string | null;
  tem_foto: boolean;
};

async function perfilAtual(req: APIRequestContext): Promise<Perfil> {
  const resp = await req.get("/api/perfil");
  expect(resp.status()).toBe(200);
  return (await resp.json()) as Perfil;
}

test.afterAll(async ({ playwright }) => {
  // devolve a conta do professor ao estado do seed, aconteca o que acontecer nos testes.
  const ctx = await playwright.request.newContext({ baseURL: "http://localhost:3100" });
  for (const senha of [SENHA_SEED, SENHA_NOVA]) {
    const login = await ctx.post("/api/auth/login", {
      data: { identificador: EMAIL_PROF, senha },
    });
    if (login.ok()) break;
  }
  await ctx.put("/api/perfil/senha", {
    data: { senha_atual: SENHA_NOVA, senha_nova: SENHA_SEED },
  });
  await ctx.put("/api/perfil", { data: { nome: NOME_SEED_PROF } });
  await ctx.delete("/api/perfil/foto");
  await ctx.dispose();
});

// --- GET /api/perfil devolve os dados certos de cada perfil ---
test("GET /api/perfil devolve nome, email e tipo (matricula so no aluno)", async ({ page }) => {
  await loginProfessor(page);
  const professor = await perfilAtual(page.request);
  expect(professor.tipo).toBe("professor");
  expect(professor.email).toBe(EMAIL_PROF);
  expect(professor.matricula).toBeNull();

  await page.context().clearCookies();
  await loginAluna(page);
  const aluna = await perfilAtual(page.request);
  expect(aluna.tipo).toBe("aluno");
  expect(aluna.matricula).not.toBeNull();
});

test("anonimo recebe 401 no perfil e na foto", async ({ playwright }) => {
  const ctx = await playwright.request.newContext({ baseURL: "http://localhost:3100" });
  expect((await ctx.get("/api/perfil")).status()).toBe(401);
  expect((await ctx.get("/api/perfil/foto/1")).status()).toBe(401);
  expect((await ctx.put("/api/perfil", { data: { nome: "Invasor" } })).status()).toBe(401);
  await ctx.dispose();
});

// --- UI: avatar da topbar abre o menu da conta e leva ao perfil ---
test("menu do avatar leva ao perfil e a edicao do nome aparece na topbar", async ({ page }) => {
  await loginProfessor(page);

  await page.getByRole("button", { name: "Conta" }).click();
  await page.getByRole("menuitem", { name: "Perfil" }).click();
  await page.waitForURL(/\/professor\/perfil$/);
  await expect(page.getByRole("heading", { name: "Meu perfil" })).toBeVisible();

  // e-mail nao e editavel por aqui (identidade institucional)
  await expect(page.getByLabel("E-mail")).toBeDisabled();

  const nomeNovo = `Prof. Renomeada ${Date.now()}`;
  await page.getByLabel("Nome").fill(nomeNovo);
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByText("Perfil atualizado.")).toBeVisible();

  // a sessao foi reemitida: o avatar da topbar (server component) ja mostra o nome novo.
  await expect(page.getByRole("button", { name: "Conta" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Conta" }).click();
  await expect(page.getByRole("menu")).toContainText(nomeNovo);

  // volta ao nome do seed
  const volta = await page.request.put("/api/perfil", { data: { nome: NOME_SEED_PROF } });
  expect(volta.status()).toBe(200);
});

test("nome com menos de 2 caracteres e recusado", async ({ page }) => {
  await loginProfessor(page);
  const resp = await page.request.put("/api/perfil", { data: { nome: "A" } });
  expect(resp.status()).toBe(400);
  expect(((await resp.json()) as { erro: string }).erro).toMatch(/2 caracteres/i);
});

// --- foto: upload, leitura por outro autenticado, remocao e validacao por magic bytes ---
test("foto do perfil: envia, aparece na rota, outro autenticado le, e remove", async ({
  page,
}) => {
  await loginProfessor(page);
  const antes = await perfilAtual(page.request);

  const envio = await page.request.post("/api/perfil/foto", {
    multipart: { arquivo: { name: "foto.png", mimeType: "image/png", buffer: PNG_1X1 } },
  });
  expect(envio.status()).toBe(200);
  expect(((await envio.json()) as Perfil).tem_foto).toBe(true);

  const imagem = await page.request.get(`/api/perfil/foto/${antes.id}`);
  expect(imagem.status()).toBe(200);
  expect(imagem.headers()["content-type"]).toContain("image/png");

  // a aluna (outro perfil, autenticada) enxerga a foto do professor
  await page.context().clearCookies();
  await loginAluna(page);
  expect((await page.request.get(`/api/perfil/foto/${antes.id}`)).status()).toBe(200);

  // volta ao professor e remove
  await page.context().clearCookies();
  await loginProfessor(page);
  const remocao = await page.request.delete("/api/perfil/foto");
  expect(remocao.status()).toBe(200);
  expect(((await remocao.json()) as Perfil).tem_foto).toBe(false);
  expect((await page.request.get(`/api/perfil/foto/${antes.id}`)).status()).toBe(404);
});

test("arquivo que nao e imagem e recusado mesmo com nome e mimeType de PNG", async ({ page }) => {
  await loginProfessor(page);
  const resp = await page.request.post("/api/perfil/foto", {
    multipart: { arquivo: { name: "foto.png", mimeType: "image/png", buffer: FALSA_IMAGEM } },
  });
  expect(resp.status()).toBe(422);
  expect(((await resp.json()) as { erro: string }).erro).toMatch(/JPG, PNG ou WebP/i);
  expect((await perfilAtual(page.request)).tem_foto).toBe(false);
});

// --- troca de senha ---
test("trocar senha: 401 com a atual errada, 200 com a certa e login com a nova", async ({
  page,
}) => {
  await loginProfessor(page);

  const errada = await page.request.put("/api/perfil/senha", {
    data: { senha_atual: "senha-que-nao-e", senha_nova: SENHA_NOVA },
  });
  expect(errada.status()).toBe(401);

  const curta = await page.request.put("/api/perfil/senha", {
    data: { senha_atual: SENHA_SEED, senha_nova: "1234567" },
  });
  expect(curta.status()).toBe(400);

  const ok = await page.request.put("/api/perfil/senha", {
    data: { senha_atual: SENHA_SEED, senha_nova: SENHA_NOVA },
  });
  expect(ok.status()).toBe(200);

  // a senha antiga nao entra mais, a nova entra
  await page.context().clearCookies();
  const antiga = await page.request.post("/api/auth/login", {
    data: { identificador: EMAIL_PROF, senha: SENHA_SEED },
  });
  expect(antiga.status()).toBe(401);

  const nova = await page.request.post("/api/auth/login", {
    data: { identificador: EMAIL_PROF, senha: SENHA_NOVA },
  });
  expect(nova.status()).toBe(200);

  // devolve a senha do seed (outros specs logam com ela)
  const volta = await page.request.put("/api/perfil/senha", {
    data: { senha_atual: SENHA_NOVA, senha_nova: SENHA_SEED },
  });
  expect(volta.status()).toBe(200);
});

test("trocar senha pela tela de perfil", async ({ page }) => {
  await loginProfessor(page);
  await page.goto("/professor/perfil");

  await page.getByLabel("Senha atual").fill(SENHA_SEED);
  await page.getByLabel("Nova senha", { exact: true }).fill(SENHA_NOVA);
  await page.getByLabel("Repetir nova senha").fill("outra-coisa");
  await page.getByRole("button", { name: "Trocar senha" }).click();
  await expect(page.getByText(/confirmação não confere/i)).toBeVisible();

  await page.getByLabel("Repetir nova senha").fill(SENHA_NOVA);
  await page.getByRole("button", { name: "Trocar senha" }).click();
  await expect(page.getByText("Senha alterada.")).toBeVisible();

  // devolve a senha do seed
  const volta = await page.request.put("/api/perfil/senha", {
    data: { senha_atual: SENHA_NOVA, senha_nova: SENHA_SEED },
  });
  expect(volta.status()).toBe(200);
});
