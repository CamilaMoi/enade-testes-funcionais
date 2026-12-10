// Servico de Tentativas (regra de negocio pura, testavel sem HTTP).
// Execucao da prova pelo aluno, ponta a ponta, com AUTORIDADE TOTAL NO SERVIDOR:
// - cronometro: termina_em e tempo_restante_s sao calculados aqui a partir de iniciada_em,
//   duracao_min da prova e prazo da prova. O client so exibe; nunca envia tempo nem nota.
// - iniciar: 1 tentativa por aluno+prova (unique no schema). Se ja existe em_andamento,
//   RETORNA a existente (retomada). Se ja entregue, 409.
// - salvar resposta: upsert; 409 se entregue; 410 se o tempo esgotou (dispara auto-entrega).
// - entregar: idempotente; nota = (certas/total)*100, decimal(5,2), gravada no servidor.
// - auto-entrega: quando o tempo zera, GET/PUT detectam e entregam sozinhos.
// Questoes devolvidas ao aluno NUNCA trazem correta/justificativa (gabarito e Etapa 7).
import { prisma } from "@/lib/prisma";
import { Prisma, StatusProva, StatusTentativa, TipoQuestao } from "@prisma/client";

// R6 · nota composta: cada questao da prova vale igual. Objetiva certa = 100, errada/branco = 0;
// discursiva = nota_manual (0-100) dada pelo professor. Nota da tentativa = media das questoes.
// Enquanto QUALQUER discursiva estiver sem nota_manual, a nota da tentativa fica NULL
// ("aguardando correcao do professor"); quando o professor corrige a ultima, o servidor
// recalcula e grava. Na correcao/estatisticas, discursiva com nota_manual >= 60 conta como
// certa; abaixo disso, errada.
export const NOTA_MINIMA_ACERTO_DISCURSIVA = 60;
export const LIMITE_TEXTO_RESPOSTA = 5000;

// Erro tipado: carrega o status HTTP que o handler deve devolver e um corpo extra opcional.
export class ErroTentativa extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(mensagem: string, status: number, extra?: Record<string, unknown>) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

// ---------------------------------------------------------------------------
// Tipos de saida (DTOs do contrato, snake_case). Questoes SEM gabarito.
// ---------------------------------------------------------------------------
export type AlternativaAluno = { id: number; ordem: number; texto: string };

export type QuestaoAluno = {
  id: number;
  ordem: number; // posicao na prova (1-based, = prova_questao.ordem)
  enunciado: string;
  // R6 · discursiva vem com alternativas vazias; a UI mostra o campo de texto.
  tipo: TipoQuestao;
  tem_imagem: boolean;
  alternativas: AlternativaAluno[];
};

export type RespostaDada = {
  questao_id: number;
  alternativa_id: number | null;
  texto: string | null;
};

export type TentativaResumo = {
  id: number;
  prova_id: number;
  status: StatusTentativa;
  iniciada_em: string;
  entregue_em: string | null;
};

// Saida de POST /api/provas/:id/tentativas (iniciar/retomar).
export type IniciarTentativaSaida = {
  tentativa: TentativaResumo;
  termina_em: string; // ISO = min(iniciada_em + duracao, prazo)
  questoes: QuestaoAluno[];
};

// Saida de GET /api/tentativas/:id (estado + retomada).
export type EstadoTentativaSaida = {
  tentativa: TentativaResumo;
  prova: { id: number; titulo: string; total_questoes: number };
  termina_em: string;
  tempo_restante_s: number; // calculado no servidor
  questoes: QuestaoAluno[];
  respostas: RespostaDada[];
};

// ---------------------------------------------------------------------------
// Cronometro (autoridade do servidor).
// terminaEm = min(iniciada_em + duracao_min, prazo da prova). O que vier primeiro encerra.
// ---------------------------------------------------------------------------
function calcularTerminaEm(iniciadaEm: Date, duracaoMin: number, prazo: Date): Date {
  const porDuracao = new Date(iniciadaEm.getTime() + duracaoMin * 60_000);
  return porDuracao.getTime() <= prazo.getTime() ? porDuracao : prazo;
}

function tempoRestanteSegundos(terminaEm: Date, agora = new Date()): number {
  const ms = terminaEm.getTime() - agora.getTime();
  return ms > 0 ? Math.ceil(ms / 1000) : 0;
}

// ---------------------------------------------------------------------------
// Auxiliares de montagem (questoes na ordem da prova, sem gabarito).
// ---------------------------------------------------------------------------
async function montarQuestoesAluno(provaId: number): Promise<QuestaoAluno[]> {
  const provaQuestoes = await prisma.provaQuestao.findMany({
    where: { prova_id: provaId },
    orderBy: { ordem: "asc" },
    include: {
      questao: {
        include: { alternativas: { orderBy: { ordem: "asc" } } },
      },
    },
  });
  return provaQuestoes.map((pq) => ({
    id: pq.questao.id,
    ordem: pq.ordem,
    enunciado: pq.questao.enunciado,
    tipo: pq.questao.tipo,
    tem_imagem: pq.questao.imagem_url != null,
    // NUNCA expor correta/justificativa nesta etapa (gabarito = Etapa 7), nem a
    // resposta_esperada da discursiva (e guia de correcao do professor).
    alternativas: pq.questao.alternativas.map((alt) => ({
      id: alt.id,
      ordem: alt.ordem,
      texto: alt.texto,
    })),
  }));
}

