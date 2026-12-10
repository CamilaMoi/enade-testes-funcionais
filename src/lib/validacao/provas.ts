// Schemas Zod do modulo Provas (contrato v1.1).
// Rotas/JSON em snake_case. Reutilizavel no client quando util.
// A regra "soma das quantidades = total_questoes" e validada no service (400),
// junto com a checagem de disponibilidade no banco: o schema so garante o formato.
import { z } from "zod";

// Um par assunto + quantidade dentro da nuvem de assuntos da prova.
const schemaAssuntoProva = z.object({
  assunto_id: z.coerce.number().int().positive("Assunto invalido"),
  quantidade: z.coerce.number().int().positive("Quantidade tem que ser maior que zero"),
});

// POST /api/provas (professor): monta a prova por nuvem de assuntos.
// prazo tem que ser datetime ISO no futuro (a checagem de futuro roda aqui e no service).
export const schemaCriarProva = z.object({
  turma_id: z.coerce.number().int().positive("Turma invalida"),
  titulo: z.string().trim().min(1, "Informe o titulo da prova"),
  prazo: z
    .string()
    .trim()
    .min(1, "Informe o prazo")
    .refine((v) => !Number.isNaN(Date.parse(v)), "Prazo em formato invalido")
    .refine((v) => new Date(v).getTime() > Date.now(), "O prazo tem que ser no futuro"),
  duracao_min: z.coerce.number().int().positive("Duracao tem que ser maior que zero"),
  total_questoes: z.coerce.number().int().positive("Total de questoes tem que ser maior que zero"),
  permitir_repetidas: z.coerce.boolean().default(false),
  // R6 · toggle "incluir discursivas" do modal (ligado por padrao). Desligado, o sorteio
  // considera so questoes de multipla escolha.
  incluir_discursivas: z.coerce.boolean().default(true),
  assuntos: z.array(schemaAssuntoProva).min(1, "Escolha ao menos um assunto"),
});

// Prazo ISO obrigatoriamente no futuro (reusado por PUT /api/provas/:id e PATCH .../prazo).
const prazoFuturo = z
  .string()
  .trim()
  .min(1, "Informe o prazo")
  .refine((v) => !Number.isNaN(Date.parse(v)), "Prazo em formato invalido")
  .refine((v) => new Date(v).getTime() > Date.now(), "O prazo tem que ser no futuro");

// PUT /api/provas/:id (professor dono, so rascunho) · R2 item 5.
// Edita SO os metadados: titulo, prazo e duracao. Nao re-sorteia questoes (mudar assuntos ou
// quantidades = descartar o rascunho e gerar de novo). Todos os campos sao opcionais, mas ao
// menos um tem que vir.
export const schemaEditarProva = z
  .object({
    titulo: z.string().trim().min(1, "Informe o titulo da prova").optional(),
    prazo: prazoFuturo.optional(),
    duracao_min: z.coerce.number().int().positive("Duracao tem que ser maior que zero").optional(),
  })
  .refine(
    (d) => d.titulo !== undefined || d.prazo !== undefined || d.duracao_min !== undefined,
    "Informe ao menos um campo para alterar",
  );

// PATCH /api/provas/:id/prazo (professor dono, prova publicada ou encerrada) · R2 item 6.
// Estende/reabre o prazo. O prazo novo tem que ser futuro (400 se ja passou).
export const schemaAlterarPrazo = z.object({
  prazo: prazoFuturo,
});

export type DadosCriarProva = z.infer<typeof schemaCriarProva>;
export type DadosAssuntoProva = z.infer<typeof schemaAssuntoProva>;
export type DadosEditarProva = z.infer<typeof schemaEditarProva>;
export type DadosAlterarPrazo = z.infer<typeof schemaAlterarPrazo>;
