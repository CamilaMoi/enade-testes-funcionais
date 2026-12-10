import { expect, type Page } from "@playwright/test";

// Helpers de login reusados pelos specs. Seed: prof@uea.edu.br / aluna@uea.edu.br, senha "senha123".

export const SENHA_SEED = "senha123";
export const EMAIL_ALUNA = "aluna@uea.edu.br";
export const EMAIL_PROF = "prof@uea.edu.br";

// Faz login pela tela e espera o redirecionamento pela home do perfil.
export async function login(
  page: Page,
  identificador: string,
  senha: string,
  perfil: "aluno" | "professor",
) {
  await page.goto("/login");
  if (perfil === "professor") {
    await page.getByRole("radio", { name: "Professor" }).click();
  }
  await page.getByLabel("Matrícula ou e-mail institucional").fill(identificador);
  await page.getByLabel("Senha").fill(senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(perfil === "professor" ? "**/professor" : "**/aluno");
  await expect(page).toHaveURL(perfil === "professor" ? /\/professor$/ : /\/aluno$/);
}

export function loginAluna(page: Page) {
  return login(page, EMAIL_ALUNA, SENHA_SEED, "aluno");
}

export function loginProfessor(page: Page) {
  return login(page, EMAIL_PROF, SENHA_SEED, "professor");
}
