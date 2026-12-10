import { test, expect, type APIRequestContext, type Browser } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { SENHA_SEED, EMAIL_PROF, login } from "./helpers";

// E2E da rodada R3 dos gaps mapeados (itens 18, 19 e 20) · robustez em situacao real.
//  (18) DUAS ABAS na mesma prova: autosave concorrente com upsert (ultima escrita vence por
//       questao) e entrega numa aba fazendo a outra receber 409 e cair na tela de entregue;
//  (19) RESPONSIVO no celular (390x844): landing, login, home do aluno, materia, PROVA,
//       resultado e dashboard do professor sem overflow horizontal e com os elementos
//       criticos visiveis e clicaveis;
//  (20) TECLADO: login e prova operaveis so por tab/setas/enter.
// Isolamento: cada bloco cria a PROPRIA prova e a PROPRIA aluna quando precisa escrever;
// as telas de leitura (resultado, dashboard) usam o volume do seed, que nao e alterado.
// Limpeza cirurgica no afterAll: so o que este spec criou.

const DB_URL =
  process.env.DATABASE_URL ?? "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";
const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });

const BASE = "http://localhost:3100";
const CODIGO_CONVITE = "8KQ2ZP";
const CELULAR = { width: 390, height: 844 };

const provasCriadas = new Set<number>();
const alunasCriadas = new Set<string>();

function prazoFuturoISO(diasFrente = 7): string {
  return new Date(Date.now() + diasFrente * 24 * 60 * 60 * 1000).toISOString();
}

function carimbo(): string {
  return `${Date.now()}${Math.floor(Math.random() * 1000)}`;
}

// Contexto autenticado por API (compartilha cookie com o browser context quando vem dele).
async function contextoProfessor(playwright: any): Promise<APIRequestContext> {
  const ctx = await playwright.request.newContext({ baseURL: BASE });
  const r = await ctx.post("/api/auth/login", {
    data: { identificador: EMAIL_PROF, senha: SENHA_SEED },
  });
  expect(r.status(), await r.text()).toBe(200);
  return ctx;
}

// Cria uma prova publicada na turma seed com N questoes OBJETIVAS e prazo futuro.
// incluir_discursivas: false de proposito · estes testes exercitam alternativa marcada
// (autosave concorrente, setas do teclado, toque no celular); discursiva tem fluxo proprio,
// ja coberto pelo spec de tipos de questao.
async function criarProvaPublicada(
  playwright: any,
  totalQuestoes: number,
  duracaoMin = 60,
): Promise<{ provaId: number; turmaId: number }> {
  const ctx = await contextoProfessor(playwright);

  const rt = await ctx.get("/api/turmas");
  const turmas = (await rt.json()) as Array<{ id: number; materia: { codigo: string } }>;
  const turma = turmas.find((t) => t.materia.codigo === "TEC-301") ?? turmas[0];

  const ra = await ctx.get("/api/assuntos?curso_id=1");
  const assuntos = (await ra.json()) as Array<{ id: number; qtd_questoes: number }>;
  const assunto = assuntos.find((a) => a.qtd_questoes >= totalQuestoes) ?? assuntos[0];

  const respCriar = await ctx.post("/api/provas", {
    data: {
      turma_id: turma.id,
      titulo: `Prova R3 ${carimbo()}`,
      prazo: prazoFuturoISO(),
      duracao_min: duracaoMin,
      total_questoes: totalQuestoes,
      permitir_repetidas: true,
      incluir_discursivas: false,
      assuntos: [{ assunto_id: assunto.id, quantidade: totalQuestoes }],
    },
  });
  const criada = await respCriar.json();
  expect(respCriar.status(), JSON.stringify(criada)).toBe(201);
  const provaId = criada.id as number;
  provasCriadas.add(provaId);

  expect((await ctx.post(`/api/provas/${provaId}/publicar`)).status()).toBe(200);
  await ctx.dispose();
  return { provaId, turmaId: turma.id };
}

