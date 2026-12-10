// Servico de Provas (regra de negocio pura, testavel sem HTTP).
// Geracao de prova ponta a ponta: valida autoridade (professor dono da turma), soma das
// quantidades = total_questoes, sorteia questoes ALEATORIAS no servidor por assunto (com ou
// sem repeticao de questoes ja usadas na turma), cria prova rascunho + prova_assunto +
// prova_questao (ordem embaralhada), e devolve o preview com gabarito para o professor.
// Publicar, excluir e detalhar tambem vivem aqui. Autoridade e aleatoriedade sao do servidor.
import { prisma } from "@/lib/prisma";
import { StatusProva, StatusTentativa, TipoQuestao } from "@prisma/client";

// Erro tipado: carrega o status HTTP que o handler deve devolver e um corpo extra opcional
// (ex: 422 traz disponivel_por_assunto).
export class ErroProva extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(mensagem: string, status: number, extra?: Record<string, unknown>) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

// ---------------------------------------------------------------------------
// Tipos de saida (DTOs do contrato, snake_case)
// ---------------------------------------------------------------------------
export type AlternativaPreview = {
  id: number;
  ordem: number;
  texto: string;
  correta: boolean;
  justificativa: string;
};

export type QuestaoPreview = {
  id: number;
  ordem: number; // posicao na prova (1-based)
  enunciado: string;
  assunto: string;
  fonte: string | null;
  // R6 · discursiva vem sem alternativas e com a resposta_esperada (guia de correcao,
  // visivel SO no preview do professor).
  tipo: TipoQuestao;
  tem_imagem: boolean;
  resposta_esperada: string | null;
  alternativas: AlternativaPreview[];
};

export type ProvaResumo = {
  id: number;
  turma_id: number;
  titulo: string;
  prazo: string;
  duracao_min: number;
  total_questoes: number;
  permitir_repetidas: boolean;
  status: StatusProva;
};

// Saida de POST /api/provas e GET /api/provas/:id (professor): prova + preview com gabarito.
export type ProvaComPreview = ProvaResumo & { questoes: QuestaoPreview[] };

// Saida de GET /api/provas/:id (aluno inscrito): so metadados, sem questoes.
export type ProvaMetadados = {
  id: number;
  titulo: string;
  prazo: string;
  duracao_min: number;
  total_questoes: number;
  status: StatusProva;
};

type AssuntoPedido = { assunto_id: number; quantidade: number };

type DadosGerarProva = {
  turma_id: number;
  titulo: string;
  prazo: string; // ISO datetime (ja validado como futuro no schema/handler)
  duracao_min: number;
  total_questoes: number;
  permitir_repetidas: boolean;
  // R6 · quando false, o sorteio ignora as questoes discursivas (prova so de multipla
  // escolha). Nao vira coluna: e parametro do sorteio, nao estado da prova.
  incluir_discursivas?: boolean;
  assuntos: AssuntoPedido[];
};

