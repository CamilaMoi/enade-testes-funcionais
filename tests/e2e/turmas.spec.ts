import { test, expect } from "@playwright/test";
import { loginAluna, loginProfessor } from "./helpers";

// E2E da Etapa 3 · turmas + inscricao por convite, ponta a ponta.
// Fluxo: professor cria turma e ve o codigo_convite; aluna entra por convite; aluna ve a
// turma na home e abre a materia; aluna cancela e a turma some; professor exclui a turma;
// aluna tenta codigo invalido e ve erro. Seed: 1 materia (TEC-301), prof/aluna seed.

test("professor cria turma, aluna entra por convite, cancela; professor exclui", async ({
  page,
}) => {
  // periodo unico identifica a turma criada nesta rodada
  const periodo = `T${Date.now()}`;

  // --- professor cria turma nova e ve o codigo de convite ---
  await loginProfessor(page);
  // abre o modal pelo FAB (aria-label "Criar turma")
  await page.getByRole("button", { name: "Criar turma" }).first().click();

  const dialogoCriar = page.getByRole("dialog");
  // seleciona a primeira materia real do catalogo (/api/materias)
  const selectMateria = dialogoCriar.getByLabel("Matéria");
  await expect(selectMateria.locator("option:not([value=''])").first()).toBeAttached();
  await selectMateria.selectOption({ index: 1 });
  await dialogoCriar.getByLabel("Período").fill(periodo);
  await dialogoCriar.getByRole("button", { name: "Criar turma", exact: true }).click();

  // o card da turma recem-criada mostra o codigo de convite
  const cardProf = page.locator("div", { hasText: periodo }).filter({ hasText: "convite" }).last();
  await expect(cardProf).toBeVisible();
  const textoCard = (await cardProf.innerText()).replace(/\s+/g, " ");
  const match = textoCard.match(/convite\s+([A-Z0-9]{6})/i);
  expect(match, `codigo de convite visivel no card: ${textoCard}`).not.toBeNull();
  const codigo = match![1].toUpperCase();

  await page.context().clearCookies();

  // --- aluna entra por convite na turma criada ---
  await loginAluna(page);
  await page.getByRole("button", { name: "Entrar em turma" }).first().click();
  const dialogoEntrar = page.getByRole("dialog");
  await dialogoEntrar.getByLabel("Código de convite").fill(codigo);
  await dialogoEntrar.getByRole("button", { name: "Entrar", exact: true }).click();

  // --- aluna ve a turma na home e abre a pagina da materia ---
  await page.waitForURL("**/aluno");
  const cardAluna = page
    .locator("[role='button']")
    .filter({ hasText: periodo })
    .first();
  await expect(cardAluna).toBeVisible();
  await cardAluna.click();
  await expect(page).toHaveURL(/\/aluno\/turmas\/\d+$/);
  // dentro da turma: tab bar com Provas e sem prova ainda
  await expect(page.getByRole("tab", { name: "Provas" })).toBeVisible();
  await expect(page.getByText("Nenhuma prova ainda")).toBeVisible();

  // volta para a home
  await page.getByRole("button", { name: "Voltar" }).click();
  await page.waitForURL("**/aluno");

  // --- aluna cancela inscricao e a turma some ---
  const cardParaCancelar = page
    .locator("[role='button']")
    .filter({ hasText: periodo })
    .first();
  await cardParaCancelar.getByRole("button", { name: "Mais opcoes" }).click();
  await page.getByRole("menuitem", { name: "Cancelar inscrição" }).click();
  await expect(page.locator("[role='button']").filter({ hasText: periodo })).toHaveCount(0);

  await page.context().clearCookies();

  // --- professor exclui a turma criada ---
  await loginProfessor(page);
  const cardExcluir = page
    .locator("[role='button']")
    .filter({ hasText: periodo })
    .filter({ hasText: "convite" })
    .first();
  await expect(cardExcluir).toBeVisible();
  await cardExcluir.getByRole("button", { name: "Mais opcoes" }).click();
  await page.getByRole("menuitem", { name: "Excluir turma" }).click();
  const dialogoExcluir = page.getByRole("dialog");
  await dialogoExcluir.getByRole("button", { name: "Excluir turma", exact: true }).click();
  await expect(
    page.locator("[role='button']").filter({ hasText: periodo }).filter({ hasText: "convite" }),
  ).toHaveCount(0);
});

test("aluna vendo erro ao usar codigo de convite invalido", async ({ page }) => {
  await loginAluna(page);
  await page.getByRole("button", { name: "Entrar em turma" }).first().click();
  const dialogo = page.getByRole("dialog");
  await dialogo.getByLabel("Código de convite").fill("ZZZZZZ");
  await dialogo.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(dialogo.getByRole("alert")).toContainText(/invalido/i);
  // continua no modal (a turma nao entrou)
  await expect(dialogo.getByLabel("Código de convite")).toBeVisible();
});
