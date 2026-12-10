// Servico de auth (regra de negocio pura, testavel sem HTTP).
// Cadastro (aluno/professor), login por matricula OU email, montagem do payload de sessao.
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { TipoUsuario } from "@prisma/client";
import type { DadosCadastro, DadosLogin } from "@/lib/validacao/auth";
import type { PayloadSessao } from "@/server/auth/sessao";

// Erro tipado: carrega o status HTTP que o handler deve devolver.
export class ErroAuth extends Error {
  status: number;
  constructor(mensagem: string, status: number) {
    super(mensagem);
    this.status = status;
  }
}

// Regex do codigo de professor institucional. Valor de dev aceito: PROF-UEA001.
// SUPOSICAO: formato definido por nos ate a UEA confirmar o codigo real (ver core, secao 7).
const REGEX_CODIGO_PROFESSOR = /^PROF-[A-Z0-9]{6}$/;

export type UsuarioPublico = {
  id: number;
  nome: string;
  email: string;
  tipo: "aluno" | "professor";
};

function paraPublico(u: { id: number; nome: string; email: string; tipo: TipoUsuario }): UsuarioPublico {
  return { id: u.id, nome: u.nome, email: u.email, tipo: u.tipo };
}

export function paraPayload(u: UsuarioPublico): PayloadSessao {
  return { sub: String(u.id), nome: u.nome, email: u.email, tipo: u.tipo };
}

export async function cadastrar(dados: DadosCadastro): Promise<UsuarioPublico> {
  // email unico
  const jaExiste = await prisma.usuario.findUnique({ where: { email: dados.email } });
  if (jaExiste) {
    throw new ErroAuth("Ja existe uma conta com este email", 409);
  }

  const senhaHash = await bcrypt.hash(dados.senha, 10);

  if (dados.tipo === "professor") {
    if (!REGEX_CODIGO_PROFESSOR.test(dados.codigo_professor ?? "")) {
      throw new ErroAuth("Codigo de professor invalido", 422);
    }
    const usuario = await prisma.usuario.create({
      data: {
        nome: dados.nome,
        email: dados.email,
        senha_hash: senhaHash,
        tipo: TipoUsuario.professor,
        professor: { create: {} },
      },
    });
    return paraPublico(usuario);
  }

  // aluno: matricula unica + oferta valida
  const matriculaEmUso = await prisma.aluno.findUnique({ where: { matricula: dados.matricula } });
  if (matriculaEmUso) {
    throw new ErroAuth("Ja existe uma conta com esta matricula", 409);
  }
  const oferta = await prisma.cursoOferta.findUnique({ where: { id: dados.curso_oferta_id } });
  if (!oferta) {
    throw new ErroAuth("Curso selecionado nao existe", 422);
  }

  const usuario = await prisma.usuario.create({
    data: {
      nome: dados.nome,
      email: dados.email,
      senha_hash: senhaHash,
      tipo: TipoUsuario.aluno,
      aluno: {
        create: {
          matricula: dados.matricula,
          curso_oferta_id: dados.curso_oferta_id,
        },
      },
    },
  });
  return paraPublico(usuario);
}

export async function login(dados: DadosLogin): Promise<UsuarioPublico> {
  // identificador pode ser email OU matricula
  const ehEmail = dados.identificador.includes("@");

  const usuario = ehEmail
    ? await prisma.usuario.findUnique({ where: { email: dados.identificador } })
    : await prisma.usuario
        .findFirst({ where: { aluno: { matricula: dados.identificador } } });

  if (!usuario) {
    throw new ErroAuth("Credenciais invalidas", 401);
  }

  const ok = await bcrypt.compare(dados.senha, usuario.senha_hash);
  if (!ok) {
    throw new ErroAuth("Credenciais invalidas", 401);
  }

  return paraPublico(usuario);
}