// ---------------------------------------------------------------------------
// Embaralhamento (Fisher-Yates) · sorteio aleatorio no servidor.
// Retorna nova lista embaralhada sem mutar a original.
// ---------------------------------------------------------------------------
function embaralhar<T>(lista: T[]): T[] {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

// ---------------------------------------------------------------------------
// gerarProva(professorId, dados)
// - autoridade: a turma tem que existir e pertencer ao professor (403/404).
// - soma das quantidades tem que bater com total_questoes (400).
// - cada assunto tem que existir e pertencer ao curso da turma (422).
// - permitir_repetidas=false exclui questoes ja usadas em provas anteriores da MESMA turma.
// - se algum assunto nao tem questoes suficientes: 422 { erro, disponivel_por_assunto }.
// - cria prova (rascunho) + prova_assunto + prova_questao (ordem embaralhada) em transacao.
// - devolve o preview completo com gabarito (para o professor).
// ---------------------------------------------------------------------------
export async function gerarProva(
  professorId: number,
  dados: DadosGerarProva,
): Promise<ProvaComPreview> {
  // 1. autoridade sobre a turma
  const turma = await prisma.turma.findUnique({
    where: { id: dados.turma_id },
    include: { materia: true },
  });
  if (!turma) {
    throw new ErroProva("Turma nao encontrada", 404);
  }
  if (turma.professor_id !== professorId) {
    throw new ErroProva("Acesso restrito ao professor dono da turma", 403);
  }

  // 2. soma das quantidades = total_questoes
  const somaQuantidades = dados.assuntos.reduce((acc, a) => acc + a.quantidade, 0);
  if (somaQuantidades !== dados.total_questoes) {
    throw new ErroProva(
      `A soma das quantidades por assunto (${somaQuantidades}) tem que ser igual ao total de questoes (${dados.total_questoes})`,
      400,
    );
  }

  // 3. assuntos duplicados no pedido nao sao permitidos (a nuvem e de chips unicos)
  const idsUnicos = new Set(dados.assuntos.map((a) => a.assunto_id));
  if (idsUnicos.size !== dados.assuntos.length) {
    throw new ErroProva("Ha assuntos repetidos no pedido", 400);
  }

  // 4. carrega os assuntos pedidos e valida curso
  const assuntos = await prisma.assunto.findMany({
    where: { id: { in: dados.assuntos.map((a) => a.assunto_id) } },
  });
  const mapaAssunto = new Map(assuntos.map((a) => [a.id, a]));
  for (const pedido of dados.assuntos) {
    const assunto = mapaAssunto.get(pedido.assunto_id);
    if (!assunto) {
      throw new ErroProva(`Assunto ${pedido.assunto_id} nao encontrado`, 422);
    }
    if (assunto.curso_id !== turma.materia.curso_id) {
      throw new ErroProva(
        `O assunto "${assunto.nome}" nao pertence ao curso desta turma`,
        422,
      );
    }
  }

  // 5. questoes ja usadas na turma (para excluir quando permitir_repetidas=false)
  let usadasNaTurma = new Set<number>();
  if (!dados.permitir_repetidas) {
    const provasQuestoes = await prisma.provaQuestao.findMany({
      where: { prova: { turma_id: dados.turma_id } },
      select: { questao_id: true },
    });
    usadasNaTurma = new Set(provasQuestoes.map((pq) => pq.questao_id));
  }

  // 6. sorteia por assunto e verifica disponibilidade; monta disponivel_por_assunto se faltar.
  const disponivelPorAssunto: Record<number, number> = {};
  const questoesSorteadas: { questaoId: number }[] = [];
  let faltou = false;

  for (const pedido of dados.assuntos) {
    // pool de questoes do assunto, respeitando exclusao de repetidas e o toggle de discursivas
    const pool = await prisma.questao.findMany({
      where: {
        assunto_id: pedido.assunto_id,
        ...(dados.permitir_repetidas ? {} : { id: { notIn: Array.from(usadasNaTurma) } }),
        ...(dados.incluir_discursivas === false ? { tipo: TipoQuestao.multipla_escolha } : {}),
      },
      select: { id: true },
    });
    disponivelPorAssunto[pedido.assunto_id] = pool.length;

    if (pool.length < pedido.quantidade) {
      faltou = true;
      continue;
    }

    // sorteio aleatorio: embaralha o pool e pega os primeiros N
    const sorteadas = embaralhar(pool).slice(0, pedido.quantidade);
    for (const q of sorteadas) {
      questoesSorteadas.push({ questaoId: q.id });
      // dentro da mesma prova nunca repete questao, mesmo com permitir_repetidas=true
      usadasNaTurma.add(q.id);
    }
  }

  if (faltou) {
    throw new ErroProva(
      "Nao ha questoes suficientes no banco para algum assunto pedido",
      422,
      { disponivel_por_assunto: disponivelPorAssunto },
    );
  }

  // 7. ordem final da prova: embaralha o conjunto todo (questoes de assuntos diferentes
  //    intercaladas), ordem 1..N.
  const ordemFinal = embaralhar(questoesSorteadas);

  // 8. persiste tudo em transacao: prova + prova_assunto + prova_questao.
  const prova = await prisma.$transaction(async (tx) => {
    const criada = await tx.prova.create({
      data: {
        turma_id: dados.turma_id,
        titulo: dados.titulo,
        prazo: new Date(dados.prazo),
        duracao_min: dados.duracao_min,
        total_questoes: dados.total_questoes,
        permitir_repetidas: dados.permitir_repetidas,
        status: StatusProva.rascunho,
        prova_assuntos: {
          create: dados.assuntos.map((a) => ({
            assunto_id: a.assunto_id,
            quantidade: a.quantidade,
          })),
        },
        prova_questoes: {
          create: ordemFinal.map((q, idx) => ({
            questao_id: q.questaoId,
            ordem: idx + 1,
          })),
        },
      },
    });
    return criada;
  });

  // 9. monta o preview com gabarito (professor).
  const questoes = await montarPreview(prova.id);

  return {
    id: prova.id,
    turma_id: prova.turma_id,
    titulo: prova.titulo,
    prazo: prova.prazo.toISOString(),
    duracao_min: prova.duracao_min,
    total_questoes: prova.total_questoes,
    permitir_repetidas: prova.permitir_repetidas,
    status: prova.status,
    questoes,
  };
}

// ---------------------------------------------------------------------------
// montarPreview(provaId): questoes na ordem da prova, com alternativas + gabarito.
// Uso interno (gerar/detalhar para o professor).
// ---------------------------------------------------------------------------
async function montarPreview(provaId: number): Promise<QuestaoPreview[]> {
  const provaQuestoes = await prisma.provaQuestao.findMany({
    where: { prova_id: provaId },
    orderBy: { ordem: "asc" },
    include: {
      questao: {
        include: {
          assunto: true,
          alternativas: { orderBy: { ordem: "asc" } },
        },
      },
    },
  });

  return provaQuestoes.map((pq) => ({
    id: pq.questao.id,
    ordem: pq.ordem,
    enunciado: pq.questao.enunciado,
    assunto: pq.questao.assunto.nome,
    fonte: pq.questao.fonte,
    tipo: pq.questao.tipo,
    tem_imagem: pq.questao.imagem_url != null,
    resposta_esperada: pq.questao.resposta_esperada,
    alternativas: pq.questao.alternativas.map((alt) => ({
      id: alt.id,
      ordem: alt.ordem,
      texto: alt.texto,
      correta: alt.correta,
      justificativa: alt.justificativa,
    })),
  }));
}

// ---------------------------------------------------------------------------
// publicarProva(professorId, provaId): rascunho -> publicada.
// So o professor dono; 409 se a prova nao estiver em rascunho.
// ---------------------------------------------------------------------------
export async function publicarProva(professorId: number, provaId: number): Promise<ProvaResumo> {
  const prova = await carregarProvaDoProfessor(professorId, provaId);

  if (prova.status !== StatusProva.rascunho) {
    throw new ErroProva("So e possivel publicar uma prova em rascunho", 409);
  }

  const atualizada = await prisma.prova.update({
    where: { id: provaId },
    data: { status: StatusProva.publicada },
  });

  return paraResumo(atualizada);
}

// ---------------------------------------------------------------------------
// R2 item 5 · editarProvaRascunho(professorId, provaId, dados)
// So o professor dono e SO enquanto a prova esta em rascunho (409 em publicada/encerrada).
// Altera apenas metadados: titulo, prazo e duracao_min. NAO re-sorteia questoes: mudar
// assuntos/quantidades exige descartar o rascunho e gerar outro (a UI diz isso).
// prazo, quando vem, tem que ser futuro (400) · a checagem roda aqui tambem, nao so no zod.
// ---------------------------------------------------------------------------
export type DadosEditarProvaServico = {
  titulo?: string;
  prazo?: string;
  duracao_min?: number;
};

export async function editarProvaRascunho(
  professorId: number,
  provaId: number,
  dados: DadosEditarProvaServico,
): Promise<ProvaResumo> {
  const prova = await carregarProvaDoProfessor(professorId, provaId);

  if (prova.status !== StatusProva.rascunho) {
    throw new ErroProva(
      "So e possivel editar uma prova em rascunho. Depois de publicada, altere o prazo ou descarte e gere outra.",
      409,
    );
  }

  if (dados.titulo === undefined && dados.prazo === undefined && dados.duracao_min === undefined) {
    throw new ErroProva("Informe ao menos um campo para alterar", 400);
  }

  let prazo: Date | undefined;
  if (dados.prazo !== undefined) {
    const parseado = new Date(dados.prazo);
    if (Number.isNaN(parseado.getTime())) {
      throw new ErroProva("Prazo em formato invalido", 400);
    }
    if (parseado.getTime() <= Date.now()) {
      throw new ErroProva("O prazo tem que ser no futuro", 400);
    }
    prazo = parseado;
  }

  if (dados.duracao_min !== undefined && (!Number.isInteger(dados.duracao_min) || dados.duracao_min <= 0)) {
    throw new ErroProva("Duracao tem que ser maior que zero", 400);
  }

  const atualizada = await prisma.prova.update({
    where: { id: provaId },
    data: {
      ...(dados.titulo !== undefined ? { titulo: dados.titulo } : {}),
      ...(prazo !== undefined ? { prazo } : {}),
      ...(dados.duracao_min !== undefined ? { duracao_min: dados.duracao_min } : {}),
    },
  });

  return paraResumo(atualizada);
}

// ---------------------------------------------------------------------------
// R2 item 6 · alterarPrazoProva(professorId, provaId, prazoISO)
// Estende ou REABRE o prazo de uma prova ja publicada (ou encerrada). Autoridade no servidor:
// - so o professor dono; 409 se a prova ainda e rascunho (la o caminho e editar).
// - o prazo novo tem que ser FUTURO (400 se ja passou).
// - se a prova estava marcada encerrada, volta para publicada (reabre).
// Efeitos derivados (nao ha nada a fazer aqui, as checagens ja leem prova.prazo):
// - aluno SEM tentativa volta a poder iniciar (iniciarTentativa compara com prova.prazo);
// - tentativa ENTREGUE continua entregue e com a mesma nota (a entrega e definitiva);
// - resultado/correcao do aluno voltam a ficar bloqueados enquanto o prazo novo nao vence.
// ---------------------------------------------------------------------------
export async function alterarPrazoProva(
  professorId: number,
  provaId: number,
  prazoISO: string,
): Promise<ProvaResumo> {
  const prova = await carregarProvaDoProfessor(professorId, provaId);

  if (prova.status === StatusProva.rascunho) {
    throw new ErroProva(
      "A prova ainda esta em rascunho: edite o prazo pela edicao do rascunho",
      409,
    );
  }

  const prazo = new Date(prazoISO);
  if (Number.isNaN(prazo.getTime())) {
    throw new ErroProva("Prazo em formato invalido", 400);
  }
  if (prazo.getTime() <= Date.now()) {
    throw new ErroProva("O prazo novo tem que ser no futuro", 400);
  }

  const atualizada = await prisma.prova.update({
    where: { id: provaId },
    data: {
      prazo,
      // reabre: prova encerrada volta a valer enquanto o prazo novo nao vencer.
      ...(prova.status === StatusProva.encerrada ? { status: StatusProva.publicada } : {}),
    },
  });

  return paraResumo(atualizada);
}

// ---------------------------------------------------------------------------
// R2 item 10 · listarTentativasDaProva(professorId, provaId)
// Quem fez a prova, para o professor dono: nome, matricula, status da tentativa, nota e
// entregue_em. Entrada da tela "ver prova corrigida" de um aluno (a correcao em si vem de
// GET /api/tentativas/:id/correcao na visao professor).
// Nota so aparece quando a tentativa esta entregue (em andamento nao tem nota).
// ---------------------------------------------------------------------------
export type TentativaDaProva = {
  tentativa_id: number;
  aluno_id: number;
  aluno_nome: string;
  matricula: string;
  status: StatusTentativa;
  nota: number | null;
  entregue_em: string | null;
};

export async function listarTentativasDaProva(
  professorId: number,
  provaId: number,
): Promise<TentativaDaProva[]> {
  await carregarProvaDoProfessor(professorId, provaId);

  const tentativas = await prisma.tentativa.findMany({
    where: { prova_id: provaId },
    include: {
      aluno: {
        include: { usuario: { select: { nome: true } } },
      },
    },
  });

  return tentativas
    .map((t) => ({
      tentativa_id: t.id,
      aluno_id: t.aluno_id,
      aluno_nome: t.aluno.usuario.nome,
      matricula: t.aluno.matricula,
      status: t.status,
      nota: t.nota != null ? Number(t.nota) : null,
      entregue_em: t.entregue_em ? t.entregue_em.toISOString() : null,
    }))
    .sort((a, b) => a.aluno_nome.localeCompare(b.aluno_nome, "pt-BR"));
}

// ---------------------------------------------------------------------------
// excluirProva(professorId, provaId): professor dono.
// 409 se estiver publicada (ou encerrada) e ja tiver tentativas de alunos.
// Apaga prova_questao + prova_assunto + prova numa transacao (onda 1: sem cascade).
// ---------------------------------------------------------------------------
export async function excluirProva(professorId: number, provaId: number): Promise<void> {
  const prova = await carregarProvaDoProfessor(professorId, provaId);

  if (prova.status !== StatusProva.rascunho) {
    const temTentativa = await prisma.tentativa.findFirst({ where: { prova_id: provaId } });
    if (temTentativa) {
      throw new ErroProva(
        "Nao e possivel excluir: a prova ja tem tentativas de alunos",
        409,
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.provaQuestao.deleteMany({ where: { prova_id: provaId } });
    await tx.provaAssunto.deleteMany({ where: { prova_id: provaId } });
    await tx.prova.delete({ where: { id: provaId } });
  });
}

// ---------------------------------------------------------------------------
// detalharProva(usuario, provaId):
// - professor dono: prova + preview completo com gabarito.
// - aluno inscrito na turma da prova: so metadados (sem questoes), e so provas nao-rascunho.
// ---------------------------------------------------------------------------
export async function detalharProva(
  usuario: { id: number; tipo: "aluno" | "professor" },
  provaId: number,
): Promise<ProvaComPreview | ProvaMetadados> {
  const prova = await prisma.prova.findUnique({
    where: { id: provaId },
    include: { turma: true },
  });
  if (!prova) {
    throw new ErroProva("Prova nao encontrada", 404);
  }

  if (usuario.tipo === "professor") {
    if (prova.turma.professor_id !== usuario.id) {
      throw new ErroProva("Acesso restrito ao professor dono da prova", 403);
    }
    const questoes = await montarPreview(prova.id);
    return { ...paraResumo(prova), questoes };
  }

  // aluno: precisa ter inscricao ativa na turma; nao ve rascunho; recebe so metadados.
  const inscricao = await prisma.inscricao.findUnique({
    where: { aluno_id_turma_id: { aluno_id: usuario.id, turma_id: prova.turma_id } },
  });
  if (!inscricao || inscricao.status !== "ativa") {
    throw new ErroProva("Voce nao esta inscrito nesta turma", 403);
  }
  if (prova.status === StatusProva.rascunho) {
    throw new ErroProva("Prova nao encontrada", 404);
  }
  return {
    id: prova.id,
    titulo: prova.titulo,
    prazo: prova.prazo.toISOString(),
    duracao_min: prova.duracao_min,
    total_questoes: prova.total_questoes,
    status: prova.status,
  };
}

// ---------------------------------------------------------------------------
// Auxiliares internos
// ---------------------------------------------------------------------------
async function carregarProvaDoProfessor(professorId: number, provaId: number) {
  const prova = await prisma.prova.findUnique({
    where: { id: provaId },
    include: { turma: true },
  });
  if (!prova) {
    throw new ErroProva("Prova nao encontrada", 404);
  }
  if (prova.turma.professor_id !== professorId) {
    throw new ErroProva("Acesso restrito ao professor dono da prova", 403);
  }
  return prova;
}

function paraResumo(p: {
  id: number;
  turma_id: number;
  titulo: string;
  prazo: Date;
  duracao_min: number;
  total_questoes: number;
  permitir_repetidas: boolean;
  status: StatusProva;
}): ProvaResumo {
  return {
    id: p.id,
    turma_id: p.turma_id,
    titulo: p.titulo,
    prazo: p.prazo.toISOString(),
    duracao_min: p.duracao_min,
    total_questoes: p.total_questoes,
    permitir_repetidas: p.permitir_repetidas,
    status: p.status,
  };
}