async function carregarRespostas(tentativaId: number): Promise<RespostaDada[]> {
  const respostas = await prisma.resposta.findMany({
    where: { tentativa_id: tentativaId },
    select: { questao_id: true, alternativa_id: true, texto: true },
  });
  return respostas.map((r) => ({
    questao_id: r.questao_id,
    alternativa_id: r.alternativa_id,
    texto: r.texto,
  }));
}

function paraResumo(t: {
  id: number;
  prova_id: number;
  status: StatusTentativa;
  iniciada_em: Date;
  entregue_em: Date | null;
}): TentativaResumo {
  return {
    id: t.id,
    prova_id: t.prova_id,
    status: t.status,
    iniciada_em: t.iniciada_em.toISOString(),
    entregue_em: t.entregue_em ? t.entregue_em.toISOString() : null,
  };
}

// ---------------------------------------------------------------------------
// Calculo e gravacao da nota (autoridade do servidor).
// nota = (respostas certas / total de questoes da prova) * 100, decimal(5,2).
// "certa" = alternativa marcada existe e e a correta da questao. Questao sem resposta
// (ou alternativa_id null) conta como errada. Denominador = total_questoes da prova
// (nao o numero de respondidas), para nao inflar nota de quem respondeu pouco.
// ---------------------------------------------------------------------------
async function calcularNota(
  tx: Prisma.TransactionClient,
  tentativaId: number,
  provaId: number,
): Promise<Prisma.Decimal | null> {
  const provaQuestoes = await tx.provaQuestao.findMany({
    where: { prova_id: provaId },
    select: {
      questao: {
        select: {
          id: true,
          tipo: true,
          alternativas: { where: { correta: true }, select: { id: true } },
        },
      },
    },
  });
  const total = provaQuestoes.length;
  if (total === 0) return new Prisma.Decimal(0);

  const respostas = await tx.resposta.findMany({
    where: { tentativa_id: tentativaId },
    select: { questao_id: true, alternativa_id: true, nota_manual: true },
  });
  const porQuestao = new Map(respostas.map((r) => [r.questao_id, r]));

  let soma = 0;
  for (const pq of provaQuestoes) {
    const r = porQuestao.get(pq.questao.id);
    if (pq.questao.tipo === TipoQuestao.discursiva) {
      // discursiva sem correcao manual: a nota da tentativa inteira fica pendente (null).
      if (!r || r.nota_manual == null) return null;
      soma += Number(r.nota_manual);
      continue;
    }
    const idCorreta = pq.questao.alternativas[0]?.id ?? null;
    if (r && r.alternativa_id != null && r.alternativa_id === idCorreta) soma += 100;
  }

  // decimal(5,2): 2 casas. Round half-up padrao do toFixed serve para nota escolar.
  return new Prisma.Decimal((soma / total).toFixed(2));
}

// Recalcula e grava a nota de uma tentativa ENTREGUE (usado depois de cada correcao manual).
// Devolve a nota resultante (null enquanto faltar corrigir alguma discursiva).
async function recalcularNotaTentativa(tentativaId: number): Promise<number | null> {
  return prisma.$transaction(async (tx) => {
    const tentativa = await tx.tentativa.findUnique({ where: { id: tentativaId } });
    if (!tentativa || tentativa.status !== StatusTentativa.entregue) return null;
    const nota = await calcularNota(tx, tentativa.id, tentativa.prova_id);
    await tx.tentativa.update({ where: { id: tentativaId }, data: { nota } });
    return nota != null ? Number(nota) : null;
  });
}

// Entrega a tentativa dentro de uma transacao: calcula nota, grava entregue_em + status.
// Idempotente: se ja entregue, nao recalcula (mantem a nota original).
async function entregarInterno(
  tentativaId: number,
  provaId: number,
  quando: Date,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const atual = await tx.tentativa.findUnique({ where: { id: tentativaId } });
    if (!atual || atual.status === StatusTentativa.entregue) return; // idempotente
    const nota = await calcularNota(tx, tentativaId, provaId);
    await tx.tentativa.update({
      where: { id: tentativaId },
      data: { status: StatusTentativa.entregue, entregue_em: quando, nota },
    });
  });
}

