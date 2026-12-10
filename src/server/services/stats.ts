// Servico de Estatisticas (regra de negocio pura, testavel sem HTTP). Etapa 8.
// Painel do professor com drill-down: turmas do professor > provas da turma > dashboard da prova.
// AUTORIDADE E ESCOPO DO SERVIDOR:
// - o professor so ve estatistica das turmas que ELE administra (turma.professor_id == usuario).
// - toda agregacao considera SO tentativas ENTREGUES (status entregue). Tentativa em andamento
//   nao entra em media nem em erro/acerto.
// - "media" de uma prova = media das notas das tentativas entregues de provas com PRAZO VENCIDO.
//   Antes do prazo a nota nao esta liberada (regra transversal: nada de nota/resultado antes do
//   prazo), entao media = null pra prova ainda no prazo; o dashboard por questao/assunto/aluno
//   pode mostrar dados das entregues mesmo antes do prazo (agregado da turma, nao nota individual
//   liberada ao aluno), conforme o contrato v1.2.
// "certa" = ha resposta marcada e a alternativa e a correta da questao (mesma regra de tentativas).
import { prisma } from "@/lib/prisma";
import { StatusTentativa, TipoQuestao } from "@prisma/client";
import { NOTA_MINIMA_ACERTO_DISCURSIVA } from "@/server/services/tentativas";

