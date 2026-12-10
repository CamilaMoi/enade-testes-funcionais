// =============================================================================
// DUBLE DE TESTE DA DEPENDENCIA EXTERNA · banco do CRUD do banco de questoes
// =============================================================================
// Diferenca para tests/unit/_duble-prisma.ts (que atende o importador): o CRUD le e escreve
// varias entidades encadeadas (turma -> materia -> curso, assunto, questao, alternativa), e
// varios testes precisam ver o EFEITO de uma escrita numa leitura seguinte. Por isso este
// duble nao devolve respostas soltas: e um FAKE, um repositorio em memoria com estado
// consistente, que implementa so as consultas que o service realmente faz.
//
// VOCABULARIO:
//   · FAKE  · implementacao de verdade, simplificada, do colaborador (este arquivo inteiro).
//             Diferente de um stub, ele mantem estado: excluir uma questao e depois lista-la
//             reflete a exclusao.
//   · MOCK  · o `registro` acumula as interacoes que importam (transacoes abertas, updates,
//             deletes), para os testes afirmarem sobre comportamento e nao so sobre retorno.
//
// A costura usada e a mesma do outro duble: substituir as propriedades do singleton `prisma`
// antes da chamada e repor os descritores originais depois. Nenhuma linha de producao muda.
import { prisma } from "@/lib/prisma";

export type AssuntoFake = { id: number; nome: string; curso_id: number };

export type AlternativaFake = {
  id: number;
  ordem: number;
  texto: string;
  justificativa: string;
  correta: boolean;
};

export type QuestaoFake = {
  id: number;
  assunto_id: number;
  enunciado: string;
  fonte: string | null;
  tipo: "multipla_escolha" | "discursiva";
  resposta_esperada: string | null;
  imagem_url: string | null;
  alternativas: AlternativaFake[];
  // contagens que o service usa nos guards de 409 (questao ja usada em prova).
  usos_em_provas: number;
  respostas: number;
};

export type CenarioCrud = {
  // cursos onde o professor administra ao menos uma turma (base de todo o escopo).
  cursosDoProfessor?: number[];
  assuntos?: AssuntoFake[];
  questoes?: QuestaoFake[];
};

export type RegistroCrud = {
  transacoes: number;
  updates: unknown[];
  deletes: unknown[];
  alternativasApagadas: unknown[];
  alternativasCriadas: unknown[];
};

const CHAVES = ["turma", "assunto", "questao", "alternativa", "$transaction"] as const;

// Monta uma questao de multipla escolha completa, com o que o caso quiser sobrescrever.
export function questaoFake(sobrescritas: Partial<QuestaoFake> = {}): QuestaoFake {
  const id = sobrescritas.id ?? 1;
  return {
    id,
    assunto_id: 10,
    enunciado: `Questao ${id}`,
    fonte: null,
    tipo: "multipla_escolha",
    resposta_esperada: null,
    imagem_url: null,
    alternativas: [1, 2, 3, 4].map((ordem) => ({
      id: id * 10 + ordem,
      ordem,
      texto: `alternativa ${ordem}`,
      justificativa: `justificativa ${ordem}`,
      correta: ordem === 2,
    })),
    usos_em_provas: 0,
    respostas: 0,
    ...sobrescritas,
  };
}

