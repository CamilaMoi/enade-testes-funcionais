// Servico de materiais de estudo da turma (onda 2, feature 2).
// Regra de negocio pura (sem HTTP): autoridade de acesso (professor dono / aluno inscrito),
// validacao do PDF (content-type E magic bytes), limite de 20MB e storage local.
//
// Storage: camada abstrata (getStorage) sob a chave `materiais/<id>.pdf`. O arquivo NUNCA
// guarda o nome original (evita path traversal e colisao): a chave e o id do registro + ".pdf".
// O campo `arquivo_url` do banco guarda esse mesmo caminho relativo (materiais/<id>.pdf), que
// e exatamente a chave de storage. O driver (local ou R2) e transparente para este servico.
//
// tamanho_bytes NAO tem coluna no schema da onda 1: vem do storage (stat no local, HEAD no R2).
// Isso evita migrar o banco compartilhado so por causa de um metadado derivavel.
import { prisma } from "@/lib/prisma";
import { StatusInscricao } from "@prisma/client";
import { getStorage } from "@/server/storage";

export class ErroMaterial extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(mensagem: string, status: number, extra?: Record<string, unknown>) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

export const TAMANHO_MAXIMO_BYTES = 20 * 1024 * 1024; // 20MB
export const TIPO_PDF = "application/pdf";

// Chave de storage do arquivo de um material: id do registro + ".pdf" na pasta materiais.
function chaveMaterial(id: number): string {
  return `materiais/${id}.pdf`;
}

// Assinatura de PDF: os 5 primeiros bytes sao "%PDF-" (ISO 32000, header do arquivo).
// Checagem de bytes crus: o content-type do multipart e informado pelo client e mente.
export function ehPdfPorMagicBytes(bytes: Uint8Array): boolean {
  const ASSINATURA = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  if (bytes.length < ASSINATURA.length) return false;
  return ASSINATURA.every((b, i) => bytes[i] === b);
}

// Nome de arquivo seguro para o Content-Disposition (sem acento, sem separador de caminho).
export function sanitizarNomeArquivo(titulo: string): string {
  const semAcento = titulo.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const limpo = semAcento
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return limpo.length > 0 ? limpo : "material";
}

// ---------------------------------------------------------------------------
// DTOs do contrato (snake_case)
// ---------------------------------------------------------------------------
export type MaterialResumo = {
  id: number;
  titulo: string;
  assunto: string | null;
  enviado_em: string;
  tamanho_bytes: number;
};

type Usuario = { id: number; tipo: "aluno" | "professor" };

async function tamanhoNoStorage(id: number): Promise<number> {
  // arquivo sumiu do storage: registro continua listavel, tamanho desconhecido (0).
  return (await getStorage().tamanho(chaveMaterial(id))) ?? 0;
}

// ---------------------------------------------------------------------------
// Autoridade de acesso a turma: professor dono OU aluno com inscricao ativa.
// 404 quando a turma nao existe; 403 quando existe e o usuario nao tem acesso.
// ---------------------------------------------------------------------------
async function exigirAcessoTurma(usuario: Usuario, turmaId: number) {
  const turma = await prisma.turma.findUnique({
    where: { id: turmaId },
    include: { materia: true },
  });
  if (!turma) {
    throw new ErroMaterial("Turma nao encontrada", 404);
  }

  if (usuario.tipo === "professor") {
    if (turma.professor_id !== usuario.id) {
      throw new ErroMaterial("Acesso restrito ao professor dono da turma", 403);
    }
    return turma;
  }

  const inscricao = await prisma.inscricao.findUnique({
    where: { aluno_id_turma_id: { aluno_id: usuario.id, turma_id: turmaId } },
  });
  if (!inscricao || inscricao.status !== StatusInscricao.ativa) {
    throw new ErroMaterial("Voce nao esta inscrito nesta turma", 403);
  }
  return turma;
}

async function exigirProfessorDonoDaTurma(professorId: number, turmaId: number) {
  return exigirAcessoTurma({ id: professorId, tipo: "professor" }, turmaId);
}

