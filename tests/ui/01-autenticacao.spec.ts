import { test, expect } from "@playwright/test";
import { EMAIL_ALUNA, EMAIL_PROF, SENHA_SEED, alertaDaTela, loginPelaTela } from "./apoio";

// Fluxo crítico 1 · autenticação e controle de acesso por perfil, dirigido pela tela de login.
// Usa só as contas do seed; nenhum dado é criado. Apenas 1 login com falha (rate limit: 5/min).

test.describe("Autenticação pela interface", () => {
  test("aluna faz login e cai na área do aluno", async ({ page }) => {
    // REQ novo: login de aluno pela tela redireciona para /aluno (fora do escopo CT-01..24)
    await loginPelaTela(page, EMAIL_ALUNA, SENHA_SEED, "aluno");
    await expect(page.getByText("Minhas turmas")).toBeVisible();
    // a sessão é real: a API reconhece a aluna logada
    const me = await page.request.get("/api/auth/me");
    expect(me.status()).toBe(200);
  });

  test("professor faz login e cai na área do professor", async ({ page }) => {
    // REQ novo: login de professor pela tela redireciona para /professor
    await loginPelaTela(page, EMAIL_PROF, SENHA_SEED, "professor");
    await expect(page).not.toHaveURL(/\/login/);
    const me = await page.request.get("/api/auth/me");
    expect(me.status()).toBe(200);
  });

  test("senha errada mostra erro e mantém o usuário em /login", async ({ page }) => {
    // REQ novo (negativo): credencial inválida não cria sessão e exibe mensagem de erro
    await page.goto("/login");
    await page.getByLabel("Matrícula ou e-mail institucional").fill(EMAIL_ALUNA);
    await page.getByLabel("Senha").fill("senha-errada-123");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();

    const alerta = alertaDaTela(page);
    await expect(alerta).toHaveText(/credenciais invalidas/i);
    await expect(page).toHaveURL(/\/login$/);
    // nenhum cookie de sessão foi emitido
    const me = await page.request.get("/api/auth/me");
    expect(me.status()).toBe(401);
  });

  test("rota protegida sem sessão redireciona para /login", async ({ page }) => {
    // REQ novo (negativo): guarda de rota bloqueia /professor e /aluno sem sessão
    await page.context().clearCookies();
    await page.goto("/professor");
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/aluno");
    await expect(page).toHaveURL(/\/login$/);
  });
});
