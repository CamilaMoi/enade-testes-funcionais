// Schemas Zod do modulo Tentativas (contrato v1.1).
// So o autosave de resposta tem corpo: { questao_id, alternativa_id|null }.
// Iniciar e entregar nao tem corpo (o id da tentativa/prova vem da URL); a autoridade
// (prazo, dono, tempo, nota) e toda do service, o schema so garante o formato do PUT.
import { z } from "zod";

// PUT /api/tentativas/:id/respostas · autosave de UMA resposta.
// alternativa_id null = desmarcar (aluno tirou a resposta). questao_id sempre presente.
export const schemaSalvarResposta = z.object({
  questao_id: z.coerce.number().int().positive("Questao invalida"),
  alternativa_id: z
    .union([z.coerce.number().int().positive(), z.null()])
    .optional()
    .transform((v) => (v === undefined ? null : v)),
  // R6 · discursiva: autosave do texto. Limite de 5000 caracteres (o service confere de novo).
  texto: z
    .union([z.string().max(5000, "A resposta passa do limite de 5000 caracteres"), z.null()])
    .optional()
    .transform((v) => (v === undefined ? null : v)),
});

// PUT /api/tentativas/:id/correcoes/:questaoId (professor dono) · R6, contrato v1.8.
// nota_manual de 0 a 100 (a nota da TENTATIVA nunca vem do client: o servidor recalcula).
export const schemaCorrigirDiscursiva = z.object({
  nota_manual: z.coerce
    .number()
    .min(0, "A nota vai de 0 a 100")
    .max(100, "A nota vai de 0 a 100"),
  comentario: z
    .union([z.string().trim().max(2000, "Comentário longo demais"), z.null()])
    .optional()
    .transform((v) => (v === undefined ? null : v)),
});

export type DadosSalvarResposta = z.infer<typeof schemaSalvarResposta>;
export type DadosCorrigirDiscursiva = z.infer<typeof schemaCorrigirDiscursiva>;
