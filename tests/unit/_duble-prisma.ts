// =============================================================================
// DUBLE DE TESTE DA DEPENDENCIA EXTERNA · PrismaClient (banco Postgres)
// =============================================================================
// Por que existe: importarCSV e regra de negocio pura em tudo, MENOS em quatro pontos, onde
// ela fala com o banco atraves do singleton exportado por src/lib/prisma.ts. Chamar o banco
// de verdade transformaria o teste de unidade em teste de integracao: lento, dependente de
// um Postgres no ar, e nao deterministico (o resultado passaria a depender do que ja esta
// gravado). O duble substitui essa dependencia externa por uma implementacao controlada.
//
// VOCABULARIO (a distincao vale para a leitura dos testes):
//   · STUB    · devolve resposta pronta, existe so para o codigo sob teste conseguir andar.
//               Nao se verifica nada sobre ele. Aqui sao stubs: assunto.findUnique,
//               turma.findFirst e questao.findMany, que apenas alimentam o cenario.
//   · MOCK    · alem de responder, REGISTRA como foi chamado, e o teste faz asserção sobre
//               essa interacao (foi chamado? com quais argumentos? quantas vezes?).
//               Aqui sao mocks: $transaction e o questao.create de dentro dela, porque o
//               contrato que importa e "gravou exatamente estas questoes, numa transacao so".
//   · SPY     · caso particular de mock que so observa. O contador `registro.transacoes` faz
//               esse papel sobre $transaction.
//
// COMO A SUBSTITUICAO E FEITA (sem biblioteca e sem tocar no codigo de producao):
// questoes.ts importa o OBJETO `prisma` e le as propriedades no momento da chamada
// (`prisma.assunto.findUnique(...)`), nunca desestrutura. Isso deixa uma costura natural:
// trocar as propriedades do objeto compartilhado antes de chamar a funcao sob teste faz o
// codigo de producao conversar com o duble, sem uma linha alterada em questoes.ts e sem
// injecao de dependencia artificial.
//
// INDEPENDENCIA DOS TESTES: instalarDublePrisma devolve `restaurar()`, que repoe os
// descritores originais do singleton. Todo teste chama restaurar() no proprio encerramento,
// entao nenhum teste enxerga o duble de outro nem depende da ordem de execucao. O runner
// ainda roda cada ARQUIVO de teste em um processo separado, o que da uma segunda barreira.
import { prisma } from "@/lib/prisma";

// ---------------------------------------------------------------------------
// Formato dos dados que o duble devolve e registra.
// ---------------------------------------------------------------------------
export type AssuntoDoBanco = { id: number; curso_id: number; nome?: string };
export type QuestaoDoBanco = { id: number; enunciado: string };

export type AlternativaCriada = {
  ordem: number;
  texto: string;
  justificativa: string;
  correta: boolean;
};

export type QuestaoCriada = {
  assunto_id: number;
  enunciado: string;
  tipo: string;
  fonte: string | null;
  resposta_esperada: string | null;
  alternativas: AlternativaCriada[];
};

// Cenario do banco para um teste. Tudo opcional: o default e o caminho feliz (assunto existe,
// professor tem turma no curso, banco sem nenhuma questao).
export type CenarioBanco = {
  assunto?: AssuntoDoBanco | null;
  turmaDoProfessor?: { id: number } | null;
  questoesExistentes?: QuestaoDoBanco[];
};

// Tudo que o duble observou. E sobre este objeto que os testes de mock fazem asserção.
export type RegistroDeChamadas = {
  assuntoFindUnique: unknown[];
  turmaFindFirst: unknown[];
  questaoFindMany: unknown[];
  // spy: quantas transacoes foram abertas (o contrato pede UMA para o arquivo inteiro).
  transacoes: number;
  // mock: cada questao efetivamente gravada, na ordem.
  criadas: QuestaoCriada[];
  // mock: updates fora da transacao (ligacao da imagem a questao ja criada).
  updates: unknown[];
};

// Chaves do singleton que o duble substitui.
const CHAVES = ["assunto", "turma", "questao", "$transaction"] as const;

export type DubleInstalado = {
  registro: RegistroDeChamadas;
  restaurar: () => void;
};