// ---------------------------------------------------------------------------
// iniciarTentativa(alunoId, provaId)
// - prova tem que existir, estar publicada e o prazo nao pode ter vencido.
// - aluno tem que ter inscricao ativa na turma da prova (403 caso contrario).
// - 1 tentativa por aluno+prova (unique). Se ja existe:
//     * entregue -> 409 (nao pode refazer).
//     * em_andamento com tempo esgotado -> auto-entrega e 409 (acabou).
//     * em_andamento com tempo -> RETORNA a existente (retomada).
// - senao cria em_andamento e devolve questoes (sem gabarito) + termina_em.
// ---------------------------------------------------------------------------
export async function iniciarTentativa(
  alunoId: number,
  provaId: number,
): Promise<IniciarTentativaSaida> {
  const prova = await prisma.prova.findUnique({
    where: { id: provaId },
    include: { turma: true },
  });
  if (!prova) {
    throw new ErroTentativa("Prova nao encontrada", 404);
  }

  // autoridade: aluno inscrito na turma da prova
  const inscricao = await prisma.inscricao.findUnique({
    where: { aluno_id_turma_id: { aluno_id: alunoId, turma_id: prova.turma_id } },
  });
  if (!inscricao || inscricao.status !== "ativa") {
    throw new ErroTentativa("Voce nao esta inscrito nesta turma", 403);
  }

  // prova tem que estar publicada e dentro do prazo
  if (prova.status !== StatusProva.publicada) {
    throw new ErroTentativa("Esta prova nao esta disponivel para iniciar", 409);
  }
  const agora = new Date();
  if (prova.prazo.getTime() <= agora.getTime()) {
    throw new ErroTentativa("O prazo desta prova ja encerrou", 409);
  }

  // tentativa existente (unique prova+aluno)
  const existente = await prisma.tentativa.findUnique({
    where: { prova_id_aluno_id: { prova_id: provaId, aluno_id: alunoId } },
  });

  if (existente) {
    if (existente.status === StatusTentativa.entregue) {
      throw new ErroTentativa("Voce ja entregou esta prova", 409);
    }
    // em_andamento: checa se o tempo ja esgotou (auto-entrega e 409)
    const terminaEm = calcularTerminaEm(existente.iniciada_em, prova.duracao_min, prova.prazo);
    if (terminaEm.getTime() <= agora.getTime()) {
      await entregarInterno(existente.id, provaId, terminaEm);
      throw new ErroTentativa("O tempo desta tentativa ja se esgotou", 409);
    }
    // retomada: devolve a mesma tentativa em andamento
    const questoes = await montarQuestoesAluno(provaId);
    return {
      tentativa: paraResumo(existente),
      termina_em: terminaEm.toISOString(),
      questoes,
    };
  }

  // cria nova tentativa em andamento. iniciada_em = agora (default do banco).
  let criada;
  try {
    criada = await prisma.tentativa.create({
      data: { prova_id: provaId, aluno_id: alunoId },
    });
  } catch (e) {
    // corrida: outra requisicao criou a tentativa entre o findUnique e o create.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const jaExiste = await prisma.tentativa.findUnique({
        where: { prova_id_aluno_id: { prova_id: provaId, aluno_id: alunoId } },
      });
      if (jaExiste && jaExiste.status === StatusTentativa.em_andamento) {
        const terminaEm = calcularTerminaEm(jaExiste.iniciada_em, prova.duracao_min, prova.prazo);
        const questoes = await montarQuestoesAluno(provaId);
        return { tentativa: paraResumo(jaExiste), termina_em: terminaEm.toISOString(), questoes };
      }
      throw new ErroTentativa("Voce ja entregou esta prova", 409);
    }
    throw e;
  }

  const terminaEm = calcularTerminaEm(criada.iniciada_em, prova.duracao_min, prova.prazo);
  const questoes = await montarQuestoesAluno(provaId);
  return {
    tentativa: paraResumo(criada),
    termina_em: terminaEm.toISOString(),
    questoes,
  };
}

// ---------------------------------------------------------------------------
// obterEstado(alunoId, tentativaId)
// - so o aluno dono.
// - se o tempo esgotou e status ainda em_andamento: AUTO-ENTREGA e devolve entregue.
// - devolve estado + respostas + tempo_restante_s + questoes (sem gabarito).
// ---------------------------------------------------------------------------
export async function obterEstado(
  alunoId: number,
  tentativaId: number,
): Promise<EstadoTentativaSaida> {
  let tentativa = await carregarTentativaDoAluno(alunoId, tentativaId);
  const prova = await prisma.prova.findUniqueOrThrow({ where: { id: tentativa.prova_id } });

  const terminaEm = calcularTerminaEm(tentativa.iniciada_em, prova.duracao_min, prova.prazo);
  const agora = new Date();

  // auto-entrega se o tempo esgotou e ainda esta em andamento
  if (tentativa.status === StatusTentativa.em_andamento && terminaEm.getTime() <= agora.getTime()) {
    await entregarInterno(tentativa.id, prova.id, terminaEm);
    tentativa = await prisma.tentativa.findUniqueOrThrow({ where: { id: tentativaId } });
  }

  const [questoes, respostas] = await Promise.all([
    montarQuestoesAluno(prova.id),
    carregarRespostas(tentativaId),
  ]);

  return {
    tentativa: paraResumo(tentativa),
    prova: { id: prova.id, titulo: prova.titulo, total_questoes: prova.total_questoes },
    termina_em: terminaEm.toISOString(),
    tempo_restante_s: tempoRestanteSegundos(terminaEm, agora),
    questoes,
    respostas,
  };
}