// Cadastra uma aluna nova, inscreve na turma seed e devolve o email + um contexto de API
// autenticado como ela (contexto proprio, sem depender do estado de login de nenhuma page).
async function cadastrarAluna(
  playwright: any,
  rotulo: string,
): Promise<{ email: string; req: APIRequestContext }> {
  const c = carimbo();
  const email = `aluna-r3-${c}@uea.edu.br`;
  alunasCriadas.add(email);

  const req = await playwright.request.newContext({ baseURL: BASE });
  const ro = await req.get("/api/cursos/ofertas");
  const ofertas = (await ro.json()) as Array<{ id: number }>;
  const respCad = await req.post("/api/auth/cadastro", {
    data: {
      tipo: "aluno",
      nome: `${rotulo} ${c.slice(-4)}`,
      email,
      senha: SENHA_SEED,
      matricula: `R3${c}`.slice(0, 15),
      curso_oferta_id: ofertas[0].id,
    },
  });
  expect(respCad.status(), await respCad.text()).toBe(201);
  expect((await req.post("/api/turmas/entrar", { data: { codigo_convite: CODIGO_CONVITE } })).status()).toBe(201);
  return { email, req };
}

type QuestaoTentativa = { id: number; ordem: number; alternativas: { id: number; ordem: number }[] };

// Inicia a tentativa por API e devolve id + questoes (sem gabarito, como o aluno recebe).
async function iniciarTentativa(
  req: APIRequestContext,
  provaId: number,
): Promise<{ tentativaId: number; questoes: QuestaoTentativa[] }> {
  const r = await req.post(`/api/provas/${provaId}/tentativas`);
  const corpo = await r.json();
  expect(r.status(), JSON.stringify(corpo)).toBe(201);
  return { tentativaId: corpo.tentativa.id as number, questoes: corpo.questoes as QuestaoTentativa[] };
}

// Respostas gravadas no servidor: questao_id -> alternativa_id (fonte da verdade do teste).
async function respostasNoServidor(
  req: APIRequestContext,
  tentativaId: number,
): Promise<Map<number, number | null>> {
  const r = await req.get(`/api/tentativas/${tentativaId}`);
  expect(r.status()).toBe(200);
  const corpo = (await r.json()) as { respostas: { questao_id: number; alternativa_id: number | null }[] };
  return new Map(corpo.respostas.map((x) => [x.questao_id, x.alternativa_id]));
}

// Largura de rolagem da pagina: se passa da largura da janela, ha overflow horizontal.
// Tambem olha os elementos internos, porque as telas de altura fixa (prova, dashboard) usam
// overflow-hidden: sem isso o conteudo estourado seria CORTADO em vez de rolar, e a pagina
// passaria no teste enquanto a UI fica inalcancavel no celular.
async function temOverflowHorizontal(page: import("@playwright/test").Page): Promise<boolean> {
  return page.evaluate(() => {
    const janela = window.innerWidth;
    const raiz = document.scrollingElement ?? document.documentElement;
    // 1px de folga para arredondamento de subpixel em zoom/DPR.
    if (raiz.scrollWidth > janela + 1) return true;
    // Nenhum elemento de CONTEUDO pode terminar fora da tela. "Conteudo" = controle
    // interativo ou elemento com texto proprio; enfeite sem texto (halo, gradiente) fica de
    // fora porque e cortado de proposito pelo overflow-hidden do container.
    // Tambem ignora o que ja comeca fora da tela (gaveta recolhida com translate).
    return Array.from(document.body.querySelectorAll<HTMLElement>("*")).some((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      if (r.left >= janela) return false;
      if (r.right <= janela + 1) return false;
      if (el.getAttribute("aria-hidden") === "true") return false;
      const interativo = el.matches("a,button,input,select,textarea,summary,[role=radio]");
      const temTextoProprio = Array.from(el.childNodes).some(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim().length > 0,
      );
      return interativo || temTextoProprio;
    });
  });
}

// Elemento util no celular: visivel E inteiramente dentro da largura da tela.
async function dentroDaTela(
  locator: import("@playwright/test").Locator,
  onde: string,
): Promise<void> {
  await expect(locator, `${onde} deveria estar visivel`).toBeVisible();
  const caixa = await locator.boundingBox();
  const largura = (await locator.page().viewportSize())!.width;
  expect(caixa, `${onde} sem caixa`).not.toBeNull();
  expect(caixa!.x, `${onde} comeca fora da tela`).toBeGreaterThanOrEqual(-1);
  expect(caixa!.x + caixa!.width, `${onde} termina fora da tela`).toBeLessThanOrEqual(largura + 1);
}