// ---------------------------------------------------------------------------
// GET /api/turmas/:id/materiais (inscrito ou dono)
// ---------------------------------------------------------------------------
export async function listarMateriais(
  usuario: Usuario,
  turmaId: number,
): Promise<MaterialResumo[]> {
  await exigirAcessoTurma(usuario, turmaId);

  const materiais = await prisma.material.findMany({
    where: { turma_id: turmaId },
    include: { assunto: true },
    orderBy: { enviado_em: "desc" },
  });

  return Promise.all(
    materiais.map(async (m) => ({
      id: m.id,
      titulo: m.titulo,
      assunto: m.assunto ? m.assunto.nome : null,
      enviado_em: m.enviado_em.toISOString(),
      tamanho_bytes: await tamanhoNoStorage(m.id),
    })),
  );
}

// ---------------------------------------------------------------------------
// POST /api/turmas/:id/materiais (professor dono) · multipart
// Grava o registro primeiro (para ter o id), escreve o arquivo como <id>.pdf e
// so entao fixa arquivo_url. Se a escrita falhar, desfaz o registro.
// ---------------------------------------------------------------------------
export async function enviarMaterial(
  professorId: number,
  turmaId: number,
  dados: { titulo: string; assunto_id?: number },
  arquivo: { bytes: Uint8Array; tipo: string },
): Promise<MaterialResumo> {
  const turma = await exigirProfessorDonoDaTurma(professorId, turmaId);

  if (arquivo.bytes.byteLength === 0) {
    throw new ErroMaterial("Anexe um arquivo PDF", 422);
  }
  if (arquivo.bytes.byteLength > TAMANHO_MAXIMO_BYTES) {
    throw new ErroMaterial("Arquivo maior que o limite de 20MB", 413);
  }
  if (arquivo.tipo !== TIPO_PDF || !ehPdfPorMagicBytes(arquivo.bytes)) {
    throw new ErroMaterial("Envie um arquivo PDF valido", 422);
  }

  // assunto e opcional; quando vem, precisa ser do curso da materia da turma.
  if (dados.assunto_id !== undefined) {
    const assunto = await prisma.assunto.findUnique({ where: { id: dados.assunto_id } });
    if (!assunto || assunto.curso_id !== turma.materia.curso_id) {
      throw new ErroMaterial("Assunto nao pertence ao curso desta turma", 422);
    }
  }

  const material = await prisma.material.create({
    data: {
      turma_id: turmaId,
      assunto_id: dados.assunto_id ?? null,
      titulo: dados.titulo,
      arquivo_url: "",
    },
    include: { assunto: true },
  });

  try {
    await getStorage().salvar(chaveMaterial(material.id), arquivo.bytes, TIPO_PDF);
  } catch {
    await prisma.material.delete({ where: { id: material.id } });
    throw new ErroMaterial("Nao foi possivel salvar o arquivo", 500);
  }

  await prisma.material.update({
    where: { id: material.id },
    data: { arquivo_url: `materiais/${material.id}.pdf` },
  });

  return {
    id: material.id,
    titulo: material.titulo,
    assunto: material.assunto ? material.assunto.nome : null,
    enviado_em: material.enviado_em.toISOString(),
    tamanho_bytes: arquivo.bytes.byteLength,
  };
}

// ---------------------------------------------------------------------------
// GET /api/materiais/:id/arquivo (inscrito ou dono) · devolve os bytes + nome sanitizado
// ---------------------------------------------------------------------------
export async function lerArquivoMaterial(
  usuario: Usuario,
  materialId: number,
): Promise<{ bytes: Uint8Array; nome_arquivo: string }> {
  const material = await prisma.material.findUnique({ where: { id: materialId } });
  if (!material) {
    throw new ErroMaterial("Material nao encontrado", 404);
  }
  await exigirAcessoTurma(usuario, material.turma_id);

  const arquivo = await getStorage().ler(chaveMaterial(material.id));
  if (!arquivo) {
    throw new ErroMaterial("Arquivo do material nao encontrado", 404);
  }

  return {
    bytes: arquivo.bytes,
    nome_arquivo: `${sanitizarNomeArquivo(material.titulo)}.pdf`,
  };
}

// ---------------------------------------------------------------------------
// DELETE /api/materiais/:id (professor dono) · apaga registro E arquivo do disco
// ---------------------------------------------------------------------------
export async function excluirMaterial(professorId: number, materialId: number): Promise<void> {
  const material = await prisma.material.findUnique({ where: { id: materialId } });
  if (!material) {
    throw new ErroMaterial("Material nao encontrado", 404);
  }
  await exigirProfessorDonoDaTurma(professorId, material.turma_id);

  await prisma.material.delete({ where: { id: material.id } });
  // remover e idempotente no storage: arquivo ausente nao e erro.
  await getStorage().remover(chaveMaterial(material.id));
}
