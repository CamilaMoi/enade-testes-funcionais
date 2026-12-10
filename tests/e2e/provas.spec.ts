import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { loginProfessor, loginAluna, SENHA_SEED } from "./helpers";

// E2E da Etapa 5 · geracao de prova ponta a ponta.
// Cobre: professor cria prova valida (2 assuntos) e ve o preview com gabarito; publica e a prova
// aparece para a aluna (sem gabarito, so metadados); soma errada -> 400; pedir mais questoes que
// o disponivel -> 422 com disponivel_por_assunto; aluno recebe 403 ao criar; descartar rascunho
// remove. Seed: prof dono da turma 8KQ2ZP (materia TEC-301, curso 1). Assuntos do curso 1:
// Estruturas de Dados (3), POO (3), Redes (2), Banco de Dados (2).
// Limpeza cirurgica: cada prova criada nos testes e deletada no fim (o servidor exclui rascunho
// sempre; publicada sem tentativas tambem), para que reruns comecem limpos e nao esgotem o pool.

// ids das provas criadas em qualquer teste desta suite (para limpeza no afterAll)
const provasCriadas = new Set<number>();

// prazo ISO no futuro (formato datetime-local convertido no client; aqui mandamos ISO direto)
function prazoFuturoISO(diasFrente = 7): string {
  return new Date(Date.now() + diasFrente * 24 * 60 * 60 * 1000).toISOString();
}

// Descobre o id da turma seed e um mapa nome->assunto do curso, autenticado como professor.
async function contextoSeed(req: APIRequestContext) {
  const rt = await req.get("/api/turmas");
  const turmas = (await rt.json()) as Array<{ id: number; materia: { codigo: string } }>;
  const turma = turmas.find((t) => t.materia.codigo === "TEC-301") ?? turmas[0];
  const ra = await req.get("/api/assuntos?curso_id=1");
  const assuntos = (await ra.json()) as Array<{ id: number; nome: string; qtd_questoes: number }>;
  const porNome = new Map(assuntos.map((a) => [a.nome, a]));
  return { turmaId: turma.id, assuntos, porNome };
}

test.afterAll(async ({ playwright }) => {
  // limpeza cirurgica: loga como professor e deleta cada prova criada.
  const ctx = await playwright.request.newContext({ baseURL: "http://localhost:3100" });
  await ctx.post("/api/auth/login", {
    data: { identificador: "prof@uea.edu.br", senha: SENHA_SEED },
  });
  for (const id of provasCriadas) {
    await ctx.delete(`/api/provas/${id}`).catch(() => {});
  }
  await ctx.dispose();
});