test.afterAll(async () => {
  for (const provaId of provasCriadas) {
    const tentativas = await prisma.tentativa.findMany({ where: { prova_id: provaId }, select: { id: true } });
    const ids = tentativas.map((t) => t.id);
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
    const tentativas = await prisma.tentativa.findMany({ where: { aluno_id: u.id }, select: { id: true } });
    const tids = tentativas.map((t) => t.id);
    if (tids.length > 0) {
      await prisma.resposta.deleteMany({ where: { tentativa_id: { in: tids } } });
      await prisma.tentativa.deleteMany({ where: { id: { in: tids } } });
    }
    await prisma.aluno.deleteMany({ where: { usuario_id: u.id } });
    await prisma.usuario.deleteMany({ where: { id: u.id } });
  }
  await prisma.$disconnect();
});

// ===========================================================================
// (18) DUAS ABAS NA MESMA PROVA
// ===========================================================================
test.describe("duas abas na mesma prova", () => {
  // Abre dois browser contexts logados como a MESMA aluna, na MESMA tentativa.
  async function duasAbas(browser: Browser, playwright: any, provaId: number) {
    const { email, req } = await cadastrarAluna(playwright, "Aluna Duas Abas");
    const { tentativaId, questoes } = await iniciarTentativa(req, provaId);

    const abrir = async () => {
      const ctx = await browser.newContext({ baseURL: BASE });
      expect(
        (await ctx.request.post("/api/auth/login", { data: { identificador: email, senha: SENHA_SEED } })).status(),
      ).toBe(200);
      const page = await ctx.newPage();
      await page.goto(`/aluno/provas/${tentativaId}`);
      await expect(page.getByLabel("Tempo restante")).toBeVisible();
      return { ctx, page };
    };

    const a = await abrir();
    const b = await abrir();
    return {
      req,
      ctxA: a.ctx,
      ctxB: b.ctx,
      abaA: a.page,
      abaB: b.page,
      tentativaId,
      questoes,
    };
  }

  // Marca a alternativa de ordem N na questao visivel e espera o PUT de autosave RESPONDER
  // (o rotulo "salvo" some rapido demais para servir de sincronizacao confiavel).
  async function marcar(page: import("@playwright/test").Page, ordemAlternativa: number) {
    const salvou = page.waitForResponse(
      (r) => r.url().includes("/respostas") && r.request().method() === "PUT",
    );
    await page.getByRole("radio").nth(ordemAlternativa - 1).check();
    await salvou;
  }

  async function irParaQuestao(page: import("@playwright/test").Page, ordem: number) {
    // no desktop a lista de questoes esta sempre visivel na lateral.
    await page.getByRole("button", { name: `Questão ${ordem}`, exact: true }).click();
    await expect(page.getByText(`Questão ${ordem} de`)).toBeVisible();
  }

  test("autosave concorrente: cada aba grava a sua questao e a ultima escrita vence", async ({
    browser,
    playwright,
  }) => {
    const { provaId } = await criarProvaPublicada(playwright, 3);
    const { req, ctxA, ctxB, abaA, abaB, tentativaId, questoes } = await duasAbas(
      browser,
      playwright,
      provaId,
    );

    // aba A responde a questao 1 (alternativa A); aba B responde a questao 2 (alternativa B).
    await marcar(abaA, 1);
    await irParaQuestao(abaB, 2);
    await marcar(abaB, 2);

    let servidor = await respostasNoServidor(req, tentativaId);
    expect(servidor.get(questoes[0].id)).toBe(questoes[0].alternativas[0].id);
    expect(servidor.get(questoes[1].id)).toBe(questoes[1].alternativas[1].id);

    // a aba B volta a questao 1 e marca OUTRA alternativa: upsert por (tentativa, questao),
    // entao a ULTIMA escrita vence e nao aparece resposta duplicada da mesma questao.
    await irParaQuestao(abaB, 1);
    await marcar(abaB, 3);

    servidor = await respostasNoServidor(req, tentativaId);
    expect(servidor.get(questoes[0].id)).toBe(questoes[0].alternativas[2].id);
    expect(servidor.size).toBe(2); // uma linha por questao respondida, nunca duas

    // a aba A ainda tem a resposta antiga na tela (estado otimista dela), mas ao recarregar
    // pega o estado do servidor: a tela nunca inventa resposta.
    await abaA.reload();
    await expect(abaA.getByRole("radio").nth(2)).toBeChecked();

    await ctxA.close();
    await ctxB.close();
  });

  test("entrega numa aba deixa a outra em 409 e mostra a prova como entregue", async ({
    browser,
    playwright,
  }) => {
    const { provaId } = await criarProvaPublicada(playwright, 2);
    const { req, ctxA, ctxB, abaA, abaB, tentativaId, questoes } = await duasAbas(
      browser,
      playwright,
      provaId,
    );

    // a aba B responde tudo e ENTREGA.
    await marcar(abaB, 1);
    await irParaQuestao(abaB, 2);
    await marcar(abaB, 1);
    await abaB.getByRole("button", { name: "Entregar", exact: true }).first().click();
    await abaB.getByRole("dialog", { name: "Entregar prova?" }).getByRole("button", { name: "Entregar" }).click();
    await expect(abaB.getByRole("heading", { name: "Prova entregue" })).toBeVisible();

    // o servidor ja considera a tentativa encerrada: gravar resposta agora e 409.
    const put = await req.put(`/api/tentativas/${tentativaId}/respostas`, {
      data: { questao_id: questoes[0].id, alternativa_id: questoes[0].alternativas[1].id },
    });
    expect(put.status()).toBe(409);

    // e a aba A, ao interagir, sai do limbo e mostra a tela de entregue (antes da R3 ela
    // ficava marcando alternativa e piscando "erro ao salvar").
    await abaA.getByRole("radio").nth(1).check();
    await expect(abaA.getByRole("heading", { name: "Prova entregue" })).toBeVisible();
    await expect(abaA.getByText("erro ao salvar")).toHaveCount(0);

    await ctxA.close();
    await ctxB.close();
  });
});

