import { test, expect, type Page } from "@playwright/test";
import { EMAIL_PROF, SENHA_SEED, alertaDaTela, csvComMarca, lerCsv, loginPelaTela, marcaUnica, novoPrisma } from "./apoio";

// Fluxo crítico 2 · importação de questões por CSV pela tela do professor
// (aba "Adicionar questões" da turma). Massa em tests/ui/dados, copiada da Entrega 1.
// Cada teste marca os enunciados com um sufixo único: a regra de duplicata do import não
// interfere entre execuções, e a limpeza apaga só o que o teste criou.

const marcasCriadas: string[] = [];

test.afterAll(async () => {
  // limpeza cirúrgica: só as questões com a marca dos testes desta suíte.
  const prisma = novoPrisma();
  try {
    for (const marca of marcasCriadas) {
      const qs = await prisma.questao.findMany({
        where: { enunciado: { contains: marca } },
        select: { id: true },
      });
      const ids = qs.map((q) => q.id);
      if (ids.length === 0) continue;
      await prisma.resposta.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.provaQuestao.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.alternativa.deleteMany({ where: { questao_id: { in: ids } } });
      await prisma.questao.deleteMany({ where: { id: { in: ids } } });
    }
  } finally {
    await prisma.$disconnect();
  }
});

// Login do professor pela tela e abertura da aba de importação da turma seed.
async function abrirTelaDeImportacao(page: Page) {
  await loginPelaTela(page, EMAIL_PROF, SENHA_SEED, "professor");
  const rt = await page.request.get("/api/turmas");
  const turmas = (await rt.json()) as Array<{ id: number; materia: { codigo: string } }>;
  const turma = turmas.find((t) => t.materia.codigo === "TEC-301") ?? turmas[0];
  await page.goto(`/professor/turmas/${turma.id}?aba=questoes`);
  await expect(page.getByRole("heading", { name: "Adicionar questões ao banco" })).toBeVisible();

  // escolhe o primeiro assunto real do curso (espera a lista sair do "Carregando...")
  const seletor = page.locator("#assunto-import");
  await expect(seletor).toBeEnabled();
  await seletor.selectOption({ index: 1 });
}

// Anexa um arquivo (bytes em memória) no input de upload e confirma.
async function anexarEEnviar(page: Page, nome: string, conteudo: Buffer) {
  await page.getByLabel("Carregar arquivo CSV").setInputFiles({
    name: nome,
    mimeType: "text/csv",
    buffer: conteudo,
  });
  // o nome do arquivo aparece na dropzone: a tela registrou o anexo
  await expect(page.getByText(nome, { exact: true })).toBeVisible();
  const botao = page.getByRole("button", { name: "Adicionar ao banco" });
  await expect(botao).toBeEnabled();
  await botao.click();
}

test("CSV válido importado pela tela mostra a contagem de questões adicionadas", async ({ page }) => {
  // CT-03: importação de CSV UTF-8 com BOM (massa valido-bom.csv da E1, 2 questões); cobre também o caminho feliz do CT-01
  const marca = marcaUnica("IMP");
  marcasCriadas.push(marca);
  await abrirTelaDeImportacao(page);
  await anexarEEnviar(page, "valido-bom.csv", csvComMarca("valido-bom.csv", marca));

  await expect(page.getByRole("status")).toHaveText(/2 questões adicionadas/);
  await expect(page.getByText(/linhas? rejeitadas?/)).toHaveCount(0);
  await expect(alertaDaTela(page)).toHaveCount(0);

  // confirma no banco que exatamente as 2 questões com a marca existem, acentos íntegros
  const prisma = novoPrisma();
  try {
    const qs = await prisma.questao.findMany({ where: { enunciado: { contains: marca } } });
    expect(qs).toHaveLength(2);
    expect(qs.some((q) => q.enunciado.includes("busca binária"))).toBe(true);
  } finally {
    await prisma.$disconnect();
  }
});

test("arquivo completamente vazio mostra erro claro e não importa nada", async ({ page }) => {
  // CT-07 (negativo): arquivo de zero bytes é recusado antes do parser
  await abrirTelaDeImportacao(page);
  await anexarEEnviar(page, "vazio.csv", lerCsv("vazio.csv"));

  await expect(alertaDaTela(page)).toHaveText("Anexe um arquivo CSV ou ZIP");
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("arquivo só com cabeçalho mostra erro distinto do arquivo vazio", async ({ page }) => {
  // CT-08 (negativo): cabeçalho sem dados tem mensagem própria, diferente da do vazio
  await abrirTelaDeImportacao(page);
  await anexarEEnviar(page, "so-cabecalho.csv", lerCsv("so-cabecalho.csv"));

  await expect(alertaDaTela(page)).toHaveText("O arquivo tem cabeçalho mas nenhuma questão");
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("CSV com linhas inválidas lista cada linha com um único motivo", async ({ page }) => {
  // CT-11 (negativo): precedência entre falhas simultâneas; linha do arquivo + motivo na tela
  const marca = marcaUnica("IMPF");
  marcasCriadas.push(marca);
  await abrirTelaDeImportacao(page);
  await anexarEEnviar(page, "multiplas-falhas.csv", csvComMarca("multiplas-falhas.csv", marca));

  await expect(page.getByRole("status")).toHaveText(/0 questões adicionadas/);
  await expect(page.getByText("4 linhas rejeitadas")).toBeVisible();

  // tabela Linha | Motivo: exatamente 4 linhas, na ordem e com o motivo da tabela de decisão
  const linhas = page.getByRole("row").filter({ has: page.getByRole("cell") });
  await expect(linhas).toHaveCount(4);
  await expect(linhas.nth(0)).toHaveText(/^2\s*Enunciado vazio$/);
  await expect(linhas.nth(1)).toHaveText(/^3\s*Alternativa B vazia$/);
  await expect(linhas.nth(2)).toHaveText(/^4\s*Coluna correta inválida \(esperado A, B, C ou D\): "Z"$/);
  await expect(linhas.nth(3)).toHaveText(/^5\s*Alternativa C vazia$/);
});