// ---------------------------------------------------------------------------
// salvarResposta(alunoId, tentativaId, { questao_id, alternativa_id|null })
// - so o aluno dono.
// - 409 se a tentativa ja foi entregue.
// - 410 se o tempo esgotou (dispara auto-entrega, entao a resposta nao entra).
// - valida que a questao pertence a prova da tentativa e a alternativa a essa questao.
// - upsert por (tentativa, questao). alternativa_id null = desmarca.
// ---------------------------------------------------------------------------
export async function salvarResposta(
  alunoId: number,
  tentativaId: number,
  dados: { questao_id: number; alternativa_id?: number | null; texto?: string | null },
): Promise<{ ok: true }> {
  const tentativa = await carregarTentativaDoAluno(alunoId, tentativaId);

  if (tentativa.status === StatusTentativa.entregue) {
    throw new ErroTentativa("Esta tentativa ja foi entregue", 409);
  }

  const prova = await prisma.prova.findUniqueOrThrow({ where: { id: tentativa.prova_id } });
  const terminaEm = calcularTerminaEm(tentativa.iniciada_em, prova.duracao_min, prova.prazo);
  const agora = new Date();
  if (terminaEm.getTime() <= agora.getTime()) {
    // tempo esgotado: auto-entrega e recusa a gravacao com 410 (Gone).
    await entregarInterno(tentativa.id, prova.id, terminaEm);
    throw new ErroTentativa("O tempo da prova se esgotou e ela foi entregue", 410);
  }

  // a questao tem que pertencer a esta prova
  const pertence = await prisma.provaQuestao.findUnique({
    where: { prova_id_questao_id: { prova_id: prova.id, questao_id: dados.questao_id } },
    include: { questao: { select: { tipo: true } } },
  });
  if (!pertence) {
    throw new ErroTentativa("Questao nao pertence a esta prova", 422);
  }

  // R6 · o campo gravado depende do TIPO da questao: discursiva salva texto (autosave do
  // textarea), multipla escolha salva a alternativa marcada. Um nunca invade o outro.
  if (pertence.questao.tipo === TipoQuestao.discursiva) {
    const bruto = dados.texto ?? "";
    if (bruto.length > LIMITE_TEXTO_RESPOSTA) {
      throw new ErroTentativa(
        `A resposta passa do limite de ${LIMITE_TEXTO_RESPOSTA} caracteres`,
        422,
      );
    }
    const texto = bruto.trim() === "" ? null : bruto;
    await prisma.resposta.upsert({
      where: {
        tentativa_id_questao_id: { tentativa_id: tentativaId, questao_id: dados.questao_id },
      },
      create: { tentativa_id: tentativaId, questao_id: dados.questao_id, texto },
      update: { texto, respondida_em: new Date() },
    });
    return { ok: true };
  }

  const alternativaId = dados.alternativa_id ?? null;
  // se veio alternativa, ela tem que ser dessa questao
  if (alternativaId !== null) {
    const alt = await prisma.alternativa.findUnique({ where: { id: alternativaId } });
    if (!alt || alt.questao_id !== dados.questao_id) {
      throw new ErroTentativa("Alternativa nao pertence a esta questao", 422);
    }
  }

  // upsert por (tentativa, questao)
  await prisma.resposta.upsert({
    where: {
      tentativa_id_questao_id: { tentativa_id: tentativaId, questao_id: dados.questao_id },
    },
    create: {
      tentativa_id: tentativaId,
      questao_id: dados.questao_id,
      alternativa_id: alternativaId,
    },
    update: { alternativa_id: alternativaId, respondida_em: new Date() },
  });

  return { ok: true };
}

// ---------------------------------------------------------------------------
// entregarTentativa(alunoId, tentativaId)
// - so o aluno dono; idempotente.
// - calcula e grava a nota no servidor; marca entregue.
// - se o tempo ja tinha esgotado, entrega com o horario de termino (nao o de agora).
// - NAO devolve nota/gabarito (resultado e Etapa 7); devolve so o resumo entregue.
// ---------------------------------------------------------------------------
export async function entregarTentativa(
  alunoId: number,
  tentativaId: number,
): Promise<{ tentativa: TentativaResumo }> {
  const tentativa = await carregarTentativaDoAluno(alunoId, tentativaId);

  if (tentativa.status === StatusTentativa.entregue) {
    // idempotente: ja entregue, devolve o estado atual sem recalcular
    return { tentativa: paraResumo(tentativa) };
  }

  const prova = await prisma.prova.findUniqueOrThrow({ where: { id: tentativa.prova_id } });
  const terminaEm = calcularTerminaEm(tentativa.iniciada_em, prova.duracao_min, prova.prazo);
  const agora = new Date();
  // se o tempo esgotou, o horario oficial de entrega e o de termino, nao o de agora.
  const quando = terminaEm.getTime() <= agora.getTime() ? terminaEm : agora;

  await entregarInterno(tentativa.id, prova.id, quando);
  const atualizada = await prisma.tentativa.findUniqueOrThrow({ where: { id: tentativaId } });
  return { tentativa: paraResumo(atualizada) };
}

// ---------------------------------------------------------------------------
// Auxiliar: carrega a tentativa garantindo que o aluno e o dono.
// ---------------------------------------------------------------------------
async function carregarTentativaDoAluno(alunoId: number, tentativaId: number) {
  const tentativa = await prisma.tentativa.findUnique({ where: { id: tentativaId } });
  if (!tentativa) {
    throw new ErroTentativa("Tentativa nao encontrada", 404);
  }
  if (tentativa.aluno_id !== alunoId) {
    throw new ErroTentativa("Acesso restrito ao dono da tentativa", 403);
  }
  return tentativa;
}

// ===========================================================================
// RESULTADO E CORRECAO (Etapa 7) · AUTORIDADE DO SERVIDOR.
// Regra transversal invioavel: NADA de resultado/gabarito antes de prova.prazo.
// Mesmo a tentativa entregue, o resultado so libera quando agora() >= prova.prazo.
// Ambos exigem o aluno DONO da tentativa (403 caso contrario, antes mesmo do prazo).
// ===========================================================================