// ===========================================================================
// (19) RESPONSIVO NO CELULAR · 390x844
// ===========================================================================
test.describe("responsivo no celular", () => {
  test.use({ viewport: CELULAR });

  // Percorre a tela e cobra: sem rolagem horizontal e com os elementos criticos visiveis.
  // A espera curta deixa a transicao da gaveta terminar: medir no meio do translate acusaria
  // overflow de um elemento que esta a caminho de sair da tela.
  async function semOverflow(page: import("@playwright/test").Page, onde: string) {
    await page.waitForTimeout(250);
    expect(await temOverflowHorizontal(page), `overflow horizontal em ${onde}`).toBe(false);
  }

  test("landing e login cabem na tela do celular", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Entrar" }).first()).toBeVisible();
    await semOverflow(page, "landing");

    await page.getByRole("link", { name: "Entrar" }).first().click();
    await page.waitForURL("**/login");
    await expect(page.getByLabel("Matrícula ou e-mail institucional")).toBeVisible();
    await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeVisible();
    await semOverflow(page, "login");
  });

  test("home do aluno, matéria e PROVA são utilizáveis no celular", async ({ page, playwright }) => {
    const { provaId, turmaId } = await criarProvaPublicada(playwright, 3);
    const { email, req } = await cadastrarAluna(playwright, "Aluna Celular");
    const { tentativaId } = await iniciarTentativa(req, provaId);

    await login(page, email, SENHA_SEED, "aluno");
    await semOverflow(page, "home do aluno");

    await page.goto(`/aluno/turmas/${turmaId}`);
    await expect(page.getByRole("heading").first()).toBeVisible();
    await semOverflow(page, "matéria do aluno");

    // TELA DA PROVA · a critica. A lista de questoes vira gaveta; enunciado, alternativas e
    // Entregar continuam acessiveis.
    await page.goto(`/aluno/provas/${tentativaId}`);
    await expect(page.getByLabel("Tempo restante")).toBeVisible();
    await semOverflow(page, "prova");

    // elementos criticos da prova inteiros dentro da tela
    await dentroDaTela(page.getByLabel("Tempo restante"), "cronômetro");
    await dentroDaTela(page.getByText("Questão 1 de"), "indicador de questão");
    await dentroDaTela(page.getByRole("button", { name: "Abrir lista de questões" }), "menu de questões");

    // alternativas clicaveis com a largura toda
    const alternativas = page.getByRole("radio");
    await expect(alternativas).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      await dentroDaTela(alternativas.nth(i), `alternativa ${i + 1}`);
    }
    await alternativas.first().check();
    await expect(alternativas.first()).toBeChecked();
    await semOverflow(page, "prova com alternativa marcada");

    // a gaveta de questoes abre por cima, e navegar por ela fecha e leva para a questao
    await page.getByRole("button", { name: "Abrir lista de questões" }).click();
    const itemQuestao2 = page.getByRole("button", { name: "Questão 2", exact: true });
    await expect(itemQuestao2).toBeVisible();
    await itemQuestao2.click();
    await expect(page.getByText("Questão 2 de")).toBeVisible();
    await semOverflow(page, "prova com gaveta aberta");

    // ate a ultima questao: o botao Entregar precisa estar visivel e clicavel no celular
    await page.getByRole("radio").first().check();
    await page.getByRole("button", { name: "Próxima" }).click();
    await page.getByRole("radio").first().check();
    const entregar = page.getByRole("button", { name: "Entregar", exact: true }).first();
    await expect(entregar).toBeEnabled();
    await dentroDaTela(entregar, "botão Entregar");
    await semOverflow(page, "prova na última questão");
  });

  test("resultado do aluno e dashboard do professor cabem no celular", async ({ page }) => {
    // usa o volume do seed (prova com prazo vencido e tentativas entregues), sem escrever nada.
    const tentativa = await prisma.tentativa.findFirst({
      where: { prova: { titulo: "Simulado ENADE · P1" }, status: "entregue" },
      include: { aluno: { include: { usuario: { select: { email: true } } } }, prova: true },
    });
    expect(tentativa, 'seed sem tentativa entregue no "Simulado ENADE · P1"').not.toBeNull();

    await login(page, tentativa!.aluno.usuario.email, SENHA_SEED, "aluno");
    await page.goto(`/aluno/resultados/${tentativa!.id}`);
    await expect(page.getByRole("heading", { name: "Sua nota" })).toBeVisible();
    await semOverflow(page, "resultado do aluno");

    // dashboard do professor sobre a mesma prova (40+ alunos na serie por aluno)
    await page.context().clearCookies();
    await login(page, EMAIL_PROF, SENHA_SEED, "professor");
    await page.goto(`/professor/estatisticas/provas/${tentativa!.prova_id}`);
    await expect(page.getByText("Alunos que fizeram")).toBeVisible();
    await dentroDaTela(page.getByText("Alunos que fizeram"), "KPI de adesão");
    await dentroDaTela(page.getByLabel("Filtrar:"), "select de filtro");
    await semOverflow(page, "dashboard do professor");

    // a serie por aluno com 40+ entregas vem cortada no topo e abre com "ver todos"
    await page.getByLabel("Filtrar:").selectOption("aluno");
    const verTodos = page.getByRole("button", { name: /ver todos \(\d+\)/ });
    await expect(verTodos).toBeVisible();
    await semOverflow(page, "dashboard por aluno");
    await verTodos.click();
    await expect(page.getByRole("button", { name: /ver só o top \d+/ })).toBeVisible();
    await semOverflow(page, "dashboard por aluno com a série inteira");
  });
});