// Erro tipado: carrega o status HTTP que o handler devolve.
export class ErroStats extends Error {
  status: number;
  constructor(mensagem: string, status: number) {
    super(mensagem);
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Tipos de saida (DTOs do contrato v1.2, snake_case).
// ---------------------------------------------------------------------------

// Nivel 1 · turmas do professor (tela 5b).
export type TurmaStats = {
  turma: { id: number; materia_nome: string; codigo: string; periodo: string };
  qtd_provas: number;
  media: number | null; // media das notas de provas com prazo vencido; null se nada pra medir
};

// Nivel 2 · provas de uma turma (tela 5c).
export type ProvaStats = {
  prova: { id: number; titulo: string; prazo: string; status: string };
  fizeram: number; // tentativas entregues
  total_alunos: number; // inscritos ativos na turma
  media: number | null; // media das notas entregues; null se prazo aberto ou ninguem fez
};

// Nivel 3 · dashboard de uma prova (tela 6).
// R6 · na serie por=aluno, aluno_id acompanha a chave (o link "ver prova corrigida" casava
// por NOME ate a v1.7; homonimo quebrava o atalho).
export type SerieItem = { chave: string; pct_erro: number; aluno_id?: number };

export type KpisDashboard = {
  fizeram: number;
  total: number; // inscritos ativos na turma
  media: number | null; // media das notas entregues; null se prazo aberto ou ninguem fez
  assunto_critico: { nome: string; pct_erro: number } | null;
  questao_dificil: { ordem: number; pct_acerto: number } | null;
};

export type DashboardStats = {
  kpis: KpisDashboard;
  series: SerieItem[];
  prazo_vencido: boolean;
  // v1.3 · quem entregou (para o select "Aluno: Todos | <nome>" no dashboard).
  // R6 · so quem ja teve as discursivas corrigidas (sem correcao completa nao ha nota).
  alunos: AlunoQueEntregou[];
  // R6 · correcoes de discursiva ainda pendentes nesta prova (badge + link da fila).
  pendentes_correcao: number;
};

export type FiltroDashboard = "assunto" | "questao" | "aluno";

// Contrato v1.3 · dashboard recortado para UM aluno que entregou a prova.
// KPIs individuais (nota, certas, erradas), serie = erros por assunto DAQUELE aluno,
// e a lista de questoes que ele errou (ordem + assunto). Reaproveita { chave, pct_erro }.
export type KpisAluno = {
  nota: number;
  certas: number;
  erradas: number;
};

export type QuestaoErradaAluno = { ordem: number; assunto: string };

export type DashboardAluno = {
  kpis: KpisAluno;
  series: SerieItem[]; // erros por assunto do aluno (pct_erro por assunto)
  questoes_erradas: QuestaoErradaAluno[];
  prazo_vencido: boolean;
};

// Item do select "Aluno: Todos os alunos | <nome>" · quem ENTREGOU a prova.
export type AlunoQueEntregou = { aluno_id: number; nome: string };

// ---------------------------------------------------------------------------
// Auxiliar de arredondamento (2 casas pra media, inteiro pra percentuais como no resultado).
// ---------------------------------------------------------------------------
function media2(valores: number[]): number | null {
  if (valores.length === 0) return null;
  const soma = valores.reduce((a, b) => a + b, 0);
  return Number((soma / valores.length).toFixed(2));
}

// ---------------------------------------------------------------------------
// NIVEL 1 · statsTurmas(professorId)
// Todas as turmas do professor, com qtd de provas e a media consolidada.
// media = media das notas de TODAS as tentativas entregues de provas da turma cujo prazo
// ja venceu. null quando nao ha nenhuma nota liberada pra medir.
// ---------------------------------------------------------------------------
export async function statsTurmas(professorId: number): Promise<TurmaStats[]> {
  const turmas = await prisma.turma.findMany({
    where: { professor_id: professorId },
    include: {
      materia: { select: { nome: true, codigo: true } },
      provas: {
        select: {
          id: true,
          prazo: true,
          tentativas: {
            where: { status: StatusTentativa.entregue },
            select: { nota: true },
          },
        },
      },
    },
    orderBy: { criada_em: "asc" },
  });

  const agora = Date.now();

  return turmas.map((t) => {
    const notas: number[] = [];
    for (const prova of t.provas) {
      const prazoVencido = prova.prazo.getTime() <= agora;
      if (!prazoVencido) continue; // nota so conta na media pos-prazo (liberada)
      for (const tent of prova.tentativas) {
        if (tent.nota != null) notas.push(Number(tent.nota));
      }
    }
    return {
      turma: {
        id: t.id,
        materia_nome: t.materia.nome,
        codigo: t.materia.codigo,
        periodo: t.periodo,
      },
      qtd_provas: t.provas.length,
      media: media2(notas),
    };
  });
}

// ---------------------------------------------------------------------------
// NIVEL 2 · statsProvasTurma(professorId, turmaId)
// Provas da turma (so do professor dono), cada uma com quantos alunos fizeram (entregaram),
// o total de inscritos ativos e a media das notas entregues (null se prazo aberto/ninguem fez).
// ---------------------------------------------------------------------------
export async function statsProvasTurma(
  professorId: number,
  turmaId: number,
): Promise<ProvaStats[]> {
  const turma = await prisma.turma.findUnique({
    where: { id: turmaId },
    select: { id: true, professor_id: true },
  });
  if (!turma) throw new ErroStats("Turma nao encontrada", 404);
  if (turma.professor_id !== professorId) {
    throw new ErroStats("Acesso restrito ao professor dono da turma", 403);
  }

  const totalAlunos = await prisma.inscricao.count({
    where: { turma_id: turmaId, status: "ativa" },
  });

  const provas = await prisma.prova.findMany({
    where: { turma_id: turmaId },
    include: {
      tentativas: {
        where: { status: StatusTentativa.entregue },
        select: { nota: true },
      },
    },
    orderBy: { criada_em: "asc" },
  });

  const agora = Date.now();

  return provas.map((p) => {
    const entregues = p.tentativas;
    const prazoVencido = p.prazo.getTime() <= agora;
    // media so aparece pos-prazo (nota liberada); antes disso null.
    // R6 · tentativa com discursiva pendente tem nota null e fica fora da media (nao entra
    // como zero, o que puxaria a media da turma para baixo por falta de correcao).
    const notas = prazoVencido
      ? entregues.filter((t) => t.nota != null).map((t) => Number(t.nota))
      : [];
    return {
      prova: {
        id: p.id,
        titulo: p.titulo,
        prazo: p.prazo.toISOString(),
        status: p.status,
      },
      fizeram: entregues.length,
      total_alunos: totalAlunos,
      media: prazoVencido ? media2(notas) : null,
    };
  });
}

// ---------------------------------------------------------------------------
// NIVEL 3 · dashboardProva(professorId, provaId, filtro)
// Dashboard da prova (so do professor dono da turma da prova). KPIs + serie conforme o filtro.
// Considera SO tentativas entregues. As series batem com o filtro:
//  - assunto: uma linha por assunto na prova, pct_erro = erradas_no_assunto / respostas_no_assunto.
//  - questao: uma linha por questao ("Questao N"), pct_erro daquela questao entre quem fez.
//  - aluno: uma linha por aluno que entregou, pct_erro = erradas / total_questoes da prova.
// prazo_vencido informa a UI; os dados agregados aparecem mesmo antes do prazo (agregado da turma).
// ---------------------------------------------------------------------------
export async function dashboardProva(
  professorId: number,
  provaId: number,
  filtro: FiltroDashboard,
): Promise<DashboardStats> {
  const prova = await prisma.prova.findUnique({
    where: { id: provaId },
    include: { turma: { select: { id: true, professor_id: true } } },
  });
  if (!prova) throw new ErroStats("Prova nao encontrada", 404);
  if (prova.turma.professor_id !== professorId) {
    throw new ErroStats("Acesso restrito ao professor dono da prova", 403);
  }

  // questoes da prova na ordem, com assunto e a alternativa correta de cada uma.
  const provaQuestoes = await prisma.provaQuestao.findMany({
    where: { prova_id: provaId },
    orderBy: { ordem: "asc" },
    include: {
      questao: {
        include: {
          assunto: { select: { nome: true } },
          alternativas: { where: { correta: true }, select: { id: true } },
        },
      },
    },
  });
  // questao_id -> { ordem, assunto, idCorreta, tipo }
  const infoQuestao = new Map<
    number,
    { ordem: number; assunto: string; idCorreta: number | null; tipo: TipoQuestao }
  >();
  for (const pq of provaQuestoes) {
    infoQuestao.set(pq.questao.id, {
      ordem: pq.ordem,
      assunto: pq.questao.assunto.nome,
      idCorreta: pq.questao.alternativas[0]?.id ?? null,
      tipo: pq.questao.tipo,
    });
  }
  const totalQuestoes = provaQuestoes.length;
  const discursivas = provaQuestoes.filter(
    (pq) => pq.questao.tipo === TipoQuestao.discursiva,
  ).length;

  // tentativas ENTREGUES desta prova, com aluno (nome) e respostas marcadas.
  const entregues = await prisma.tentativa.findMany({
    where: { prova_id: provaId, status: StatusTentativa.entregue },
    include: {
      aluno: { include: { usuario: { select: { nome: true } } } },
      respostas: { select: { questao_id: true, alternativa_id: true, nota_manual: true } },
      // nota gravada no servidor na entrega
    },
  });

  // R6 · tentativa com discursiva sem nota do professor fica FORA das series e da media
  // (nao ha desempenho fechado ainda). Ela conta na adesao e aparece na fila de correcao.
  const corrigidasCompletas = (t: (typeof entregues)[number]) => {
    if (discursivas === 0) return true;
    const notas = new Map(t.respostas.map((r) => [r.questao_id, r.nota_manual]));
    return provaQuestoes.every(
      (pq) =>
        pq.questao.tipo !== TipoQuestao.discursiva || notas.get(pq.questao.id) != null,
    );
  };
  const tentativas = entregues.filter(corrigidasCompletas);
  // contagem de PENDENCIAS (aluno x questao discursiva), igual a da fila de correcao.
  let pendentesCorrecao = 0;
  for (const t of entregues) {
    const notas = new Map(t.respostas.map((r) => [r.questao_id, r.nota_manual]));
    for (const pq of provaQuestoes) {
      if (pq.questao.tipo === TipoQuestao.discursiva && notas.get(pq.questao.id) == null) {
        pendentesCorrecao += 1;
      }
    }
  }

  const totalAlunos = await prisma.inscricao.count({
    where: { turma_id: prova.turma.id, status: "ativa" },
  });
  const fizeram = entregues.length;
  const agora = Date.now();
  const prazoVencido = prova.prazo.getTime() <= agora;

  // media das notas entregues E corrigidas, so pos-prazo (nota liberada).
  const media = prazoVencido
    ? media2(tentativas.map((t) => (t.nota != null ? Number(t.nota) : 0)))
    : null;

  // Acumuladores para KPIs (sempre por assunto e por questao, independem do filtro).
  const porAssunto = new Map<string, { erradas: number; respostas: number }>();
  const porQuestao = new Map<
    number,
    { ordem: number; certas: number; respostas: number }
  >();
  for (const pq of provaQuestoes) {
    porQuestao.set(pq.questao.id, { ordem: pq.ordem, certas: 0, respostas: 0 });
  }

  // Acumulador para a serie por aluno.
  const porAluno: Array<{ nome: string; aluno_id: number; erradas: number }> = [];
  // Lista de quem entregou (para o select "Aluno: Todos | <nome>" · v1.3).
  const alunosQueEntregaram: AlunoQueEntregou[] = tentativas
    .map((t) => ({ aluno_id: t.aluno_id, nome: t.aluno.usuario.nome }))
    .sort((a, b) => a.nome.localeCompare(b.nome));

  for (const t of tentativas) {
    // resposta por questao nesta tentativa (alternativa marcada e/ou nota da discursiva)
    const resposta = new Map(t.respostas.map((r) => [r.questao_id, r]));
    let erradasAluno = 0;

    for (const pq of provaQuestoes) {
      const info = infoQuestao.get(pq.questao.id)!;
      const r = resposta.get(pq.questao.id);
      // R6 · discursiva conta como certa quando a nota do professor e >= 60.
      const acertou =
        info.tipo === TipoQuestao.discursiva
          ? r?.nota_manual != null && Number(r.nota_manual) >= NOTA_MINIMA_ACERTO_DISCURSIVA
          : r != null && r.alternativa_id != null && r.alternativa_id === info.idCorreta;

      // por assunto: cada questao respondida na prova conta como uma "resposta" (denominador),
      // errada quando nao acertou. Denominador = questoes da prova * alunos que fizeram.
      const accA = porAssunto.get(info.assunto) ?? { erradas: 0, respostas: 0 };
      accA.respostas += 1;
      if (!acertou) accA.erradas += 1;
      porAssunto.set(info.assunto, accA);

      // por questao: quantos fizeram (respostas) e quantos acertaram.
      const accQ = porQuestao.get(pq.questao.id)!;
      accQ.respostas += 1;
      if (acertou) accQ.certas += 1;

      if (!acertou) erradasAluno += 1;
    }

    porAluno.push({
      nome: t.aluno.usuario.nome,
      aluno_id: t.aluno_id,
      erradas: erradasAluno,
    });
  }

  // KPI · assunto mais critico (maior pct_erro). null se ninguem fez.
  let assuntoCritico: { nome: string; pct_erro: number } | null = null;
  for (const [nome, { erradas, respostas }] of Array.from(porAssunto.entries())) {
    const pct = respostas > 0 ? Math.round((erradas / respostas) * 100) : 0;
    if (
      assuntoCritico === null ||
      pct > assuntoCritico.pct_erro ||
      (pct === assuntoCritico.pct_erro && nome.localeCompare(assuntoCritico.nome) < 0)
    ) {
      assuntoCritico = { nome, pct_erro: pct };
    }
  }

  // KPI · questao mais dificil (menor pct_acerto). null se ninguem fez.
  let questaoDificil: { ordem: number; pct_acerto: number } | null = null;
  for (const { ordem, certas, respostas } of Array.from(porQuestao.values())) {
    if (respostas === 0) continue;
    const pct = Math.round((certas / respostas) * 100);
    if (
      questaoDificil === null ||
      pct < questaoDificil.pct_acerto ||
      (pct === questaoDificil.pct_acerto && ordem < questaoDificil.ordem)
    ) {
      questaoDificil = { ordem, pct_acerto: pct };
    }
  }

  // Serie conforme o filtro. Sempre ordenada desc por pct_erro (empate: chave asc).
  let series: SerieItem[] = [];
  if (filtro === "assunto") {
    series = Array.from(porAssunto.entries()).map(([nome, { erradas, respostas }]) => ({
      chave: nome,
      pct_erro: respostas > 0 ? Math.round((erradas / respostas) * 100) : 0,
    }));
  } else if (filtro === "questao") {
    series = Array.from(porQuestao.values()).map(({ ordem, certas, respostas }) => ({
      chave: `Questao ${ordem}`,
      pct_erro: respostas > 0 ? Math.round(((respostas - certas) / respostas) * 100) : 0,
    }));
  } else {
    // aluno: pct_erro = erradas / total de questoes da prova (denominador fixo por aluno).
    // aluno_id vai junto (R6): o link "ver prova corrigida" nao depende mais do nome.
    series = porAluno.map((a) => ({
      chave: a.nome,
      pct_erro: totalQuestoes > 0 ? Math.round((a.erradas / totalQuestoes) * 100) : 0,
      aluno_id: a.aluno_id,
    }));
  }
  series.sort((a, b) => b.pct_erro - a.pct_erro || a.chave.localeCompare(b.chave));

  return {
    kpis: {
      fizeram,
      total: totalAlunos,
      media,
      assunto_critico: assuntoCritico,
      questao_dificil: questaoDificil,
    },
    series,
    prazo_vencido: prazoVencido,
    alunos: alunosQueEntregaram,
    pendentes_correcao: pendentesCorrecao,
  };
}

// ---------------------------------------------------------------------------
// v1.3 · dashboardProvaAluno(professorId, provaId, alunoId)
// Recorte do dashboard para UM aluno que ENTREGOU a prova (senao 404). Mesmas checagens de
// dono (professor da turma da prova). Devolve KPIs individuais (nota, certas, erradas), a serie
// de erros por assunto DAQUELE aluno e a lista de questoes que ele errou (ordem + assunto).
// A nota individual segue a regra transversal (so faz sentido pos-prazo); prazo_vencido informa
// a UI. Como o professor consulta o agregado da turma mesmo antes do prazo, mantemos o mesmo
// comportamento aqui: o recorte por aluno usa a nota gravada na entrega.
// ---------------------------------------------------------------------------
export async function dashboardProvaAluno(
  professorId: number,
  provaId: number,
  alunoId: number,
): Promise<DashboardAluno> {
  const prova = await prisma.prova.findUnique({
    where: { id: provaId },
    include: { turma: { select: { professor_id: true } } },
  });
  if (!prova) throw new ErroStats("Prova nao encontrada", 404);
  if (prova.turma.professor_id !== professorId) {
    throw new ErroStats("Acesso restrito ao professor dono da prova", 403);
  }

  // a tentativa ENTREGUE daquele aluno nesta prova (senao 404).
  const tentativa = await prisma.tentativa.findFirst({
    where: { prova_id: provaId, aluno_id: alunoId, status: StatusTentativa.entregue },
    include: {
      respostas: { select: { questao_id: true, alternativa_id: true, nota_manual: true } },
    },
  });
  if (!tentativa) {
    throw new ErroStats("Aluno nao entregou esta prova", 404);
  }

  // questoes da prova na ordem, com assunto e alternativa correta de cada uma.
  const provaQuestoes = await prisma.provaQuestao.findMany({
    where: { prova_id: provaId },
    orderBy: { ordem: "asc" },
    include: {
      questao: {
        include: {
          assunto: { select: { nome: true } },
          alternativas: { where: { correta: true }, select: { id: true } },
        },
      },
    },
  });

  const resposta = new Map(tentativa.respostas.map((r) => [r.questao_id, r]));

  // R6 · sem as discursivas corrigidas nao ha desempenho fechado para recortar.
  const pendente = provaQuestoes.some(
    (pq) =>
      pq.questao.tipo === TipoQuestao.discursiva &&
      resposta.get(pq.questao.id)?.nota_manual == null,
  );
  if (pendente) {
    throw new ErroStats("Tentativa aguardando correcao das discursivas", 409);
  }

  let certas = 0;
  let erradas = 0;
  const porAssunto = new Map<string, { total: number; erradas: number }>();
  const questoesErradas: QuestaoErradaAluno[] = [];

  for (const pq of provaQuestoes) {
    const assunto = pq.questao.assunto.nome;
    const idCorreta = pq.questao.alternativas[0]?.id ?? null;
    const r = resposta.get(pq.questao.id);
    const acertou =
      pq.questao.tipo === TipoQuestao.discursiva
        ? r?.nota_manual != null && Number(r.nota_manual) >= NOTA_MINIMA_ACERTO_DISCURSIVA
        : r != null && r.alternativa_id != null && r.alternativa_id === idCorreta;

    if (acertou) certas += 1;
    else {
      erradas += 1;
      questoesErradas.push({ ordem: pq.ordem, assunto });
    }

    const acc = porAssunto.get(assunto) ?? { total: 0, erradas: 0 };
    acc.total += 1;
    if (!acertou) acc.erradas += 1;
    porAssunto.set(assunto, acc);
  }

  const total = provaQuestoes.length;
  // nota gravada na entrega; fallback derivado se estiver nula.
  const nota =
    tentativa.nota != null
      ? Number(tentativa.nota)
      : total > 0
        ? Number(((certas / total) * 100).toFixed(2))
        : 0;

  const series: SerieItem[] = Array.from(porAssunto.entries())
    .map(([nome, { total: tot, erradas: err }]) => ({
      chave: nome,
      pct_erro: tot > 0 ? Math.round((err / tot) * 100) : 0,
    }))
    .sort((a, b) => b.pct_erro - a.pct_erro || a.chave.localeCompare(b.chave));

  questoesErradas.sort((a, b) => a.ordem - b.ordem);

  return {
    kpis: { nota, certas, erradas },
    series,
    questoes_erradas: questoesErradas,
    prazo_vencido: prova.prazo.getTime() <= Date.now(),
  };
}
