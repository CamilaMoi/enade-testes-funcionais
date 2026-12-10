// Schemas Zod do modulo Banco de questoes (contrato v1 + CRUD da v1.4).
// Rotas/JSON em snake_case. Reutilizavel no client quando util.
import { z } from "zod";

// GET /api/assuntos?curso_id= · valida o parametro de query.
export const schemaListarAssuntos = z.object({
  curso_id: z.coerce.number().int().positive("curso_id invalido"),
});

// POST /api/questoes/importar (multipart) · valida o campo assunto_id do form.
// O arquivo CSV e tratado a parte (nao passa por zod: e um File/stream).
export const schemaImportarQuestoes = z.object({
  assunto_id: z.coerce.number().int().positive("Selecione um assunto"),
});

// ---------------------------------------------------------------------------
// CRUD do banco de questoes (contrato v1.4)
// ---------------------------------------------------------------------------

// GET /api/questoes?assunto_id=&busca=&pagina= · todos os parametros sao opcionais.
// String vazia (o que o browser manda quando o campo esta limpo) e tratada como ausente,
// por isso o preprocess: sem ele, z.coerce.number() transformaria "" em 0.
const opcionalVazio = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === "" || v === null || v === undefined ? undefined : v), schema.optional());

export const schemaListarQuestoes = z.object({
  assunto_id: opcionalVazio(z.coerce.number().int().positive("assunto_id invalido")),
  busca: opcionalVazio(z.string().trim().max(200, "Busca longa demais")),
  pagina: opcionalVazio(z.coerce.number().int().positive("pagina invalida")),
});

// PUT /api/questoes/:id · corpo JSON com a questao inteira (enunciado, fonte, assunto,
// as 4 alternativas com justificativa, e a ordem da alternativa correta).
const schemaAlternativaEdicao = z.object({
  ordem: z.coerce.number().int().min(1).max(4),
  texto: z.string().trim().min(1, "Preencha o texto de todas as alternativas"),
  justificativa: z.string().trim().min(1, "Preencha a justificativa de todas as alternativas"),
});

// fonte e opcional em toda questao: string vazia vira null (a coluna aceita null).
const fonteOpcional = z
  .preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(200, "Fonte longa demais").nullable(),
  )
  .default(null);

// Campos comuns a criar e editar (o tipo entra so na criacao: questao nao troca de tipo).
const camposBaseQuestao = {
  assunto_id: z.coerce.number().int().positive("Selecione um assunto"),
  enunciado: z.string().trim().min(1, "Informe o enunciado"),
  fonte: fonteOpcional,
  correta: z.coerce.number().int().min(1, "Marque a alternativa correta").max(4).optional(),
  alternativas: z.array(schemaAlternativaEdicao).optional(),
  resposta_esperada: z.string().trim().min(1, "Informe a resposta esperada").optional(),
};

// Regras por tipo. Uniao discriminada em zod nao combina bem com refinamentos, entao a
// validacao cruzada roda num superRefine unico, com mensagem util para a UI.
function validarPorTipo(
  d: {
    correta?: number;
    alternativas?: { ordem: number }[];
    resposta_esperada?: string;
  },
  tipo: "multipla_escolha" | "discursiva",
  ctx: z.RefinementCtx,
) {
  const erro = (message: string) => ctx.addIssue({ code: "custom", message });

  if (tipo === "discursiva") {
    if (!d.resposta_esperada) erro("Informe a resposta esperada da questão discursiva");
    return;
  }
  const alternativas = d.alternativas ?? [];
  if (alternativas.length !== 4) {
    erro("A questão precisa de 4 alternativas");
    return;
  }
  if (new Set(alternativas.map((a) => a.ordem)).size !== 4) {
    erro("As alternativas precisam ter ordens distintas de 1 a 4");
    return;
  }
  if (d.correta === undefined || !alternativas.some((a) => a.ordem === d.correta)) {
    erro("A alternativa correta precisa ser uma das alternativas enviadas");
  }
}

// PUT /api/questoes/:id · o corpo depende do TIPO da questao (que nao muda na edicao).
// Sem resposta_esperada no corpo, trata como multipla escolha; o service confere contra o
// tipo real gravado no banco.
export const schemaEditarQuestao = z
  .object(camposBaseQuestao)
  .superRefine((d, ctx) =>
    validarPorTipo(d, d.resposta_esperada !== undefined ? "discursiva" : "multipla_escolha", ctx),
  );

// POST /api/questoes (R6, contrato v1.8) · criacao manual pela UI.
// Discursiva EXIGE resposta_esperada (guia de correcao do professor).
export const schemaCriarQuestao = z
  .object({
    tipo: z.enum(["multipla_escolha", "discursiva"]),
    ...camposBaseQuestao,
  })
  .superRefine((d, ctx) => validarPorTipo(d, d.tipo, ctx));

export type DadosListarAssuntos = z.infer<typeof schemaListarAssuntos>;
export type DadosImportarQuestoes = z.infer<typeof schemaImportarQuestoes>;
export type DadosListarQuestoes = z.infer<typeof schemaListarQuestoes>;
export type DadosEditarQuestao = z.infer<typeof schemaEditarQuestao>;
export type DadosCriarQuestaoEntrada = z.infer<typeof schemaCriarQuestao>;
