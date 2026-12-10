// Servico de perfil da conta (R4 · contrato v1.10). Regra de negocio pura, testavel sem HTTP.
// Cobre: ler o proprio perfil, editar o nome, anexar/remover a foto e trocar a senha logada.
// AUTORIDADE: todo endpoint opera SEMPRE sobre o usuario da sessao (o id nunca vem do corpo);
// a unica rota que aceita id de terceiro e a leitura da foto, liberada a qualquer autenticado
// (avatar de professor/aluno aparece nas telas de quem convive na turma).
// A foto usa o mesmo esquema de storage da imagem de questao: bytes na camada de storage
// (getStorage) sob a chave `perfis/<id>.<ext>` e SO o caminho relativo no banco
// (usuario.foto_url), que e exatamente a chave. O driver (local ou R2) e transparente aqui.
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import type { TipoUsuario } from "@prisma/client";
import { usuarioAtual } from "@/server/auth/helpers";
import { getStorage } from "@/server/storage";
// Deteccao por magic bytes e limite de 2MB reusados do banco de questoes (R6): a regra de
// "o que e uma imagem valida" e uma so no app, entao nao ha copia da logica aqui.
import { detectarFormatoImagem, IMAGEM_TAMANHO_MAXIMO_BYTES } from "@/server/services/questoes";

export class ErroPerfil extends Error {
  status: number;
  constructor(mensagem: string, status: number) {
    super(mensagem);
    this.status = status;
  }
}

// DTO do contrato (snake_case). `tem_foto` em vez do caminho no disco, mesmo padrao do
// `tem_imagem` da questao: a UI monta a URL `/api/perfil/foto/<id>` e nunca ve o storage.
export type PerfilDTO = {
  id: number;
  nome: string;
  email: string;
  tipo: "aluno" | "professor";
  matricula: string | null;
  tem_foto: boolean;
};

export const FOTO_TAMANHO_MAXIMO_BYTES = IMAGEM_TAMANHO_MAXIMO_BYTES;

async function apagarArquivoFoto(url: string | null): Promise<void> {
  if (!url) return;
  // remover e idempotente no storage (arquivo ausente nao e erro).
  await getStorage().remover(url);
}

function paraDTO(u: {
  id: number;
  nome: string;
  email: string;
  tipo: TipoUsuario;
  foto_url: string | null;
  aluno: { matricula: string } | null;
}): PerfilDTO {
  return {
    id: u.id,
    nome: u.nome,
    email: u.email,
    tipo: u.tipo,
    matricula: u.aluno?.matricula ?? null,
    tem_foto: u.foto_url !== null,
  };
}

async function carregarUsuario(usuarioId: number) {
  const usuario = await prisma.usuario.findUnique({
    where: { id: usuarioId },
    include: { aluno: { select: { matricula: true } } },
  });
  if (!usuario) {
    throw new ErroPerfil("Usuário não encontrado", 404);
  }
  return usuario;
}

// GET /api/perfil
export async function obterPerfil(usuarioId: number): Promise<PerfilDTO> {
  return paraDTO(await carregarUsuario(usuarioId));
}

// Atalho para SERVER COMPONENTS (app shell e telas dentro da turma): resolve a sessao e
// devolve o perfil ja pronto, ou null se nao ha sessao. Evita repetir esse par em cada pagina.
export async function perfilDaSessao(): Promise<PerfilDTO | null> {
  const sessao = await usuarioAtual();
  if (!sessao) return null;
  try {
    return await obterPerfil(Number(sessao.sub));
  } catch {
    return null;
  }
}

// PUT /api/perfil · so o nome e editavel na onda 1 (email e matricula sao identidade
// institucional; trocar email exigiria reverificacao, que e onda 2).
export async function atualizarPerfil(
  usuarioId: number,
  dados: { nome: string },
): Promise<PerfilDTO> {
  await carregarUsuario(usuarioId);
  const nome = dados.nome.trim();
  if (nome.length < 2) {
    throw new ErroPerfil("Nome deve ter pelo menos 2 caracteres", 422);
  }
  await prisma.usuario.update({ where: { id: usuarioId }, data: { nome } });
  return paraDTO(await carregarUsuario(usuarioId));
}

