import { test, expect, type Page } from "@playwright/test";
import {
  BASE_URL,
  CODIGO_CONVITE,
  SENHA_SEED,
  contextoProfessor,
  loginPelaTela,
  marcaUnica,
  novoPrisma,
} from "./apoio";

// Fluxo crítico 3 · realização da prova pela aluna (máquina de estados da tentativa).
// Preparação via API, como em tests/e2e/tentativas.spec.ts: cada teste cria a SUA prova
// publicada (3 questões, prazo futuro) e a SUA aluna nova inscrita na turma seed.
// A execução (iniciar, responder, recarregar, entregar) é toda pela interface.

const provasCriadas = new Set<number>();
const alunasCriadas = new Set<string>();

type Massa = { provaId: number; turmaId: number; titulo: string; email: string };

// Cria prova publicada + aluna inscrita. Nada aqui é o alvo do teste: é só o cenário.
async function prepararCenario(playwright: Parameters<typeof contextoProfessor>[0]): Promise<Massa> {
  const marca = marcaUnica("PROVA");
  const titulo = `Prova UI ${marca}`;

  // 1) professor cria e publica a prova na turma seed
  const prof = await contextoProfessor(playwright);
  const rt = await prof.get("/api/turmas");
  const turmas = (await rt.json()) as Array<{ id: number; materia: { codigo: string } }>;
  const turma = turmas.find((t) => t.materia.codigo === "TEC-301") ?? turmas[0];
  const ra = await prof.get("/api/assuntos?curso_id=1");
  const assuntos = (await ra.json()) as Array<{ id: number; qtd_questoes: number }>;
  const assunto = assuntos.find((a) => a.qtd_questoes >= 3) ?? assuntos[0];
  const rc = await prof.post("/api/provas", {
    data: {
      turma_id: turma.id,
      titulo,
      prazo: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      duracao_min: 60,
      total_questoes: 3,
      permitir_repetidas: true,
      incluir_discursivas: false,
      assuntos: [{ assunto_id: assunto.id, quantidade: 3 }],
    },
  });
  const criada = await rc.json();
  expect(rc.status(), JSON.stringify(criada)).toBe(201);
  provasCriadas.add(criada.id);
  expect((await prof.post(`/api/provas/${criada.id}/publicar`)).status()).toBe(200);
  await prof.dispose();

  // 2) aluna nova se cadastra e entra na turma pelo código de convite
  const email = `aluna-ui-${marca.toLowerCase()}@uea.edu.br`;
  alunasCriadas.add(email);
  const aluna = await playwright.request.newContext({ baseURL: BASE_URL });
  const ofertas = (await (await aluna.get("/api/cursos/ofertas")).json()) as Array<{ id: number }>;
  const rcad = await aluna.post("/api/auth/cadastro", {
    data: {
      tipo: "aluno",
      nome: "Aluna Teste UI",
      email,
      senha: SENHA_SEED,
      matricula: `UI${Date.now()}`.slice(0, 15),
      curso_oferta_id: ofertas[0].id,
    },
  });
  expect(rcad.status(), await rcad.text()).toBe(201);
  const rEntrar = await aluna.post("/api/turmas/entrar", { data: { codigo_convite: CODIGO_CONVITE } });
  expect([200, 201], await rEntrar.text()).toContain(rEntrar.status());
  await aluna.dispose();

  return { provaId: criada.id, turmaId: turma.id, titulo, email };
}

// Pela tela: login da aluna, abre a matéria e inicia a prova confirmando no modal.
async function iniciarPelaTela(page: Page, m: Massa): Promise<number> {
  await loginPelaTela(page, m.email, SENHA_SEED, "aluno");
  await page.goto(`/aluno/turmas/${m.turmaId}`);
  const card = page.locator("div.rounded-2xl", { hasText: m.titulo }).first();
  await card.getByRole("button", { name: "Iniciar prova" }).click();
  const dialogo = page.getByRole("dialog", { name: "Iniciar prova?" });
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole("button", { name: "Iniciar", exact: true }).click();
  await expect(page).toHaveURL(/\/aluno\/provas\/\d+$/);
  return Number(page.url().match(/\/aluno\/provas\/(\d+)$/)![1]);
}

