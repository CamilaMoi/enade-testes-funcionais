// Schemas Zod dos endpoints de perfil (R4 · contrato v1.10).
import { z } from "zod";

export const schemaEditarPerfil = z.object({
  nome: z.string().min(2, "Nome deve ter pelo menos 2 caracteres"),
});

// Senha nova com minimo de 8 (mais forte que o cadastro, que ainda aceita 6 por
// compatibilidade com as contas ja criadas). A comparacao com a senha atual e a
// checagem de "tem que ser diferente" ficam no servico.
export const schemaTrocarSenha = z.object({
  senha_atual: z.string().min(1, "Informe a senha atual"),
  senha_nova: z.string().min(8, "A nova senha deve ter pelo menos 8 caracteres"),
});

export type DadosEditarPerfil = z.infer<typeof schemaEditarPerfil>;
export type DadosTrocarSenha = z.infer<typeof schemaTrocarSenha>;
