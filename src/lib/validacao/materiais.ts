// Schemas Zod do modulo Materiais de estudo (contrato v1.4).
// POST /api/turmas/:id/materiais e multipart: o arquivo nao passa por zod (e um File),
// so os campos de texto do form.
import { z } from "zod";

export const schemaEnviarMaterial = z.object({
  titulo: z
    .string()
    .trim()
    .min(1, "Informe o titulo do material")
    .max(200, "Titulo muito longo (max 200 caracteres)"),
  // assunto e opcional: o form manda "" quando nao escolhem nada.
  assunto_id: z.preprocess(
    (v) => (v === "" || v === null || v === undefined ? undefined : v),
    z.coerce.number().int().positive("Assunto invalido").optional(),
  ),
});

export type DadosEnviarMaterial = z.infer<typeof schemaEnviarMaterial>;