// --- fluxo completo pela UI: professor cria (2 assuntos), ve preview, publica; aluna ve sem gabarito ---
test("professor cria prova valida (2 assuntos), ve preview com gabarito e publica; aluna ve sem gabarito", async ({
  page,
}) => {
  await loginProfessor(page);
  const { turmaId, assuntos } = await contextoSeed(page.request);

  // dois assuntos com pelo menos 1 questao cada
  const comQuestoes = assuntos.filter((a) => a.qtd_questoes >= 1).slice(0, 2);
  expect(comQuestoes.length).toBe(2);

  // abre a turma seed pela home do professor
  await abrirTurmaProfessor(page, turmaId);

  // aba Provas: clica no card "+" que abre o modal real
  await page.getByRole("button", { name: "Criar prova" }).click();
  const dialogo = page.getByRole("dialog");
  await expect(dialogo).toBeVisible();

  const titulo = `Prova E2E ${Date.now()}`;
  await dialogo.getByLabel("Título").fill(titulo);
  await dialogo.getByLabel("Prazo (data e hora)").fill(datetimeLocalFuturo());
  await dialogo.getByLabel("Tempo (min)").fill("60");

  // monta a nuvem: adiciona os 2 assuntos pelo dropdown "Adicionar assunto"
  const dropdown = dialogo.getByLabel("Adicionar assunto");
  await dropdown.selectOption({ value: String(comQuestoes[0].id) });
  await dropdown.selectOption({ value: String(comQuestoes[1].id) });

  // quantidade 1 em cada (default ja e 1); total esperado = 2
  await expect(dialogo.getByLabel("Total de questões")).toHaveText("2");

  await dialogo.getByRole("button", { name: "Gerar prova" }).click();

  // navega para o preview /professor/turmas/:id/provas/:provaId
  await page.waitForURL(/\/professor\/turmas\/\d+\/provas\/\d+$/);
  const provaId = Number(page.url().match(/\/provas\/(\d+)$/)![1]);
  provasCriadas.add(provaId);

  // preview mostra o titulo, 2 questoes numeradas e a alternativa correta marcada (gabarito)
  await expect(page.getByRole("heading", { name: titulo })).toBeVisible();
  await expect(page.getByText("1.", { exact: false }).first()).toBeVisible();
  // pelo menos uma alternativa marcada como correta (check verde · gabarito visivel ao professor)
  await expect(page.getByLabel("Alternativa correta").first()).toBeVisible();

  // publica: volta para a materia e a prova aparece listada como Publicada
  await page.getByRole("button", { name: "Publicar" }).click();
  await page.waitForURL(/\/professor\/turmas\/\d+$/);
  await expect(page.getByText(titulo)).toBeVisible();
  // R5 · a asserção olha o STATUS DO CARD DESTA prova, não "existe algum 'Publicada' na tela".
  // Execução interrompida antes do afterAll deixa prova órfã na turma seed, e a versão antiga
  // (getByText("Publicada")) quebrava em strict mode no rerun seguinte por achar duas.
  const cartaoDaProva = page.locator("div.rounded-2xl").filter({ hasText: titulo });
  await expect(cartaoDaProva.getByText("Publicada")).toBeVisible();

  // --- aluna ve a prova publicada, sem gabarito, metadados certos ---
  await page.context().clearCookies();
  await loginAluna(page);

  // GET /api/provas/:id como aluna: so metadados, sem questoes/gabarito
  const respAluna = await page.request.get(`/api/provas/${provaId}`);
  expect(respAluna.status()).toBe(200);
  const dtoAluna = await respAluna.json();
  expect(dtoAluna.titulo).toBe(titulo);
  expect(dtoAluna.total_questoes).toBe(2);
  expect(dtoAluna.status).toBe("publicada");
  expect(dtoAluna.questoes).toBeUndefined(); // aluno nao recebe questoes nem gabarito

  // a prova aparece na aba Provas da materia da aluna
  await abrirTurmaAluna(page, turmaId);
  await expect(page.getByText(titulo)).toBeVisible();
  await expect(page.getByText("Iniciar prova")).toBeVisible();
  // aluno nunca ve "Correta" (gabarito) na tela da materia
  await expect(page.getByText("Correta")).toHaveCount(0);
});

// --- soma das quantidades != total_questoes -> 400 ---
test("soma das quantidades diferente do total de questoes retorna 400", async ({ page }) => {
  await loginProfessor(page);
  const { turmaId, assuntos } = await contextoSeed(page.request);
  const assunto = assuntos.find((a) => a.qtd_questoes >= 1)!;

  const resp = await page.request.post("/api/provas", {
    data: {
      turma_id: turmaId,
      titulo: "Prova soma errada",
      prazo: prazoFuturoISO(),
      duracao_min: 60,
      total_questoes: 5, // total declara 5
      permitir_repetidas: false,
      assuntos: [{ assunto_id: assunto.id, quantidade: 1 }], // soma real = 1
    },
  });
  expect(resp.status()).toBe(400);
  const dados = await resp.json();
  expect(dados.erro).toBeTruthy();

  // seguranca: se por bug criou algo, registra para limpeza (nao deveria)
  if (dados.id) provasCriadas.add(dados.id);
});

