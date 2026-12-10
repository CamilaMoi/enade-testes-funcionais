// Schemas Zod para validacao de entrada dos endpoints de auth (contrato v1).
import { z } from "zod";

// Aluno exige matricula + curso_oferta_id; professor exige codigo_professor.
// Regex do codigo de professor e validado no servico (mensagem dedicada), aqui
// so exigimos presenca do campo.
export const schemaCadastro = z.discriminatedUnion("tipo", [
  z.object({
    tipo: z.literal("aluno"),
    nome: z.string().min(2, "Nome deve ter pelo menos 2 caracteres"),
    email: z.string().email("Email invalido"),
    senha: z.string().min(6, "Senha deve ter pelo menos 6 caracteres"),
    matricula: z.string().min(1, "Matricula e obrigatoria para aluno"),
    // aceita number ou string numerica vinda do select do formulario
    curso_oferta_id: z.coerce.number().int().positive("Selecione um curso"),
    codigo_professor: z.string().optional(),
  }),
  z.object({
    tipo: z.literal("professor"),
    nome: z.string().min(2, "Nome deve ter pelo menos 2 caracteres"),
    email: z.string().email("Email invalido"),
    senha: z.string().min(6, "Senha deve ter pelo menos 6 caracteres"),
    codigo_professor: z.string().min(1, "Codigo de professor e obrigatorio"),
    matricula: z.string().optional(),
    curso_oferta_id: z.coerce.number().optional(),
  }),
]);

export const schemaLogin = z.object({
  identificador: z.string().min(1, "Informe matricula ou email"),
  senha: z.string().min(1, "Informe a senha"),
});

export type DadosCadastro = z.infer<typeof schemaCadastro>;
export type DadosLogin = z.infer<typeof schemaLogin>;