// Carrega a tentativa (do aluno dono) + a prova, e BLOQUEIA (403) se o prazo ainda
// nao venceu. Ponto unico de aplicacao da regra "nada antes do prazo".
async function carregarParaResultado(alunoId: number, tentativaId: number) {
  const tentativa = await carregarTentativaDoAluno(alunoId, tentativaId);
  const prova = await prisma.prova.findUniqueOrThrow({ where: { id: tentativa.prova_id } });
  const agora = new Date();
  // nada libera antes do prazo, mesmo com a tentativa ja entregue.
  if (agora.getTime() < prova.prazo.getTime()) {
    throw new ErroTentativa("Resultado e gabarito liberam apos o prazo da prova", 403);
  }
  return { tentativa, prova };
}

// Cabecalho para as telas de resultado/correcao (aluno dono). Faz a checagem de dono
// (403/404) mas NAO bloqueia por prazo: devolve `liberado` para a UI decidir entre mostrar
// o resultado ou o estado "aguardando prazo". A liberacao real dos dados continua no
// obterResultado/obterCorrecao (que dao 403 antes do prazo).
export type CabecalhoResultado = {
  titulo: string;
  prazo: string; // ISO
  liberado: boolean; // agora() >= prazo
  // R6 · prazo vencido mas ainda ha discursiva sem nota do professor: a tela mostra
  // "aguardando correcao do professor" em vez da nota.
  aguardando_correcao: boolean;
};

export async function cabecalhoResultado(
  alunoId: number,
  tentativaId: number,
): Promise<CabecalhoResultado> {
  const tentativa = await carregarTentativaDoAluno(alunoId, tentativaId);
  const prova = await prisma.prova.findUniqueOrThrow({ where: { id: tentativa.prova_id } });
  return {
    titulo: prova.titulo,
    prazo: prova.prazo.toISOString(),
    liberado: Date.now() >= prova.prazo.getTime(),
    aguardando_correcao: await temDiscursivaPendente(tentativa.id, prova.id),
  };
}

// Existe alguma questao discursiva da prova sem nota_manual nesta tentativa?
// Questao discursiva SEM linha de resposta (aluno entregou em branco) tambem conta como
// pendente: quem fecha a nota e o professor, nao o silencio do aluno.
async function temDiscursivaPendente(tentativaId: number, provaId: number): Promise<boolean> {
  const discursivas = await prisma.provaQuestao.findMany({
    where: { prova_id: provaId, questao: { tipo: TipoQuestao.discursiva } },
    select: { questao_id: true },
  });
  if (discursivas.length === 0) return false;

  const corrigidas = await prisma.resposta.count({
    where: {
      tentativa_id: tentativaId,
      questao_id: { in: discursivas.map((d) => d.questao_id) },
      nota_manual: { not: null },
    },
  });
  return corrigidas < discursivas.length;
}

export type ErroPorAssunto = { assunto: string; pct_erro: number };

export type ResultadoSaida = {
  nota: number;
  certas: number;
  erradas: number;
  erros_por_assunto: ErroPorAssunto[];
};

