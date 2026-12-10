import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Apoio comum da suíte de interface: login pela tela, massa de dados única e acesso ao banco
// SÓ para limpeza (a preparação usa a API do próprio app, como um usuário faria).

export const SENHA_SEED = "senha123";
export const EMAIL_ALUNA = "aluna@uea.edu.br";
export const EMAIL_PROF = "prof@uea.edu.br";
export const CODIGO_CONVITE = "8KQ2ZP"; // código da turma seed (TEC-301)
export const BASE_URL = process.env.UI_BASE_URL ?? "http://localhost:3100";

const DB_URL =
  process.env.DATABASE_URL ?? "postgresql://enade:enade_dev@localhost:5434/enade?schema=public";

export function novoPrisma() {
  return new PrismaClient({ datasources: { db: { url: DB_URL } } });
}

// Sufixo único por teste: evita colisão entre execuções e com a regra de duplicata do import.
export function marcaUnica(prefixo = "UI"): string {
  return `${prefixo}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// Login pela tela, exatamente como o usuário faz; confere a URL de destino do perfil.
export async function loginPelaTela(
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
  await expect(page).toHaveURL(perfil === "professor" ? /\/professor$/ : /\/aluno$/);
}

// Lê um CSV da massa (tests/ui/dados) como bytes crus.
export function lerCsv(nome: string): Buffer {
  return readFileSync(join(__dirname, "dados", nome));
}

// Acrescenta a marca única ao enunciado (1º campo) de cada linha de dados não vazia.
// Linha com enunciado vazio continua vazia, porque é justamente o defeito que ela testa.
export function csvComMarca(nome: string, marca: string): Buffer {
  const texto = lerCsv(nome).toString("utf8");
  const linhas = texto.split(/\r?\n/);
  const saida = linhas.map((linha, i) => {
    if (i === 0 || linha.trim() === "" || linha.startsWith(",")) return linha;
    const virgula = linha.indexOf(",");
    return `${linha.slice(0, virgula)} [${marca}]${linha.slice(virgula)}`;
  });
  return Buffer.from(saida.join("\n"), "utf8");
}

// Contexto de API autenticado como o professor seed (preparação de dados, não é o alvo do teste).
export async function contextoProfessor(playwright: {
  request: { newContext: (o: { baseURL: string }) => Promise<APIRequestContext> };
}): Promise<APIRequestContext> {
  const ctx = await playwright.request.newContext({ baseURL: BASE_URL });
  const r = await ctx.post("/api/auth/login", {
    data: { identificador: EMAIL_PROF, senha: SENHA_SEED },
  });
  expect(r.status(), "login de preparação do professor").toBe(200);
  return ctx;
}

// Alerta de erro da própria tela. O Next.js injeta um "route announcer" vazio que também tem
// role=alert (acessibilidade de navegação); ele é excluído para a asserção mirar a mensagem real.
export function alertaDaTela(page: Page) {
  return page.getByRole("alert").and(page.locator(":not(#__next-route-announcer__)"));
}
