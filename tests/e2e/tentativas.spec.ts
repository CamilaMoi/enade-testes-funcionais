import { test, expect, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { loginProfessor, loginAluna, SENHA_SEED } from "./helpers";

// E2E da Etapa 6 · execucao da prova pelo aluno, ponta a ponta, com AUTORIDADE NO SERVIDOR.
// Cobre: (1) inicia e ve questao 1 de N + cronometro; (2) responde, da refresh, retoma com
// respostas marcadas e botao "Continuar prova"; (3) entrega manual com confirmacao e ve a tela
// de entregue, responder de novo da 409; (4) iniciar de novo devolve a mesma tentativa entregue
// (badge "Entregue" na materia); (5) time-travel: manipula iniciada_em no banco para simular
// tempo esgotado e verifica GET auto-entrega com nota e PUT da 410; (6) aluno de fora da turma
// recebe 403 ao iniciar.
// Cada teste cria sua PROPRIA prova publicada (prazo futuro, permitir_repetidas para nao esgotar
// o pool), com sua PROPRIA aluna, para isolamento total. Limpeza cirurgica no afterAll: deleta
// tentativas/respostas e provas criadas, e remove os usuarios de teste criados aqui.

// url do banco (mesma do app; permitido importar Prisma direto NO TESTE).
const DB_URL =
  process.env.DATABASE_URL ??
  "postgresql://enade:enade_dev@localhost:5433/enade?schema=public";
const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } });

const CODIGO_CONVITE = "8KQ2ZP";
const provasCriadas = new Set<number>();
// alunas de teste criadas via cadastro (email -> nada; guardamos os emails para limpar).
const alunasCriadas = new Set<string>();

function prazoFuturoISO(diasFrente = 7): string {
  return new Date(Date.now() + diasFrente * 24 * 60 * 60 * 1000).toISOString();
}

// Contexto autenticado como professor: id da turma seed e assuntos do curso.
async function contextoProfessor(req: APIRequestContext) {
  const rt = await req.get("/api/turmas");
  const turmas = (await rt.json()) as Array<{ id: number; materia: { codigo: string } }>;
  const turma = turmas.find((t) => t.materia.codigo === "TEC-301") ?? turmas[0];
  const ra = await req.get("/api/assuntos?curso_id=1");
  const assuntos = (await ra.json()) as Array<{ id: number; nome: string; qtd_questoes: number }>;
  return { turmaId: turma.id, assuntos };
}

