// Schemas Zod da recuperacao de senha (contrato v1.11).
import { z } from "zod";

export const schemaRecuperar = z.object({
  email: z.string().email("Email invalido"),
});

// senha_nova exige minimo 8 (mais forte que o cadastro, que aceita 6). O handler mapeia falha de
// senha para 422 e ausencia de token para 400.
export const schemaRedefinir = z.object({
  token: z.string().min(1, "Token obrigatorio"),
  senha_nova: z.string().min(8, "A nova senha deve ter pelo menos 8 caracteres"),
});