export function instalarDubleCrud(cenario: CenarioCrud = {}) {
  const cursos = cenario.cursosDoProfessor ?? [1];
  const assuntos = (cenario.assuntos ?? [{ id: 10, nome: "Algoritmos", curso_id: 1 }]).slice();
  const questoes = (cenario.questoes ?? []).map((q) => ({
    ...q,
    alternativas: q.alternativas.map((a) => ({ ...a })),
  }));

  const registro: RegistroCrud = {
    transacoes: 0,
    updates: [],
    deletes: [],
    alternativasApagadas: [],
    alternativasCriadas: [],
  };

  let proximoId = 9000;

  const acharAssunto = (id: number) => assuntos.find((a) => a.id === id) ?? null;

  // Traduz o `where` que listarQuestoes monta para um filtro sobre o array em memoria.
  // So as formas que o service usa de fato sao suportadas; qualquer outra e ignorada de
  // proposito, para o fake nao virar um clone do Prisma.
  const filtrar = (where: {
    assunto?: { id?: number; curso_id?: { in: number[] } };
    enunciado?: { contains: string; mode?: string };
  }) =>
    questoes.filter((q) => {
      const assunto = acharAssunto(q.assunto_id);
      if (!assunto) return false;
      if (where.assunto?.id !== undefined && assunto.id !== where.assunto.id) return false;
      if (where.assunto?.curso_id && !where.assunto.curso_id.in.includes(assunto.curso_id)) {
        return false;
      }
      if (where.enunciado) {
        const alvo = where.enunciado.contains.toLowerCase();
        if (!q.enunciado.toLowerCase().includes(alvo)) return false;
      }
      return true;
    });

  // Monta o registro no formato que o service espera receber do Prisma (com include).
  const comInclude = (q: QuestaoFake) => ({
    ...q,
    assunto: acharAssunto(q.assunto_id),
    alternativas: q.alternativas.slice().sort((a, b) => a.ordem - b.ordem),
    _count: { prova_questoes: q.usos_em_provas, respostas: q.respostas },
  });

  const originais = CHAVES.map((chave) => ({
    chave,
    descritor: Object.getOwnPropertyDescriptor(prisma, chave),
  }));
  const alvo = prisma as unknown as Record<string, unknown>;

  // FAKE · turma.findMany alimenta cursosDoProfessor.
  alvo.turma = {
    findMany: async () => cursos.map((curso_id) => ({ materia: { curso_id } })),
    findFirst: async () => (cursos.length > 0 ? { id: 99 } : null),
  };

  // FAKE · assunto.
  alvo.assunto = {
    findUnique: async (args: { where: { id: number } }) => acharAssunto(args.where.id),
    findMany: async (args: { where?: { curso_id?: number | { in: number[] } } }) => {
      const filtro = args.where?.curso_id;
      const lista = assuntos.filter((a) => {
        if (filtro === undefined) return true;
        if (typeof filtro === "number") return a.curso_id === filtro;
        return filtro.in.includes(a.curso_id);
      });
      return lista
        .slice()
        .sort((a, b) => a.nome.localeCompare(b.nome))
        .map((a) => ({
          ...a,
          _count: { questoes: questoes.filter((q) => q.assunto_id === a.id).length },
        }));
    },
  };

  // FAKE · questao (com MOCK de update e delete no `registro`).
  alvo.questao = {
    findUnique: async (args: { where: { id: number } }) => {
      const q = questoes.find((x) => x.id === args.where.id);
      return q ? comInclude(q) : null;
    },
    findMany: async (args: {
      where?: Parameters<typeof filtrar>[0];
      select?: Record<string, boolean>;
      skip?: number;
      take?: number;
    }) => {
      const achadas = filtrar(args.where ?? {}).slice().sort((a, b) => b.id - a.id);
      const pagina = achadas.slice(args.skip ?? 0, (args.skip ?? 0) + (args.take ?? achadas.length));
      // quando o service pede `select`, devolve so o que foi pedido (criarVersaoQuestao usa
      // select: { enunciado: true }).
      if (args.select) return pagina.map((q) => ({ enunciado: q.enunciado, id: q.id }));
      return pagina.map(comInclude);
    },
    count: async (args: { where?: Parameters<typeof filtrar>[0] }) =>
      filtrar(args.where ?? {}).length,
    create: async (args: { data: Record<string, unknown> }) => {
      const dados = args.data;
      const aninhadas = dados.alternativas as
        | { create?: Array<Omit<AlternativaFake, "id">> }
        | undefined;
      const id = proximoId++;
      questoes.push({
        id,
        assunto_id: dados.assunto_id as number,
        enunciado: dados.enunciado as string,
        fonte: (dados.fonte ?? null) as string | null,
        tipo: String(dados.tipo) as QuestaoFake["tipo"],
        resposta_esperada: (dados.resposta_esperada ?? null) as string | null,
        imagem_url: null,
        alternativas: (aninhadas?.create ?? []).map((a, i) => ({ ...a, id: id * 10 + i + 1 })),
        usos_em_provas: 0,
        respostas: 0,
      });
      return { id };
    },
    update: async (args: { where: { id: number }; data: Record<string, unknown> }) => {
      registro.updates.push(args);
      const q = questoes.find((x) => x.id === args.where.id);
      if (q) Object.assign(q, args.data);
      return { id: args.where.id };
    },
    delete: async (args: { where: { id: number } }) => {
      registro.deletes.push(args);
      const i = questoes.findIndex((x) => x.id === args.where.id);
      if (i >= 0) questoes.splice(i, 1);
      return { id: args.where.id };
    },
  };

  alvo.alternativa = {
    deleteMany: async (args: { where: { questao_id: number } }) => {
      registro.alternativasApagadas.push(args);
      const q = questoes.find((x) => x.id === args.where.questao_id);
      if (q) q.alternativas = [];
      return { count: 0 };
    },
    createMany: async (args: { data: Array<Omit<AlternativaFake, "id"> & { questao_id: number }> }) => {
      registro.alternativasCriadas.push(args);
      for (const a of args.data) {
        const q = questoes.find((x) => x.id === a.questao_id);
        if (q) q.alternativas.push({ ...a, id: proximoId++ });
      }
      return { count: args.data.length };
    },
  };

  // MOCK · a transacao apenas executa o callback com o proprio conjunto de fakes e conta.
  alvo.$transaction = async (fn: (tx: unknown) => Promise<unknown>) => {
    registro.transacoes += 1;
    return fn({ questao: alvo.questao, alternativa: alvo.alternativa });
  };

  return {
    registro,
    // acesso ao estado do fake, para o teste inspecionar o efeito das escritas.
    questoes,
    restaurar: () => {
      for (const { chave, descritor } of originais) {
        if (descritor) Object.defineProperty(prisma, chave, descritor);
        else delete alvo[chave];
      }
    },
  };
}
