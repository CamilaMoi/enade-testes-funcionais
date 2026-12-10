// Servico de turmas (regra de negocio pura, testavel sem HTTP).
// Criar turma (professor), listar por perfil, detalhe, entrar por convite (aluno),
// cancelar inscricao, excluir turma (professor dono). Autoridade no servidor:
// geracao do codigo de convite e todas as checagens de dono/inscrito ficam aqui.
import { prisma } from "@/lib/prisma";
import { Prisma, StatusInscricao, StatusProva } from "@prisma/client";
import { contarCorrecoesPendentes } from "@/server/services/tentativas";

// Erro tipado: carrega o status HTTP que o handler deve devolver.
export class ErroTurma extends Error {
  status: number;
  // extra vira corpo adicional no JSON de erro (ex: 409 traz contexto)
  extra?: Record<string, unknown>;
  constructor(mensagem: string, status: number, extra?: Record<string, unknown>) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

// ---------------------------------------------------------------------------
// Codigo de convite: 6 chars, A-Z e 2-9, sem ambiguos (0/O, 1/I, etc.).
// Gerado e garantido unico no servidor. Alfabeto igual ao do prototipo (gerarCodigo).
// ---------------------------------------------------------------------------
const ALFABETO_CONVITE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function sortearCodigo(tamanho = 6): string {
  let c = "";
  for (let i = 0; i < tamanho; i++) {
    c += ALFABETO_CONVITE[Math.floor(Math.random() * ALFABETO_CONVITE.length)];
  }
  return c;
}

async function gerarCodigoUnico(): Promise<string> {
  // tenta ate achar um codigo livre; colisao e improvavel (~1e9 combinacoes)
  for (let tentativa = 0; tentativa < 10; tentativa++) {
    const codigo = sortearCodigo();
    const existe = await prisma.turma.findUnique({ where: { codigo_convite: codigo } });
    if (!existe) return codigo;
  }
  throw new ErroTurma("Nao foi possivel gerar um codigo de convite", 500);
}

// ---------------------------------------------------------------------------
// Tipos de saida (DTOs do contrato, snake_case)
// ---------------------------------------------------------------------------
export type TurmaResumo = {
  id: number;
  materia: { nome: string; codigo: string };
  periodo: string;
  codigo_convite?: string; // so exposto ao professor dono
  qtd_provas: number;
};

export type ProvaVisivel = {
  id: number;
  titulo: string;
  prazo: string;
  duracao_min: number;
  total_questoes: number;
  status: StatusProva;
  // estado da tentativa do aluno nesta prova (so preenchido no detalhe visto pelo aluno):
  // "nenhuma" (pode iniciar), "em_andamento" (pode continuar) ou "entregue" (ja fez).
  // Para o professor fica undefined.
  minha_tentativa?: "nenhuma" | "em_andamento" | "entregue";
  // id da tentativa em andamento/entregue, para a UI navegar direto (so aluno).
  tentativa_id?: number;
  // R6 · correcoes de discursiva pendentes nesta prova (badge do card, so professor).
  correcoes_pendentes?: number;
};

export type TurmaDetalhe = {
  id: number;
  materia: { nome: string; codigo: string };
  // curso da materia · usado pela aba "Adicionar questoes" para carregar os assuntos do curso.
  curso_id: number;
  periodo: string;
  codigo_convite?: string;
  provas: ProvaVisivel[];
};

export type MateriaResumo = { id: number; nome: string; codigo: string };

function paraProvaVisivel(p: {
  id: number;
  titulo: string;
  prazo: Date;
  duracao_min: number;
  total_questoes: number;
  status: StatusProva;
}): ProvaVisivel {
  return {
    id: p.id,
    titulo: p.titulo,
    prazo: p.prazo.toISOString(),
    duracao_min: p.duracao_min,
    total_questoes: p.total_questoes,
    status: p.status,
  };
}

// ---------------------------------------------------------------------------
// Criar turma (professor)
// ---------------------------------------------------------------------------
export async function criarTurma(
  professorId: number,
  dados: { materia_id: number; periodo: string },
): Promise<TurmaResumo> {
  const materia = await prisma.materia.findUnique({ where: { id: dados.materia_id } });
  if (!materia) {
    throw new ErroTurma("Materia selecionada nao existe", 422);
  }

  const codigo = await gerarCodigoUnico();

  const turma = await prisma.turma.create({
    data: {
      materia_id: dados.materia_id,
      professor_id: professorId,
      codigo_convite: codigo,
      periodo: dados.periodo,
    },
    include: { materia: true },
  });

  return {
    id: turma.id,
    materia: { nome: turma.materia.nome, codigo: turma.materia.codigo },
    periodo: turma.periodo,
    codigo_convite: turma.codigo_convite,
    qtd_provas: 0,
  };
}

// ---------------------------------------------------------------------------
// Listar turmas por perfil
// aluno: turmas com inscricao ativa (sem codigo_convite)
// professor: turmas que administra (com codigo_convite)
// ---------------------------------------------------------------------------
export async function listarTurmas(
  usuario: { id: number; tipo: "aluno" | "professor" },
): Promise<TurmaResumo[]> {
  if (usuario.tipo === "professor") {
    const turmas = await prisma.turma.findMany({
      where: { professor_id: usuario.id },
      include: {
        materia: true,
        _count: { select: { provas: true } },
      },
      orderBy: { criada_em: "desc" },
    });
    return turmas.map((t) => ({
      id: t.id,
      materia: { nome: t.materia.nome, codigo: t.materia.codigo },
      periodo: t.periodo,
      codigo_convite: t.codigo_convite,
      qtd_provas: t._count.provas,
    }));
  }

  // aluno: so turmas onde tem inscricao ativa
  const turmas = await prisma.turma.findMany({
    where: {
      inscricoes: { some: { aluno_id: usuario.id, status: StatusInscricao.ativa } },
    },
    include: {
      materia: true,
      // aluno so ve provas publicadas/encerradas na contagem
      _count: { select: { provas: { where: { status: { not: StatusProva.rascunho } } } } },
    },
    orderBy: { criada_em: "desc" },
  });
  return turmas.map((t) => ({
    id: t.id,
    materia: { nome: t.materia.nome, codigo: t.materia.codigo },
    periodo: t.periodo,
    qtd_provas: t._count.provas,
  }));
}

// ---------------------------------------------------------------------------
// Detalhe da turma (aluno inscrito ou professor dono)
// provas visiveis conforme perfil: aluno nao ve rascunhos
// ---------------------------------------------------------------------------
export async function detalheTurma(
  usuario: { id: number; tipo: "aluno" | "professor" },
  turmaId: number,
): Promise<TurmaDetalhe> {
  const turma = await prisma.turma.findUnique({
    where: { id: turmaId },
    include: { materia: true },
  });
  if (!turma) {
    throw new ErroTurma("Turma nao encontrada", 404);
  }

  if (usuario.tipo === "professor") {
    if (turma.professor_id !== usuario.id) {
      throw new ErroTurma("Acesso restrito ao professor dono da turma", 403);
    }
    const provas = await prisma.prova.findMany({
      where: { turma_id: turmaId },
      orderBy: { criada_em: "desc" },
    });
    // R6 · badge de correcoes pendentes por prova (discursivas entregues sem nota do professor).
    const pendentes = await contarCorrecoesPendentes(provas.map((p) => p.id));
    return {
      id: turma.id,
      materia: { nome: turma.materia.nome, codigo: turma.materia.codigo },
      curso_id: turma.materia.curso_id,
      periodo: turma.periodo,
      codigo_convite: turma.codigo_convite,
      provas: provas.map((p) => ({
        ...paraProvaVisivel(p),
        correcoes_pendentes: pendentes.get(p.id) ?? 0,
      })),
    };
  }

  // aluno: precisa ter inscricao ativa
  const inscricao = await prisma.inscricao.findUnique({
    where: { aluno_id_turma_id: { aluno_id: usuario.id, turma_id: turmaId } },
  });
  if (!inscricao || inscricao.status !== StatusInscricao.ativa) {
    throw new ErroTurma("Voce nao esta inscrito nesta turma", 403);
  }
  const provas = await prisma.prova.findMany({
    where: { turma_id: turmaId, status: { not: StatusProva.rascunho } },
    orderBy: { criada_em: "desc" },
  });

  // estado da tentativa do aluno em cada prova (para a UI decidir Iniciar/Continuar/Entregue).
  const tentativas = await prisma.tentativa.findMany({
    where: { aluno_id: usuario.id, prova_id: { in: provas.map((p) => p.id) } },
    select: { id: true, prova_id: true, status: true },
  });
  const porProva = new Map(tentativas.map((t) => [t.prova_id, t]));

  return {
    id: turma.id,
    materia: { nome: turma.materia.nome, codigo: turma.materia.codigo },
    curso_id: turma.materia.curso_id,
    periodo: turma.periodo,
    provas: provas.map((p) => {
      const base = paraProvaVisivel(p);
      const t = porProva.get(p.id);
      return {
        ...base,
        minha_tentativa: t ? t.status : "nenhuma",
        tentativa_id: t ? t.id : undefined,
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Gestao de turma (professor dono) · R1 dos gaps mapeados
// ---------------------------------------------------------------------------

// Garante que a turma existe e que quem pede e o professor dono. Reusado pelas
// operacoes de gestao (lista de alunos, remocao, edicao).
async function exigirTurmaDoProfessor(professorId: number, turmaId: number) {
  const turma = await prisma.turma.findUnique({
    where: { id: turmaId },
    include: { materia: true },
  });
  if (!turma) {
    throw new ErroTurma("Turma nao encontrada", 404);
  }
  if (turma.professor_id !== professorId) {
    throw new ErroTurma("Acesso restrito ao professor dono da turma", 403);
  }
  return turma;
}

export type AlunoDaTurma = {
  usuario_id: number;
  nome: string;
  matricula: string;
  curso_oferta_codigo: string;
  inscrito_em: string;
  status: StatusInscricao;
};

// R3 · a lista de alunos passou a ser PAGINADA e a busca foi para o SERVIDOR.
// Motivo (item 17 dos gaps): com 45 inscritos a lista inteira ia por completo em cada
// carregamento e o filtro rodava no client. O envelope segue o mesmo padrao ja usado em
// GET /api/questoes (contrato v1.5): { alunos, total, ativos, pagina, paginas, por_pagina }.
export const ALUNOS_POR_PAGINA = 20;

export type ListaAlunosDaTurma = {
  alunos: AlunoDaTurma[];
  total: number; // inscricoes que casam com a busca (ativas + canceladas)
  ativos: number; // inscricoes ATIVAS na turma, ignorando a busca (contador do cabecalho)
  pagina: number;
  paginas: number;
  por_pagina: number;
};

// Lista os alunos inscritos na turma (professor dono). Inclui inscricoes canceladas
// para o professor ver quem saiu, com as ativas primeiro e ordem alfabetica dentro
// de cada grupo. Busca por nome OU matricula, sem diferenciar maiuscula/minuscula.
export async function listarAlunosDaTurma(
  professorId: number,
  turmaId: number,
  filtros: { busca?: string; pagina?: number } = {},
): Promise<ListaAlunosDaTurma> {
  await exigirTurmaDoProfessor(professorId, turmaId);

  const termo = (filtros.busca ?? "").trim();
  const paginaPedida = Math.max(1, filtros.pagina ?? 1);

  const where: Prisma.InscricaoWhereInput = {
    turma_id: turmaId,
    ...(termo.length > 0
      ? {
          aluno: {
            OR: [
              { usuario: { nome: { contains: termo, mode: "insensitive" as const } } },
              { matricula: { contains: termo, mode: "insensitive" as const } },
            ],
          },
        }
      : {}),
  };

  const [total, ativos] = await Promise.all([
    prisma.inscricao.count({ where }),
    prisma.inscricao.count({ where: { turma_id: turmaId, status: StatusInscricao.ativa } }),
  ]);

  const paginas = Math.max(1, Math.ceil(total / ALUNOS_POR_PAGINA));
  const pagina = Math.min(paginaPedida, paginas);

  // ativas primeiro, depois nome (pt-BR) · a ordenacao vai para o banco junto com o LIMIT,
  // senao paginar em memoria continuaria carregando a turma inteira.
  const inscricoes = await prisma.inscricao.findMany({
    where,
    include: { aluno: { include: { usuario: true, curso_oferta: true } } },
    orderBy: [{ status: "asc" }, { aluno: { usuario: { nome: "asc" } } }],
    skip: (pagina - 1) * ALUNOS_POR_PAGINA,
    take: ALUNOS_POR_PAGINA,
  });

  return {
    alunos: inscricoes.map((i) => ({
      usuario_id: i.aluno_id,
      nome: i.aluno.usuario.nome,
      matricula: i.aluno.matricula,
      curso_oferta_codigo: i.aluno.curso_oferta.codigo,
      inscrito_em: i.inscrito_em.toISOString(),
      status: i.status,
    })),
    total,
    ativos,
    pagina,
    paginas,
    por_pagina: ALUNOS_POR_PAGINA,
  };
}

// Remove o aluno da turma (professor dono): cancela a inscricao, exatamente como o
// aluno faria por conta propria. Nao apaga tentativas nem historico.
export async function removerAlunoDaTurma(
  professorId: number,
  turmaId: number,
  alunoId: number,
): Promise<void> {
  await exigirTurmaDoProfessor(professorId, turmaId);

  const inscricao = await prisma.inscricao.findUnique({
    where: { aluno_id_turma_id: { aluno_id: alunoId, turma_id: turmaId } },
  });
  if (!inscricao || inscricao.status !== StatusInscricao.ativa) {
    throw new ErroTurma("Aluno nao esta inscrito nesta turma", 404);
  }

  await prisma.inscricao.update({
    where: { id: inscricao.id },
    data: { status: StatusInscricao.cancelada },
  });
}

// Edita a turma (professor dono). Onda 1: so o periodo. A materia nao muda: provas,
// questoes e inscricoes ja estao amarradas a ela; para outra materia, cria outra turma.
export async function editarTurma(
  professorId: number,
  turmaId: number,
  dados: { periodo: string },
): Promise<TurmaResumo> {
  await exigirTurmaDoProfessor(professorId, turmaId);

  const turma = await prisma.turma.update({
    where: { id: turmaId },
    data: { periodo: dados.periodo },
    include: {
      materia: true,
      _count: { select: { provas: true } },
    },
  });

  return {
    id: turma.id,
    materia: { nome: turma.materia.nome, codigo: turma.materia.codigo },
    periodo: turma.periodo,
    codigo_convite: turma.codigo_convite,
    qtd_provas: turma._count.provas,
  };
}

// ---------------------------------------------------------------------------
// Entrar por convite (aluno): cria inscricao ativa.
// Se ja houver inscricao cancelada, reativa. Se ja estiver ativa, e no-op idempotente.
// ---------------------------------------------------------------------------
export async function entrarPorConvite(alunoId: number, codigoConvite: string): Promise<TurmaResumo> {
  const turma = await prisma.turma.findUnique({
    where: { codigo_convite: codigoConvite },
    include: { materia: true },
  });
  if (!turma) {
    throw new ErroTurma("Codigo de convite invalido", 404);
  }

  const existente = await prisma.inscricao.findUnique({
    where: { aluno_id_turma_id: { aluno_id: alunoId, turma_id: turma.id } },
  });

  if (existente) {
    if (existente.status === StatusInscricao.cancelada) {
      await prisma.inscricao.update({
        where: { id: existente.id },
        data: { status: StatusInscricao.ativa, inscrito_em: new Date() },
      });
    }
    // se ja ativa: idempotente, nada a fazer
  } else {
    await prisma.inscricao.create({
      data: { aluno_id: alunoId, turma_id: turma.id, status: StatusInscricao.ativa },
    });
  }

  const qtdProvas = await prisma.prova.count({
    where: { turma_id: turma.id, status: { not: StatusProva.rascunho } },
  });

  return {
    id: turma.id,
    materia: { nome: turma.materia.nome, codigo: turma.materia.codigo },
    periodo: turma.periodo,
    qtd_provas: qtdProvas,
  };
}

// ---------------------------------------------------------------------------
// Cancelar inscricao (aluno)
// ---------------------------------------------------------------------------
export async function cancelarInscricao(alunoId: number, turmaId: number): Promise<void> {
  const inscricao = await prisma.inscricao.findUnique({
    where: { aluno_id_turma_id: { aluno_id: alunoId, turma_id: turmaId } },
  });
  if (!inscricao || inscricao.status !== StatusInscricao.ativa) {
    throw new ErroTurma("Voce nao esta inscrito nesta turma", 404);
  }
  await prisma.inscricao.update({
    where: { id: inscricao.id },
    data: { status: StatusInscricao.cancelada },
  });
}

// ---------------------------------------------------------------------------
// Excluir turma (professor dono).
// Bloqueia (409) se houver prova publicada com tentativas: dados de aluno em jogo.
// ---------------------------------------------------------------------------
export async function excluirTurma(professorId: number, turmaId: number): Promise<void> {
  const turma = await prisma.turma.findUnique({ where: { id: turmaId } });
  if (!turma) {
    throw new ErroTurma("Turma nao encontrada", 404);
  }
  if (turma.professor_id !== professorId) {
    throw new ErroTurma("Acesso restrito ao professor dono da turma", 403);
  }

  // prova publicada (ou encerrada) que ja tem tentativa: nao deletar
  const provaComTentativa = await prisma.prova.findFirst({
    where: {
      turma_id: turmaId,
      status: { in: [StatusProva.publicada, StatusProva.encerrada] },
      tentativas: { some: {} },
    },
  });
  if (provaComTentativa) {
    throw new ErroTurma(
      "Nao e possivel excluir: ha prova publicada com tentativas de alunos",
      409,
    );
  }

  // apaga em ordem de dependencia dentro de uma transacao (onda 1: sem cascade no schema)
  await prisma.$transaction(async (tx) => {
    const provas = await tx.prova.findMany({ where: { turma_id: turmaId }, select: { id: true } });
    const provaIds = provas.map((p) => p.id);

    if (provaIds.length > 0) {
      const tentativas = await tx.tentativa.findMany({
        where: { prova_id: { in: provaIds } },
        select: { id: true },
      });
      const tentativaIds = tentativas.map((t) => t.id);
      if (tentativaIds.length > 0) {
        await tx.resposta.deleteMany({ where: { tentativa_id: { in: tentativaIds } } });
        await tx.tentativa.deleteMany({ where: { id: { in: tentativaIds } } });
      }
      await tx.provaQuestao.deleteMany({ where: { prova_id: { in: provaIds } } });
      await tx.provaAssunto.deleteMany({ where: { prova_id: { in: provaIds } } });
      await tx.prova.deleteMany({ where: { id: { in: provaIds } } });
    }

    await tx.material.deleteMany({ where: { turma_id: turmaId } });
    await tx.inscricao.deleteMany({ where: { turma_id: turmaId } });
    await tx.turma.delete({ where: { id: turmaId } });
  });
}

// ---------------------------------------------------------------------------
// Listar materias (catalogo para o professor criar turma)
// ---------------------------------------------------------------------------
export async function listarMaterias(): Promise<MateriaResumo[]> {
  const materias = await prisma.materia.findMany({ orderBy: { nome: "asc" } });
  return materias.map((m) => ({ id: m.id, nome: m.nome, codigo: m.codigo }));
}

// Guard extra usado por handlers: garante que Prisma nao vaza erro cru.
export function ehErroConhecidoPrisma(e: unknown): e is Prisma.PrismaClientKnownRequestError {
  return e instanceof Prisma.PrismaClientKnownRequestError;
}