test.afterAll(async () => {
  // limpeza: tentativas/respostas, provas e alunas criadas por esta suíte.
  const prisma = novoPrisma();
  try {
    for (const provaId of provasCriadas) {
      const ts = await prisma.tentativa.findMany({ where: { prova_id: provaId }, select: { id: true } });
      const ids = ts.map((t) => t.id);
      if (ids.length > 0) {
        await prisma.resposta.deleteMany({ where: { tentativa_id: { in: ids } } });
        await prisma.tentativa.deleteMany({ where: { id: { in: ids } } });
      }
      await prisma.provaQuestao.deleteMany({ where: { prova_id: provaId } });
      await prisma.provaAssunto.deleteMany({ where: { prova_id: provaId } });
      await prisma.prova.deleteMany({ where: { id: provaId } });
    }
    for (const email of alunasCriadas) {
      const u = await prisma.usuario.findUnique({ where: { email } });
      if (!u) continue;
      await prisma.inscricao.deleteMany({ where: { aluno_id: u.id } });
      await prisma.aluno.deleteMany({ where: { usuario_id: u.id } });
      await prisma.usuario.deleteMany({ where: { id: u.id } });
    }
  } finally {
    await prisma.$disconnect();
  }
});

test("aluna inicia a prova pela tela e vê a questão 1 de 3 com cronômetro", async ({ page, playwright }) => {
  // CT-14: início de tentativa a partir do estado inexistente
  const m = await prepararCenario(playwright);
  const tentativaId = await iniciarPelaTela(page, m);

  await expect(page.getByText(/Questão 1 de 3/)).toBeVisible();
  await expect(page.getByLabel("Tempo restante")).toHaveText(/\d{1,2}:\d{2}/);
  await expect(page.getByRole("radio")).toHaveCount(4);

  // o servidor registrou a tentativa em andamento para essa prova
  const estado = await (await page.request.get(`/api/tentativas/${tentativaId}`)).json();
  expect(estado.tentativa.status).toBe("em_andamento");
});

test("resposta marcada continua marcada depois de recarregar a página", async ({ page, playwright }) => {
  // CT-15: retomada de tentativa em andamento preserva as respostas
  const m = await prepararCenario(playwright);
  await iniciarPelaTela(page, m);

  // marca a 2ª alternativa da questão 1 e espera o autosave confirmar
  await page.getByRole("radio").nth(1).check();
  await expect(page.getByText("salvo")).toBeVisible();

  await page.reload();
  await expect(page.getByText(/Questão 1 de 3/)).toBeVisible();
  await expect(page.getByRole("radio").nth(1)).toBeChecked();
  await expect(page.getByRole("radio").nth(0)).not.toBeChecked();

  // na matéria, o card passa a oferecer "Continuar prova" (não "Iniciar")
  await page.goto(`/aluno/turmas/${m.turmaId}`);
  const card = page.locator("div.rounded-2xl", { hasText: m.titulo }).first();
  await expect(card.getByRole("button", { name: "Continuar prova" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Iniciar prova" })).toHaveCount(0);
});

test("entrega com confirmação mostra tela de entregue e bloqueia nova resposta", async ({ page, playwright }) => {
  // CT-16 (negativo): ações sobre tentativa já entregue são bloqueadas
  const m = await prepararCenario(playwright);
  const tentativaId = await iniciarPelaTela(page, m);

  // responde as 3 questões navegando pela lista lateral
  for (const ordem of [1, 2, 3]) {
    await page.getByRole("button", { name: `Questão ${ordem}` }).click();
    await expect(page.getByText(new RegExp(`Questão ${ordem} de 3`))).toBeVisible();
    await page.getByRole("radio").first().check();
    await expect(page.getByText("salvo")).toBeVisible();
  }

  const btnEntregar = page.getByRole("button", { name: "Entregar" }).first();
  await expect(btnEntregar).toBeEnabled();
  await btnEntregar.click();
  const dialogo = page.getByRole("dialog", { name: "Entregar prova?" });
  await expect(dialogo).toContainText("3 de 3");
  await dialogo.getByRole("button", { name: "Entregar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Prova entregue" })).toBeVisible();

  // negativo 1 (UI): reabrir a URL da prova não devolve as alternativas para responder
  await page.goto(`/aluno/provas/${tentativaId}`);
  await expect(page.getByRole("heading", { name: "Prova entregue" })).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);

  // negativo 2 (UI): na matéria o card mostra "Entregue" e nenhum botão de iniciar/continuar
  await page.goto(`/aluno/turmas/${m.turmaId}`);
  const card = page.locator("div.rounded-2xl", { hasText: m.titulo }).first();
  await expect(card.getByText("Entregue")).toBeVisible();
  await expect(card.getByRole("button", { name: /Iniciar|Continuar/ })).toHaveCount(0);

  // negativo 3 (servidor): tentar gravar resposta depois de entregue é recusado com 409
  const estado = await (await page.request.get(`/api/tentativas/${tentativaId}`)).json();
  const q = estado.questoes[0];
  const r = await page.request.put(`/api/tentativas/${tentativaId}/respostas`, {
    data: { questao_id: q.id, alternativa_id: q.alternativas[1].id },
  });
  expect(r.status()).toBe(409);
});