// --- pedir mais questoes que o disponivel -> 422 com disponivel_por_assunto ---
test("pedir mais questoes que o disponivel retorna 422 com disponivel_por_assunto", async ({
  page,
}) => {
  await loginProfessor(page);
  const { turmaId, assuntos } = await contextoSeed(page.request);
  // escolhe um assunto e pede mais do que existe nele (qtd + 5)
  const assunto = assuntos.find((a) => a.qtd_questoes >= 1)!;
  const pedido = assunto.qtd_questoes + 5;

  const resp = await page.request.post("/api/provas", {
    data: {
      turma_id: turmaId,
      titulo: "Prova sem questoes suficientes",
      prazo: prazoFuturoISO(),
      duracao_min: 60,
      total_questoes: pedido,
      permitir_repetidas: true, // isola o teste do estado de provas anteriores da turma
      assuntos: [{ assunto_id: assunto.id, quantidade: pedido }],
    },
  });
  expect(resp.status()).toBe(422);
  const dados = await resp.json();
  expect(dados.erro).toBeTruthy();
  expect(dados.disponivel_por_assunto).toBeTruthy();
  // o disponivel do assunto pedido bate com a quantidade real no banco
  expect(dados.disponivel_por_assunto[String(assunto.id)]).toBe(assunto.qtd_questoes);
});

// --- aluno recebe 403 ao criar prova ---
test("aluno recebe 403 ao criar prova", async ({ page }) => {
  await loginAluna(page);
  // precisa de um turma_id valido; a aluna nao ve /api/turmas de professor, mas o guard
  // barra antes de qualquer checagem de turma. Usa turma_id 1 (seed).
  const resp = await page.request.post("/api/provas", {
    data: {
      turma_id: 1,
      titulo: "Tentativa de aluno",
      prazo: prazoFuturoISO(),
      duracao_min: 60,
      total_questoes: 1,
      permitir_repetidas: true,
      assuntos: [{ assunto_id: 1, quantidade: 1 }],
    },
  });
  expect(resp.status()).toBe(403);
});

// --- descartar rascunho remove a prova ---
test("descartar rascunho remove a prova", async ({ page }) => {
  await loginProfessor(page);
  const { turmaId, assuntos } = await contextoSeed(page.request);
  const assunto = assuntos.find((a) => a.qtd_questoes >= 1)!;

  // cria um rascunho via API (permitir_repetidas para nao depender do pool ja usado)
  const respCriar = await page.request.post("/api/provas", {
    data: {
      turma_id: turmaId,
      titulo: `Rascunho descartavel ${Date.now()}`,
      prazo: prazoFuturoISO(),
      duracao_min: 45,
      total_questoes: 1,
      permitir_repetidas: true,
      assuntos: [{ assunto_id: assunto.id, quantidade: 1 }],
    },
  });
  expect(respCriar.status()).toBe(201);
  const criada = await respCriar.json();
  const provaId = criada.id as number;
  provasCriadas.add(provaId);
  expect(criada.status).toBe("rascunho");
  expect(criada.questoes.length).toBe(1);

  // abre o preview e clica em Descartar
  await abrirTurmaProfessor(page, turmaId);
  await page.goto(`/professor/turmas/${turmaId}/provas/${provaId}`);
  await expect(page.getByRole("button", { name: "Descartar" })).toBeVisible();
  await page.getByRole("button", { name: "Descartar" }).click();

  // volta para a materia; a prova sumiu (GET /api/provas/:id -> 404)
  await page.waitForURL(/\/professor\/turmas\/\d+$/);
  const respAposDescartar = await page.request.get(`/api/provas/${provaId}`);
  expect(respAposDescartar.status()).toBe(404);
  provasCriadas.delete(provaId); // ja removida
});

// ---------------------------------------------------------------------------
// helpers de navegacao
// ---------------------------------------------------------------------------
async function abrirTurmaProfessor(page: Page, turmaId: number) {
  // vai direto para a pagina da turma (a home ja foi validada em turmas.spec)
  await page.goto(`/professor/turmas/${turmaId}`);
  await expect(page.getByRole("tab", { name: "Provas" })).toBeVisible();
}

async function abrirTurmaAluna(page: Page, turmaId: number) {
  // garante que a aluna esta inscrita na turma seed (idempotente) antes de abrir
  await page.request.post("/api/turmas/entrar", {
    data: { codigo_convite: "8KQ2ZP" },
  });
  await page.goto(`/aluno/turmas/${turmaId}`);
  await expect(page.getByRole("tab", { name: "Provas" })).toBeVisible();
}

// converte "agora + 7 dias" para o formato do input datetime-local (YYYY-MM-DDTHH:mm, hora local)
function datetimeLocalFuturo(diasFrente = 7): string {
  const d = new Date(Date.now() + diasFrente * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