export function instalarDublePrisma(cenario: CenarioBanco = {}): DubleInstalado {
  const assunto =
    cenario.assunto === undefined ? { id: 10, curso_id: 1, nome: "Algoritmos" } : cenario.assunto;
  const turmaDoProfessor =
    cenario.turmaDoProfessor === undefined ? { id: 99 } : cenario.turmaDoProfessor;
  const questoesExistentes = cenario.questoesExistentes ?? [];

  const registro: RegistroDeChamadas = {
    assuntoFindUnique: [],
    turmaFindFirst: [],
    questaoFindMany: [],
    transacoes: 0,
    criadas: [],
    updates: [],
  };

  // ids previsiveis para as questoes criadas: o teste pode afirmar sobre eles sem adivinhar
  // sequence do Postgres.
  let proximoId = 1000;

  // Guarda os descritores originais para conseguir desfazer a substituicao por completo.
  const originais = CHAVES.map((chave) => ({
    chave,
    descritor: Object.getOwnPropertyDescriptor(prisma, chave),
  }));

  const alvo = prisma as unknown as Record<string, unknown>;

  // STUB · o assunto pedido. null simula "assunto nao existe" (deve virar 404).
  alvo.assunto = {
    findUnique: async (args: unknown) => {
      registro.assuntoFindUnique.push(args);
      return assunto;
    },
  };

  // STUB · autoridade do professor. null simula "nao administra turma nesse curso" (403).
  alvo.turma = {
    findFirst: async (args: unknown) => {
      registro.turmaFindFirst.push(args);
      return turmaDoProfessor;
    },
  };

  // STUB (findMany) + MOCK (update) · findMany alimenta o indice de duplicatas ja no banco;
  // update e a ligacao da imagem, verificada por interacao.
  alvo.questao = {
    findMany: async (args: unknown) => {
      registro.questaoFindMany.push(args);
      return questoesExistentes;
    },
    update: async (args: unknown) => {
      registro.updates.push(args);
      return { id: 0 };
    },
  };

  // MOCK · a transacao. Executa o callback com um `tx` que grava no registro em vez de no
  // banco, e conta quantas vezes foi aberta.
  alvo.$transaction = async (
    fn: (tx: {
      questao: { create: (args: { data: Record<string, unknown> }) => Promise<{ id: number }> };
    }) => Promise<unknown>,
  ) => {
    registro.transacoes += 1;
    const tx = {
      questao: {
        create: async (args: { data: Record<string, unknown> }) => {
          const dados = args.data;
          const aninhadas = dados.alternativas as { create?: AlternativaCriada[] } | undefined;
          registro.criadas.push({
            assunto_id: dados.assunto_id as number,
            enunciado: dados.enunciado as string,
            tipo: String(dados.tipo),
            fonte: (dados.fonte ?? null) as string | null,
            resposta_esperada: (dados.resposta_esperada ?? null) as string | null,
            alternativas: aninhadas?.create ?? [],
          });
          return { id: proximoId++ };
        },
      },
    };
    return fn(tx);
  };

  return {
    registro,
    restaurar: () => {
      for (const { chave, descritor } of originais) {
        if (descritor) {
          Object.defineProperty(prisma, chave, descritor);
        } else {
          delete alvo[chave];
        }
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Montagem de CSV para os testes do importador.
// Escrever o CSV campo a campo em cada teste esconderia a intencao do caso atras de uma
// parede de virgulas; estes ajudantes deixam visivel so o que o caso esta variando.
// ---------------------------------------------------------------------------
export const HEADER_MINIMO = [
  "enunciado",
  "alternativa_a",
  "alternativa_b",
  "alternativa_c",
  "alternativa_d",
  "correta",
  "justificativa_a",
  "justificativa_b",
  "justificativa_c",
  "justificativa_d",
] as const;

// Linha valida de multipla escolha, com os campos que o caso quiser sobrescrever.
export function linhaMultiplaEscolha(
  sobrescritas: Partial<Record<string, string>> = {},
): Record<string, string> {
  return {
    enunciado: "Qual estrutura atende fila de prioridade?",
    alternativa_a: "Lista",
    alternativa_b: "Heap",
    alternativa_c: "Pilha",
    alternativa_d: "Array",
    correta: "B",
    justificativa_a: "ineficiente",
    justificativa_b: "correta",
    justificativa_c: "LIFO",
    justificativa_d: "busca linear",
    ...sobrescritas,
  };
}

// Monta o texto CSV a partir do cabecalho e das linhas (objeto coluna -> valor).
// A busca do valor ignora a caixa do nome da coluna, para que um teste possa embaralhar e
// maiuscular o cabecalho sem precisar reescrever a linha de dados.
export function montarCSV(colunas: string[], linhas: Record<string, string>[]): string {
  const citar = (v: string) =>
    /[",\n\r;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  const valor = (linha: Record<string, string>, coluna: string) => {
    const chave = Object.keys(linha).find((k) => k.toLowerCase() === coluna.toLowerCase());
    return chave === undefined ? "" : linha[chave];
  };
  const corpo = linhas.map((l) => colunas.map((c) => citar(valor(l, c))).join(","));
  return [colunas.join(","), ...corpo].join("\n") + "\n";
}
