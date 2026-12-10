// Schemas zod do modulo Estatisticas (Etapa 8).
import { z } from "zod";

// GET /api/stats/provas/:id?por= · filtro do dashboard. Default "assunto" quando ausente.
export const schemaFiltroDashboard = z
  .enum(["assunto", "questao", "aluno"])
  .default("assunto");

// GET /api/stats/provas/:id?aluno_id= · recorte por aluno (v1.3). Inteiro positivo quando presente.
export const schemaAlunoId = z.coerce.number().int().positive();