// ===========================================================================
// (20) NAVEGACAO POR TECLADO
// ===========================================================================
test.describe("navegação por teclado", () => {
  test("login inteiro pelo teclado, sem mouse", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Matrícula ou e-mail institucional").focus();
    await page.keyboard.type(EMAIL_PROF);
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Senha")).toBeFocused();
    await page.keyboard.type(SENHA_SEED);
    // Enter dentro do formulario submete (o botao e type=submit)
    await page.keyboard.press("Enter");
    await page.waitForURL("**/professor");
  });

  test("prova operável por tab, setas e enter", async ({ page, playwright }) => {
    const { provaId } = await criarProvaPublicada(playwright, 2);
    const { email, req } = await cadastrarAluna(playwright, "Aluna Teclado");
    const { tentativaId } = await iniciarTentativa(req, provaId);
    await login(page, email, SENHA_SEED, "aluno");
    await page.goto(`/aluno/provas/${tentativaId}`);
    await expect(page.getByLabel("Tempo restante")).toBeVisible();

    // um grupo de radio recebe foco pelo teclado e as SETAS trocam a alternativa marcada
    const alternativas = page.getByRole("radio");
    await alternativas.first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(alternativas.nth(1)).toBeChecked();
    await page.keyboard.press("ArrowDown");
    await expect(alternativas.nth(2)).toBeChecked();
    await page.keyboard.press("ArrowUp");
    await expect(alternativas.nth(1)).toBeChecked();
    await expect(page.getByText("· salvo")).toBeVisible();

    // Tab a partir do grupo chega em "Próxima" (a marcada e o unico radio tabulavel do grupo)
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Próxima" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Questão 2 de")).toBeVisible();

    // ultima questao: marca pelo teclado e chega em Entregar com Tab + Enter
    await page.getByRole("radio").first().focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("radio").first()).toBeChecked();
    const entregar = page.getByRole("button", { name: "Entregar", exact: true }).last();
    await entregar.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Entregar prova?" })).toBeVisible();
  });
});