// obterResultado(alunoId, tentativaId) · pos-prazo.
// nota (0-100), certas, erradas e erros_por_assunto agregados por assunto na prova.
// pct_erro = erradas_do_assunto / questoes_do_assunto_na_prova * 100, ordenado desc.
// "certa" = ha resposta marcada e a alternativa e a correta da questao. Sem resposta = errada.
export async function obterResultado(
  alunoId: number,
  tentativaId: number,
): Promise<ResultadoSaida> {
  const { tentativa, prova } = await carregarParaResultado(alunoId, tentativaId);

  // R6 · com discursiva pendente nao ha nota nenhuma a mostrar: a tela do aluno usa o
  // "aguardando correcao" do cabecalho, e a API responde 409 em vez de inventar numero.
  if (await temDiscursivaPendente(tentativa.id, prova.id)) {
    throw new ErroTentativa("Aguardando correcao do professor", 409);
  }

  // questoes da prova na ordem, com assunto e alternativa correta de cada uma.
  const provaQuestoes = await prisma.provaQuestao.findMany({
    where: { prova_id: prova.id },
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

  // respostas do aluno nesta tentativa: questao_id -> alternativa marcada e nota da discursiva
  const respostas = await prisma.resposta.findMany({
    where: { tentativa_id: tentativa.id },
    select: { questao_id: true, alternativa_id: true, nota_manual: true },
  });
  const respostaPorQuestao = new Map(respostas.map((r) => [r.questao_id, r]));

  let certas = 0;
  let erradas = 0;
  // agrega por assunto: total de questoes na prova e quantas foram erradas.
  const porAssunto = new Map<string, { total: number; erradas: number }>();

  for (const pq of provaQuestoes) {
    const assunto = pq.questao.assunto.nome;
    const idCorreta = pq.questao.alternativas[0]?.id ?? null;
    const r = respostaPorQuestao.get(pq.questao.id);
    const acertou =
      pq.questao.tipo === TipoQuestao.discursiva
        ? r?.nota_manual != null && Number(r.nota_manual) >= NOTA_MINIMA_ACERTO_DISCURSIVA
        : r != null && r.alternativa_id != null && r.alternativa_id === idCorreta;

    if (acertou) certas += 1;
    else erradas += 1;

    const acc = porAssunto.get(assunto) ?? { total: 0, erradas: 0 };
    acc.total += 1;
    if (!acertou) acc.erradas += 1;
    porAssunto.set(assunto, acc);
  }

  const erros_por_assunto: ErroPorAssunto[] = Array.from(porAssunto.entries())
    .map(([assunto, { total, erradas: err }]) => ({
      assunto,
      pct_erro: total > 0 ? Math.round((err / total) * 100) : 0,
    }))
    .sort((a, b) => b.pct_erro - a.pct_erro || a.assunto.localeCompare(b.assunto));

  // nota gravada no servidor na entrega; se por algum motivo estiver nula (sem discursiva
  // pendente, ja checado acima), deriva de certas/total.
  const total = provaQuestoes.length;
  const nota =
    tentativa.nota != null
      ? Number(tentativa.nota)
      : total > 0
        ? Number(((certas / total) * 100).toFixed(2))
        : 0;

  return { nota, certas, erradas, erros_por_assunto };
}

export type AlternativaCorrecao = {
  ordem: number;
  texto: string;
  correta: boolean;
  justificativa: string;
};

export type QuestaoCorrecao = {
  questao_id: number;
  enunciado: string;
  assunto: string;
  tipo: TipoQuestao;
  tem_imagem: boolean;
  alternativas: AlternativaCorrecao[]; // vazio na discursiva
  resposta_aluno: number | null; // ordem da alternativa marcada, ou null
  acertou: boolean;
  // R6 · discursiva: o que o aluno escreveu, o guia de correcao e a correcao do professor.
  resposta_esperada: string | null;
  texto_aluno: string | null;
  nota_manual: number | null;
  comentario_professor: string | null;
};

// obterCorrecao(alunoId, tentativaId) · pos-prazo.
// Por questao (ordem da prova): enunciado, assunto, TODAS as alternativas com texto,
// flag correta e justificativa, a resposta do aluno (ordem da marcada ou null) e se acertou.
export async function obterCorrecao(
  alunoId: number,
  tentativaId: number,
): Promise<QuestaoCorrecao[]> {
  const { tentativa, prova } = await carregarParaResultado(alunoId, tentativaId);
  return montarCorrecao(tentativa.id, prova.id);
}

// Monta a correcao questao a questao. Sem checagem de autoridade: quem chama ja decidiu
// se pode ver (aluno dono pos-prazo, ou professor dono da turma sem restricao de prazo).
async function montarCorrecao(
  tentativaId: number,
  provaId: number,
): Promise<QuestaoCorrecao[]> {
  const provaQuestoes = await prisma.provaQuestao.findMany({
    where: { prova_id: provaId },
    orderBy: { ordem: "asc" },
    include: {
      questao: {
        include: {
          assunto: { select: { nome: true } },
          alternativas: { orderBy: { ordem: "asc" } },
        },
      },
    },
  });

  const respostas = await prisma.resposta.findMany({
    where: { tentativa_id: tentativaId },
    select: {
      questao_id: true,
      alternativa_id: true,
      texto: true,
      nota_manual: true,
      comentario_professor: true,
    },
  });
  const respostaPorQuestao = new Map(respostas.map((r) => [r.questao_id, r]));

  return provaQuestoes.map((pq) => {
    const alternativas = pq.questao.alternativas;
    const r = respostaPorQuestao.get(pq.questao.id);

    // R6 · discursiva: sem alternativas; o "acerto" vem da nota do professor (>= 60).
    if (pq.questao.tipo === TipoQuestao.discursiva) {
      const nota = r?.nota_manual != null ? Number(r.nota_manual) : null;
      return {
        questao_id: pq.questao.id,
        enunciado: pq.questao.enunciado,
        assunto: pq.questao.assunto.nome,
        tipo: pq.questao.tipo,
        tem_imagem: pq.questao.imagem_url != null,
        alternativas: [],
        resposta_aluno: null,
        acertou: nota != null && nota >= NOTA_MINIMA_ACERTO_DISCURSIVA,
        resposta_esperada: pq.questao.resposta_esperada,
        texto_aluno: r?.texto ?? null,
        nota_manual: nota,
        comentario_professor: r?.comentario_professor ?? null,
      };
    }

    const idMarcada = r?.alternativa_id ?? null;
    const marcada = idMarcada != null ? alternativas.find((a) => a.id === idMarcada) : undefined;
    const acertou = marcada != null && marcada.correta === true;
    return {
      questao_id: pq.questao.id,
      enunciado: pq.questao.enunciado,
      assunto: pq.questao.assunto.nome,
      tipo: pq.questao.tipo,
      tem_imagem: pq.questao.imagem_url != null,
      alternativas: alternativas.map((a) => ({
        ordem: a.ordem,
        texto: a.texto,
        correta: a.correta,
        justificativa: a.justificativa,
      })),
      // exposto como ORDEM (1-based) da alternativa marcada, nao o id (contrato).
      resposta_aluno: marcada ? marcada.ordem : null,
      acertou,
      resposta_esperada: null,
      texto_aluno: null,
      nota_manual: null,
      comentario_professor: null,
    };
  });
}

// ===========================================================================
// R2 item 10 · CORRECAO NA VISAO DO PROFESSOR.
// O professor DONO DA TURMA ve a prova corrigida de qualquer aluno dela, SEM restricao de
// prazo (a regra "nada antes do prazo" protege o ALUNO de ver o gabarito cedo; o professor
// e o autor da prova e ja ve o gabarito no preview desde o rascunho).
// 403 para professor que nao administra a turma da prova; 404 para tentativa inexistente.
// ===========================================================================
export type CorrecaoProfessor = {
  questoes: QuestaoCorrecao[];
  aluno: { id: number; nome: string; matricula: string };
  prova: { id: number; titulo: string; turma_id: number };
  tentativa: { id: number; status: StatusTentativa; nota: number | null; entregue_em: string | null };
};

export async function obterCorrecaoProfessor(
  professorId: number,
  tentativaId: number,
): Promise<CorrecaoProfessor> {
  const tentativa = await prisma.tentativa.findUnique({
    where: { id: tentativaId },
    include: {
      aluno: { include: { usuario: { select: { nome: true } } } },
      prova: { include: { turma: { select: { professor_id: true } } } },
    },
  });
  if (!tentativa) {
    throw new ErroTentativa("Tentativa nao encontrada", 404);
  }
  if (tentativa.prova.turma.professor_id !== professorId) {
    throw new ErroTentativa("Acesso restrito ao professor dono da turma", 403);
  }

  const questoes = await montarCorrecao(tentativa.id, tentativa.prova_id);

  return {
    questoes,
    aluno: {
      id: tentativa.aluno_id,
      nome: tentativa.aluno.usuario.nome,
      matricula: tentativa.aluno.matricula,
    },
    prova: {
      id: tentativa.prova.id,
      titulo: tentativa.prova.titulo,
      turma_id: tentativa.prova.turma_id,
    },
    tentativa: {
      id: tentativa.id,
      status: tentativa.status,
      nota: tentativa.nota != null ? Number(tentativa.nota) : null,
      entregue_em: tentativa.entregue_em ? tentativa.entregue_em.toISOString() : null,
    },
  };
}

// ===========================================================================
// R6 · FILA DE CORRECAO DAS DISCURSIVAS (professor dono da prova) · contrato v1.8.
// Uma pendencia por aluno x questao discursiva das tentativas ENTREGUES. Questao discursiva
// sem linha de resposta (entregue em branco) TAMBEM entra na fila: quem fecha a nota e o
// professor. Corrigir grava nota_manual + comentario + corrigida_em e recalcula a nota da
// tentativa no servidor (o client nunca manda nota de tentativa).
// ===========================================================================

export type ItemCorrecao = {
  tentativa_id: number;
  aluno_id: number;
  aluno_nome: string;
  questao_id: number;
  questao_ordem: number;
  enunciado: string;
  resposta_esperada: string | null;
  texto: string | null;
  nota_manual: number | null;
  comentario_professor: string | null;
  corrigida_em: string | null;
};

export type FilaCorrecao = {
  prova: { id: number; titulo: string; turma_id: number };
  correcoes: ItemCorrecao[];
  pendentes: number;
};

// Carrega a prova garantindo que quem pede e o professor dono da turma dela.
async function provaDoProfessor(professorId: number, provaId: number) {
  const prova = await prisma.prova.findUnique({
    where: { id: provaId },
    include: { turma: { select: { professor_id: true } } },
  });
  if (!prova) {
    throw new ErroTentativa("Prova nao encontrada", 404);
  }
  if (prova.turma.professor_id !== professorId) {
    throw new ErroTentativa("Acesso restrito ao professor dono da prova", 403);
  }
  return prova;
}

export async function listarCorrecoes(
  professorId: number,
  provaId: number,
): Promise<FilaCorrecao> {
  const prova = await provaDoProfessor(professorId, provaId);

  const discursivas = await prisma.provaQuestao.findMany({
    where: { prova_id: provaId, questao: { tipo: TipoQuestao.discursiva } },
    orderBy: { ordem: "asc" },
    include: { questao: { select: { id: true, enunciado: true, resposta_esperada: true } } },
  });

  const tentativas = await prisma.tentativa.findMany({
    where: { prova_id: provaId, status: StatusTentativa.entregue },
    include: { aluno: { include: { usuario: { select: { nome: true } } } } },
  });
  tentativas.sort((a, b) =>
    a.aluno.usuario.nome.localeCompare(b.aluno.usuario.nome, "pt-BR"),
  );

  const respostas =
    tentativas.length === 0 || discursivas.length === 0
      ? []
      : await prisma.resposta.findMany({
          where: {
            tentativa_id: { in: tentativas.map((t) => t.id) },
            questao_id: { in: discursivas.map((d) => d.questao.id) },
          },
        });
  const chave = (tentativaId: number, questaoId: number) => `${tentativaId}:${questaoId}`;
  const porChave = new Map(respostas.map((r) => [chave(r.tentativa_id, r.questao_id), r]));

  const correcoes: ItemCorrecao[] = [];
  for (const t of tentativas) {
    for (const d of discursivas) {
      const r = porChave.get(chave(t.id, d.questao.id));
      correcoes.push({
        tentativa_id: t.id,
        aluno_id: t.aluno_id,
        aluno_nome: t.aluno.usuario.nome,
        questao_id: d.questao.id,
        questao_ordem: d.ordem,
        enunciado: d.questao.enunciado,
        resposta_esperada: d.questao.resposta_esperada,
        texto: r?.texto ?? null,
        nota_manual: r?.nota_manual != null ? Number(r.nota_manual) : null,
        comentario_professor: r?.comentario_professor ?? null,
        corrigida_em: r?.corrigida_em ? r.corrigida_em.toISOString() : null,
      });
    }
  }

  return {
    prova: { id: prova.id, titulo: prova.titulo, turma_id: prova.turma_id },
    correcoes,
    pendentes: correcoes.filter((c) => c.nota_manual === null).length,
  };
}

// Contagem de pendencias por prova (badge do card e do dashboard), sem carregar a fila toda.
export async function contarCorrecoesPendentes(
  provaIds: number[],
): Promise<Map<number, number>> {
  const contagem = new Map<number, number>();
  if (provaIds.length === 0) return contagem;

  const discursivas = await prisma.provaQuestao.findMany({
    where: { prova_id: { in: provaIds }, questao: { tipo: TipoQuestao.discursiva } },
    select: { prova_id: true, questao_id: true },
  });
  if (discursivas.length === 0) return contagem;

  const tentativas = await prisma.tentativa.findMany({
    where: { prova_id: { in: provaIds }, status: StatusTentativa.entregue },
    select: { id: true, prova_id: true },
  });
  if (tentativas.length === 0) return contagem;

  const corrigidas = await prisma.resposta.findMany({
    where: {
      tentativa_id: { in: tentativas.map((t) => t.id) },
      questao_id: { in: discursivas.map((d) => d.questao_id) },
      nota_manual: { not: null },
    },
    select: { tentativa_id: true },
  });

  const provaPorTentativa = new Map(tentativas.map((t) => [t.id, t.prova_id]));
  const somar = (mapa: Map<number, number>, chave: number, quanto: number) =>
    mapa.set(chave, (mapa.get(chave) ?? 0) + quanto);

  const discursivasPorProva = new Map<number, number>();
  for (const d of discursivas) somar(discursivasPorProva, d.prova_id, 1);
  const entreguesPorProva = new Map<number, number>();
  for (const t of tentativas) somar(entreguesPorProva, t.prova_id, 1);
  const corrigidasPorProva = new Map<number, number>();
  for (const c of corrigidas) {
    const provaId = provaPorTentativa.get(c.tentativa_id);
    if (provaId !== undefined) somar(corrigidasPorProva, provaId, 1);
  }

  for (const provaId of provaIds) {
    const total =
      (discursivasPorProva.get(provaId) ?? 0) * (entreguesPorProva.get(provaId) ?? 0);
    const pendentes = total - (corrigidasPorProva.get(provaId) ?? 0);
    if (pendentes > 0) contagem.set(provaId, pendentes);
  }
  return contagem;
}

export type ResultadoCorrecao = {
  tentativa_id: number;
  questao_id: number;
  nota_manual: number;
  comentario_professor: string | null;
  corrigida_em: string;
  // nota da tentativa depois do recalculo (null enquanto faltar corrigir alguma discursiva).
  nota_tentativa: number | null;
  pendentes: number; // pendencias restantes na prova inteira
};

export async function corrigirDiscursiva(
  professorId: number,
  tentativaId: number,
  questaoId: number,
  dados: { nota_manual: number; comentario?: string | null },
): Promise<ResultadoCorrecao> {
  const tentativa = await prisma.tentativa.findUnique({ where: { id: tentativaId } });
  if (!tentativa) {
    throw new ErroTentativa("Tentativa nao encontrada", 404);
  }
  const prova = await provaDoProfessor(professorId, tentativa.prova_id);

  if (tentativa.status !== StatusTentativa.entregue) {
    throw new ErroTentativa("A tentativa ainda nao foi entregue", 409);
  }

  const naProva = await prisma.provaQuestao.findUnique({
    where: { prova_id_questao_id: { prova_id: prova.id, questao_id: questaoId } },
    include: { questao: { select: { tipo: true } } },
  });
  if (!naProva) {
    throw new ErroTentativa("Questao nao pertence a esta prova", 404);
  }
  if (naProva.questao.tipo !== TipoQuestao.discursiva) {
    throw new ErroTentativa("So questao discursiva tem correcao manual", 422);
  }

  const comentario =
    dados.comentario == null || dados.comentario.trim() === "" ? null : dados.comentario.trim();
  const nota = new Prisma.Decimal(dados.nota_manual.toFixed(2));
  const corrigidaEm = new Date();

  await prisma.resposta.upsert({
    where: { tentativa_id_questao_id: { tentativa_id: tentativaId, questao_id: questaoId } },
    create: {
      tentativa_id: tentativaId,
      questao_id: questaoId,
      nota_manual: nota,
      comentario_professor: comentario,
      corrigida_em: corrigidaEm,
    },
    update: {
      nota_manual: nota,
      comentario_professor: comentario,
      corrigida_em: corrigidaEm,
    },
  });

  // autoridade do servidor: a nota da tentativa e sempre recalculada aqui.
  const notaTentativa = await recalcularNotaTentativa(tentativaId);
  const pendentes = (await contarCorrecoesPendentes([prova.id])).get(prova.id) ?? 0;

  return {
    tentativa_id: tentativaId,
    questao_id: questaoId,
    nota_manual: Number(nota),
    comentario_professor: comentario,
    corrigida_em: corrigidaEm.toISOString(),
    nota_tentativa: notaTentativa,
    pendentes,
  };
}