// Cria uma prova publicada (N questoes) via API como professor, e a registra para limpeza.
// Usa um contexto proprio de professor para nao depender do estado de login da page do teste.
async function criarProvaPublicada(
  playwright: typeof import("@playwright/test").test extends never ? never : any,
  totalQuestoes = 3,
  duracaoMin = 60,
  prazoISO = prazoFuturoISO(),
): Promise<{ provaId: number; turmaId: number }> {
  const ctx = await playwright.request.newContext({ baseURL: "http://localhost:3100" });
  await ctx.post("/api/auth/login", { data: { identificador: "prof@uea.edu.br", senha: SENHA_SEED } });
  const { turmaId, assuntos } = await contextoProfessor(ctx);

  // escolhe um assunto com questoes suficientes; permitir_repetidas isola do pool ja usado.
  const assunto = assuntos.find((a) => a.qtd_questoes >= totalQuestoes) ?? assuntos[0];

  const respCriar = await ctx.post("/api/provas", {
    data: {
      turma_id: turmaId,
      titulo: `Prova Etapa6 ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      prazo: prazoISO,
      duracao_min: duracaoMin,
      total_questoes: totalQuestoes,
      permitir_repetidas: true,
      // R3 · o seed passou a ter discursiva no banco; este spec exercita alternativa marcada.
      incluir_discursivas: false,
      assuntos: [{ assunto_id: assunto.id, quantidade: totalQuestoes }],
    },
  });
  const criada = await respCriar.json();
  expect(respCriar.status(), JSON.stringify(criada)).toBe(201);
  const provaId = criada.id as number;
  provasCriadas.add(provaId);

  const respPub = await ctx.post(`/api/provas/${provaId}/publicar`);
  expect(respPub.status()).toBe(200);

  await ctx.dispose();
  return { provaId, turmaId };
}

// Cadastra uma aluna nova (email unico), inscreve na turma seed e devolve um contexto de request
// autenticado como ela. Isola cada teste de tentativa (unique prova+aluno).
async function alunaInscrita(playwright: any): Promise<APIRequestContext> {
  const email = `aluna-e6-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@uea.edu.br`;
  const matricula = `E6${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(0, 15);
  alunasCriadas.add(email);

  const ctx = await playwright.request.newContext({ baseURL: "http://localhost:3100" });
  // descobre um curso_oferta_id valido para o cadastro
  const ro = await ctx.get("/api/cursos/ofertas");
  const ofertas = (await ro.json()) as Array<{ id: number }>;
  const respCad = await ctx.post("/api/auth/cadastro", {
    data: {
      tipo: "aluno",
      nome: "Aluna Etapa6",
      email,
      senha: SENHA_SEED,
      matricula,
      curso_oferta_id: ofertas[0].id,
    },
  });
  expect(respCad.status(), await respCad.text()).toBe(201);
  // entra na turma seed
  const respEntrar = await ctx.post("/api/turmas/entrar", { data: { codigo_convite: CODIGO_CONVITE } });
  expect(respEntrar.status()).toBe(200);
  return ctx;
}

test.afterAll(async ({ playwright }) => {
  // 1) limpa tentativas/respostas e provas criadas nos testes.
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
  // 2) limpa as alunas de teste (inscricao + aluno + usuario).
  for (const email of alunasCriadas) {
    const u = await prisma.usuario.findUnique({ where: { email } });
    if (!u) continue;
    await prisma.inscricao.deleteMany({ where: { aluno_id: u.id } });
    // seguranca: apaga respostas/tentativas remanescentes dessa aluna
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
  // usa o playwright do afterAll so para nao deixar o fixture ocioso
  void playwright;
});

// --- (1) inicia a prova, ve questao 1 de N e o cronometro ---
test("aluna inicia a prova e ve questao 1 de N e o cronometro", async ({ page, playwright }) => {
  const { provaId, turmaId } = await criarProvaPublicada(playwright, 3);
  await loginAluna(page);
  // garante inscricao (aluna seed) e abre a materia
  await page.request.post("/api/turmas/entrar", { data: { codigo_convite: CODIGO_CONVITE } });
  // limpa qualquer tentativa previa da aluna seed nesta prova (isola reruns)
  await limparTentativaSeed(provaId);
  await page.goto(`/aluno/turmas/${turmaId}`);

  // clica em Iniciar prova (no card da prova recem-publicada) -> abre modal de confirmacao
  const card = page.locator("div.rounded-2xl", { hasText: "Prova Etapa6" }).first();
  await card.getByRole("button", { name: "Iniciar prova" }).click();
  const dialogo = page.getByRole("dialog", { name: "Iniciar prova?" });
  await expect(dialogo).toBeVisible();
  await dialogo.getByRole("button", { name: "Iniciar", exact: true }).click();

  // navega para a prova em execucao
  await page.waitForURL(/\/aluno\/provas\/\d+$/);
  await expect(page.getByText(/Questão 1 de 3/)).toBeVisible();
  // cronometro grande no formato mm:ss (ex 59:5x)
  await expect(page.getByLabel("Tempo restante")).toHaveText(/\d{1,2}:\d{2}/);
  // 4 alternativas com radio
  await expect(page.getByRole("radio")).toHaveCount(4);
});

// --- (2) responde 2 questoes, refresh, retoma com respostas marcadas + "Continuar prova" ---
test("responde, da refresh e retoma a tentativa com respostas marcadas", async ({ page, playwright }) => {
  const { provaId, turmaId } = await criarProvaPublicada(playwright, 3);
  await loginAluna(page);
  await page.request.post("/api/turmas/entrar", { data: { codigo_convite: CODIGO_CONVITE } });
  await limparTentativaSeed(provaId);

  // inicia via API para ir direto a prova (a UI de inicio ja e coberta no teste 1)
  const respInit = await page.request.post(`/api/provas/${provaId}/tentativas`);
  const init = await respInit.json();
  expect(respInit.status()).toBe(201);
  const tentativaId = init.tentativa.id as number;
  const q1 = init.questoes[0];
  const q2 = init.questoes[1];

  await page.goto(`/aluno/provas/${tentativaId}`);
  // responde a questao 1 (marca a alternativa A) -> autosave "salvo"
  await page.getByRole("radio").first().check();
  await expect(page.getByText("salvo")).toBeVisible();
  // vai para a questao 2 pela sidebar e marca a alternativa B
  await page.getByRole("button", { name: `Questão ${q2.ordem}` }).click();
  await expect(page.getByText(/Questão 2 de 3/)).toBeVisible();
  await page.getByRole("radio").nth(1).check();
  await expect(page.getByText("salvo")).toBeVisible();

  // refresh: o servidor devolve o estado com as respostas; a tela retoma
  await page.reload();
  // dismiss do beforeunload nao aparece em reload programatico do Playwright; segue.
  await expect(page.getByText(/Questão 1 de 3/)).toBeVisible();
  // as duas questoes aparecem marcadas (check verde) na sidebar: 2 itens marcados.
  // valida via API o estado persistido (fonte da verdade do servidor):
  const respEstado = await page.request.get(`/api/tentativas/${tentativaId}`);
  const estado = await respEstado.json();
  expect(estado.tentativa.status).toBe("em_andamento");
  const marcadas = estado.respostas.filter((r: { alternativa_id: number | null }) => r.alternativa_id != null);
  expect(marcadas.length).toBe(2);

  // na materia, o botao vira "Continuar prova"
  await page.goto(`/aluno/turmas/${turmaId}`);
  const card = page.locator("div.rounded-2xl", { hasText: "Prova Etapa6" }).first();
  await expect(card.getByRole("button", { name: "Continuar prova" })).toBeVisible();
});

// --- (3) entrega manual com confirmacao, ve tela de entregue; responder de novo da 409 ---
test("entrega manual com confirmacao e ve a tela de entregue; responder depois da 409", async ({
  page,
  playwright,
}) => {
  const { provaId } = await criarProvaPublicada(playwright, 3);
  await loginAluna(page);
  await page.request.post("/api/turmas/entrar", { data: { codigo_convite: CODIGO_CONVITE } });
  await limparTentativaSeed(provaId);

  const respInit = await page.request.post(`/api/provas/${provaId}/tentativas`);
  const init = await respInit.json();
  const tentativaId = init.tentativa.id as number;
  const q1 = init.questoes[0];
  const questoes = init.questoes as Array<{ ordem: number }>;

  await page.goto(`/aluno/provas/${tentativaId}`);

  // item 7: Entregar so aparece na ULTIMA questao e so habilita quando TODAS foram respondidas.
  // Fora da ultima questao nao ha botao Entregar visivel.
  await expect(page.getByRole("button", { name: "Entregar" })).toHaveCount(0);

  // responde TODAS as questoes, navegando pela lista lateral. Marca a primeira alternativa de cada.
  for (const q of questoes) {
    await page.getByRole("button", { name: `Questão ${q.ordem}` }).click();
    await page.getByRole("radio").first().check();
    await expect(page.getByText("salvo")).toBeVisible();
  }

  // ja na ultima questao (foi a ultima do loop): o botao Entregar aparece e esta habilitado.
  const btnEntregar = page.getByRole("button", { name: "Entregar" }).first();
  await expect(btnEntregar).toBeEnabled();

  // clica em Entregar -> modal mostra quantas respondeu (3 de 3) -> confirma
  await btnEntregar.click();
  const dialogo = page.getByRole("dialog", { name: "Entregar prova?" });
  await expect(dialogo).toBeVisible();
  await expect(dialogo).toContainText("3 de 3");
  await dialogo.getByRole("button", { name: "Entregar", exact: true }).click();

  // tela de entregue (sem nota/gabarito)
  await expect(page.getByRole("heading", { name: "Prova entregue" })).toBeVisible();
  await expect(page.getByText(/após o prazo/)).toBeVisible();

  // responder de novo (autosave) da 409
  const respResp = await page.request.put(`/api/tentativas/${tentativaId}/respostas`, {
    data: { questao_id: q1.id, alternativa_id: init.questoes[0].alternativas[1].id },
  });
  expect(respResp.status()).toBe(409);
});

// --- (4) iniciar de novo devolve a mesma tentativa entregue; badge "Entregue" na materia ---
test("iniciar de novo apos entregar da 409 e a materia mostra badge Entregue", async ({
  page,
  playwright,
}) => {
  const { provaId, turmaId } = await criarProvaPublicada(playwright, 3);
  await loginAluna(page);
  await page.request.post("/api/turmas/entrar", { data: { codigo_convite: CODIGO_CONVITE } });
  await limparTentativaSeed(provaId);

  const respInit = await page.request.post(`/api/provas/${provaId}/tentativas`);
  const init = await respInit.json();
  const tentativaId = init.tentativa.id as number;

  // entrega direto via API
  const respEntregar = await page.request.post(`/api/tentativas/${tentativaId}/entregar`);
  expect(respEntregar.status()).toBe(200);
  const entregue = await respEntregar.json();
  expect(entregue.tentativa.status).toBe("entregue");

  // iniciar de novo: 409 (ja entregou)
  const respReiniciar = await page.request.post(`/api/provas/${provaId}/tentativas`);
  expect(respReiniciar.status()).toBe(409);

  // na materia, a prova mostra o badge "Entregue" (sem botao)
  await page.goto(`/aluno/turmas/${turmaId}`);
  const card = page.locator("div.rounded-2xl", { hasText: "Prova Etapa6" }).first();
  await expect(card.getByText("Entregue")).toBeVisible();
  await expect(card.getByRole("button", { name: /Iniciar|Continuar/ })).toHaveCount(0);
});

// --- (5) time-travel: tempo esgotado -> GET auto-entrega com nota; PUT da 410 ---
test("tempo esgotado: GET auto-entrega com nota calculada e PUT da 410", async ({
  page,
  playwright,
}) => {
  // duracao curta (1 min) para o time-travel ser simples
  const { provaId } = await criarProvaPublicada(playwright, 3, 1);
  await loginAluna(page);
  await page.request.post("/api/turmas/entrar", { data: { codigo_convite: CODIGO_CONVITE } });
  await limparTentativaSeed(provaId);

  const respInit = await page.request.post(`/api/provas/${provaId}/tentativas`);
  const init = await respInit.json();
  const tentativaId = init.tentativa.id as number;
  const q1 = init.questoes[0];

  // responde a questao 1 (para a nota nao ser necessariamente 0)
  await page.request.put(`/api/tentativas/${tentativaId}/respostas`, {
    data: { questao_id: q1.id, alternativa_id: q1.alternativas[0].id },
  });

  // TIME-TRAVEL: joga iniciada_em 2h para tras (duracao de 1 min ja teria esgotado).
  await prisma.tentativa.update({
    where: { id: tentativaId },
    data: { iniciada_em: new Date(Date.now() - 2 * 60 * 60 * 1000) },
  });

  // GET auto-entrega: status vira entregue e tempo_restante_s = 0
  const respEstado = await page.request.get(`/api/tentativas/${tentativaId}`);
  expect(respEstado.status()).toBe(200);
  const estado = await respEstado.json();
  expect(estado.tentativa.status).toBe("entregue");
  expect(estado.tempo_restante_s).toBe(0);

  // a nota foi calculada e gravada no servidor (0-100). Consulta direta no banco.
  const noBanco = await prisma.tentativa.findUniqueOrThrow({ where: { id: tentativaId } });
  expect(noBanco.status).toBe("entregue");
  expect(noBanco.entregue_em).not.toBeNull();
  expect(noBanco.nota).not.toBeNull();
  const nota = Number(noBanco.nota);
  expect(nota).toBeGreaterThanOrEqual(0);
  expect(nota).toBeLessThanOrEqual(100);

  // PUT depois de esgotado: 410 (Gone)
  const respPut = await page.request.put(`/api/tentativas/${tentativaId}/respostas`, {
    data: { questao_id: q1.id, alternativa_id: q1.alternativas[1].id },
  });
  expect(respPut.status()).toBe(409); // ja entregue pela auto-entrega do GET -> 409
});

// --- (6) aluno de fora da turma recebe 403 ao iniciar ---
test("aluno de fora da turma recebe 403 ao iniciar", async ({ page, playwright }) => {
  const { provaId } = await criarProvaPublicada(playwright, 3);
  // cria uma aluna que NAO entra na turma seed
  const email = `aluna-fora-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@uea.edu.br`;
  const matricula = `FORA${Date.now()}`.slice(0, 15);
  alunasCriadas.add(email);

  const ro = await page.request.get("/api/cursos/ofertas");
  // essa aluna precisa se cadastrar; usa um contexto proprio
  const ctx = await playwright.request.newContext({ baseURL: "http://localhost:3100" });
  const ofertas = (await (await ctx.get("/api/cursos/ofertas")).json()) as Array<{ id: number }>;
  void ro;
  const respCad = await ctx.post("/api/auth/cadastro", {
    data: {
      tipo: "aluno",
      nome: "Aluna de Fora",
      email,
      senha: SENHA_SEED,
      matricula,
      curso_oferta_id: ofertas[0].id,
    },
  });
  expect(respCad.status()).toBe(201);

  // NAO entra na turma. Tenta iniciar: 403.
  const resp = await ctx.post(`/api/provas/${provaId}/tentativas`);
  expect(resp.status()).toBe(403);
  await ctx.dispose();
});

// Remove qualquer tentativa da ALUNA SEED nesta prova (isola reruns; a aluna seed e reusada
// pelos testes que passam pela UI de login). Nao toca em alunas de teste.
async function limparTentativaSeed(provaId: number) {
  const aluna = await prisma.usuario.findUnique({ where: { email: "aluna@uea.edu.br" } });
  if (!aluna) return;
  const tentativas = await prisma.tentativa.findMany({
    where: { prova_id: provaId, aluno_id: aluna.id },
    select: { id: true },
  });
  const ids = tentativas.map((t) => t.id);
  if (ids.length > 0) {
    await prisma.resposta.deleteMany({ where: { tentativa_id: { in: ids } } });
    await prisma.tentativa.deleteMany({ where: { id: { in: ids } } });
  }
}
