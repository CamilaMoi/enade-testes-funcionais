// Schemas Zod para os endpoints de turmas (contrato v1).
// Reutilizaveis no client quando util. Rotas/JSON em snake_case.
import { z } from "zod";

// POST /api/turmas (professor): cria turma a partir de uma materia + periodo.
// O codigo_convite e gerado no servidor, nao entra no corpo.
export const schemaCriarTurma = z.object({
  materia_id: z.coerce.number().int().positive("Selecione uma materia"),
  periodo: z.string().trim().min(1, "Informe o periodo"),
});

// POST /api/turmas/entrar (aluno): entra por codigo de convite.
// Normaliza para maiusculas e remove espacos (o input aceita minusculas/hifen visual).
export const schemaEntrarTurma = z.object({
  codigo_convite: z
    .string()
    .trim()
    .min(1, "Informe o codigo de convite")
    .transform((c) => c.replace(/[\s-]/g, "").toUpperCase()),
});

// PUT /api/turmas/:id (professor dono): edita a turma. Onda 1 so permite o periodo;
// a materia nao muda (para outra materia, cria-se outra turma).
export const schemaEditarTurma = z.object({
  periodo: z.string().trim().min(1, "Informe o periodo"),
});

export type DadosCriarTurma = z.infer<typeof schemaCriarTurma>;
export type DadosEditarTurma = z.infer<typeof schemaEditarTurma>;
export type DadosEntrarTurma = z.infer<typeof schemaEntrarTurma>;
