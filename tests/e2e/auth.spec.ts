import { test, expect } from "@playwright/test";
import { loginAluna, loginProfessor } from "./helpers";

// E2E da Etapa 2 · autenticacao e perfis ponta a ponta.
// Seed: prof@uea.edu.br e aluna@uea.edu.br, senha "senha123"; ofertas ECM01/ECN01.

test("401 em /api/auth/me sem cookie de sessao", async ({ request }) => {
  const res = await request.get("/api/auth/me");
  expect(res.status()).toBe(401);
  const corpo = await res.json();
  expect(corpo.erro).toBeTruthy();
});

test("login do aluno seed redireciona para /aluno", async ({ page }) => {
  await loginAluna(page);
  await expect(page.getByText("Minhas turmas")).toBeVisible();
});

test("login do professor seed redireciona para /professor", async ({ page }) => {
  await loginProfessor(page);
});

test("guard: acessar /professor sem sessao redireciona para /login", async ({ page }) => {
  await page.context().clearCookies();
  await page.goto("/professor");
  await expect(page).toHaveURL(/\/login$/);
});

test("cadastro de aluno novo entra autenticado em /aluno", async ({ page }) => {
  const carimbo = Date.now();
  const email = `aluno.novo.${carimbo}@uea.edu.br`;
  const matricula = `MAT${carimbo}`;

  await page.goto("/cadastro");
  await page.getByLabel("Nome").fill("Aluno Novo Teste");
  await page.getByLabel("Matrícula").fill(matricula);
  // seleciona a primeira oferta real carregada de /api/cursos/ofertas
  const select = page.getByLabel("Curso");
  await expect(select.locator("option[value='']")).toHaveCount(1);
  await select.selectOption({ index: 1 });
  await page.getByLabel("E-mail institucional").fill(email);
  await page.getByLabel("Senha").fill("senha123");
  await page.getByRole("button", { name: "Cadastrar", exact: true }).click();

  await page.waitForURL("**/aluno");
  await expect(page).toHaveURL(/\/aluno$/);
});

test("cadastro de professor com codigo invalido e rejeitado", async ({ page }) => {
  const carimbo = Date.now();
  await page.goto("/cadastro");
  await page.getByRole("radio", { name: "Professor" }).click();
  await page.getByLabel("Nome").fill("Prof Invalido");
  await page.getByLabel(/Código de acesso de professor/).fill("CODIGO-ERRADO");
  await page.getByLabel("E-mail institucional").fill(`prof.inv.${carimbo}@uea.edu.br`);
  await page.getByLabel("Senha").fill("senha123");
  await page.getByRole("button", { name: "Cadastrar", exact: true }).click();

  await expect(page.getByText(/codigo de professor invalido/i)).toBeVisible();
  await expect(page).toHaveURL(/\/cadastro$/);
});