// POST /api/perfil/foto · substitui a foto atual (JPG/PNG/WebP ate 2MB, validado por
// magic bytes porque o content-type do multipart e informado pelo client e mente).
export async function salvarFotoPerfil(
  usuarioId: number,
  arquivo: { bytes: Uint8Array },
): Promise<PerfilDTO> {
  const usuario = await carregarUsuario(usuarioId);

  if (arquivo.bytes.byteLength === 0) {
    throw new ErroPerfil("Anexe uma imagem", 422);
  }
  if (arquivo.bytes.byteLength > FOTO_TAMANHO_MAXIMO_BYTES) {
    throw new ErroPerfil("Imagem maior que o limite de 2MB", 413);
  }
  const formato = detectarFormatoImagem(arquivo.bytes);
  if (!formato) {
    throw new ErroPerfil("Envie uma imagem JPG, PNG ou WebP", 422);
  }

  const anterior = usuario.foto_url;
  const url = `perfis/${usuario.id}.${formato.ext}`;

  try {
    await getStorage().salvar(url, arquivo.bytes, formato.mime);
  } catch {
    throw new ErroPerfil("Não foi possível salvar a foto", 500);
  }

  await prisma.usuario.update({ where: { id: usuario.id }, data: { foto_url: url } });
  // troca de formato deixa o arquivo antigo (outra extensao) para tras: apaga.
  if (anterior && anterior !== url) await apagarArquivoFoto(anterior);

  return paraDTO(await carregarUsuario(usuarioId));
}

// DELETE /api/perfil/foto
export async function removerFotoPerfil(usuarioId: number): Promise<PerfilDTO> {
  const usuario = await carregarUsuario(usuarioId);
  if (usuario.foto_url) {
    await prisma.usuario.update({ where: { id: usuario.id }, data: { foto_url: null } });
    await apagarArquivoFoto(usuario.foto_url);
  }
  return paraDTO(await carregarUsuario(usuarioId));
}

// GET /api/perfil/foto/:usuarioId · serve o arquivo. Qualquer usuario AUTENTICADO le a foto
// de qualquer outro (o avatar circula nas telas compartilhadas); anonimo nao passa do guard
// da rota. Sem foto = 404 para o <img> cair no fallback da inicial.
export async function lerFotoPerfil(
  alvoId: number,
): Promise<{ bytes: Uint8Array; mime: string }> {
  const usuario = await prisma.usuario.findUnique({
    where: { id: alvoId },
    select: { foto_url: true },
  });
  if (!usuario) {
    throw new ErroPerfil("Usuário não encontrado", 404);
  }
  if (!usuario.foto_url) {
    throw new ErroPerfil("Este usuário não tem foto", 404);
  }

  const arquivo = await getStorage().ler(usuario.foto_url);
  if (!arquivo) {
    throw new ErroPerfil("Arquivo da foto não encontrado", 404);
  }
  return { bytes: arquivo.bytes, mime: arquivo.contentType };
}

// PUT /api/perfil/senha · troca a senha do usuario logado.
// 401 quando a senha atual nao confere (mesmo status do login com credencial errada).
export async function trocarSenha(
  usuarioId: number,
  dados: { senha_atual: string; senha_nova: string },
): Promise<void> {
  const usuario = await carregarUsuario(usuarioId);

  const confere = await bcrypt.compare(dados.senha_atual, usuario.senha_hash);
  if (!confere) {
    throw new ErroPerfil("Senha atual incorreta", 401);
  }
  if (dados.senha_nova.length < 8) {
    throw new ErroPerfil("A nova senha deve ter pelo menos 8 caracteres", 422);
  }
  if (dados.senha_nova === dados.senha_atual) {
    throw new ErroPerfil("A nova senha precisa ser diferente da atual", 422);
  }

  const hash = await bcrypt.hash(dados.senha_nova, 10);
  await prisma.usuario.update({ where: { id: usuario.id }, data: { senha_hash: hash } });
}
