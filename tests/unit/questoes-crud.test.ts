// =============================================================================
// MODULO 2b · CRUD do banco de questoes (src/server/services/questoes.ts)
// =============================================================================
// Mesmo modulo do importador, outra familia de funcoes: listar, detalhar, criar, editar,
// excluir e versionar questao. A dependencia externa dublada continua sendo o banco, agora
// por um FAKE com estado (tests/unit/_duble-banco-crud.ts), porque varios casos precisam ver
// o efeito de uma escrita numa leitura seguinte.
//
// As duas regras estruturais que estes testes protegem:
//   1. ESCOPO · o professor so enxerga e mexe em questao de curso onde administra turma.
//      Violar isso e vazamento de dado entre cursos, nao bug de tela.
//   2. PRESERVACAO DE HISTORICO · questao ja usada em prova nao pode ser editada nem
//      excluida (409), porque isso mudaria retroativamente o gabarito de provas aplicadas.
//
// TECNICAS DE TESTE APLICADAS:
//   · Tabela de decisao · o guard do 409 depende de duas contagens independentes (usos em
//     prova e respostas de aluno); os casos cobrem as quatro combinacoes relevantes.
//   · Analise de valor limite · as fronteiras da paginacao (pagina 0, pagina alem da ultima,
//     exatamente o tamanho da pagina) e o limite de truncamento do enunciado na lista.
//   · Particionamento de equivalencia · questao de multipla escolha x discursiva em cada
//     operacao de escrita.
//   · Transicao de estados · o sufixo de versao (v2, v3) evolui conforme o assunto ja tem
//     clones; e o estado do repositorio muda entre chamadas encadeadas.
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  listarAssuntos,
  listarAssuntosDoProfessor,
  listarQuestoes,
  detalheQuestao,
  criarQuestao,
  editarQuestao,
  excluirQuestao,
  criarVersaoQuestao,
  ErroQuestao,
  QUESTOES_POR_PAGINA,
} from "@/server/services/questoes";
import {
  instalarDubleCrud,
  questaoFake,
  type CenarioCrud,
  type RegistroCrud,
  type QuestaoFake,
} from "./_duble-banco-crud";

const PROFESSOR = 7;

// Instala o fake, roda o corpo e SEMPRE restaura o singleton: independencia entre testes.
async function comBanco<T>(
  cenario: CenarioCrud,
  corpo: (ctx: { registro: RegistroCrud; questoes: QuestaoFake[] }) => Promise<T>,
): Promise<T> {
  const duble = instalarDubleCrud(cenario);
  try {
    return await corpo({ registro: duble.registro, questoes: duble.questoes });
  } finally {
    duble.restaurar();
  }
}

const ASSUNTOS_DOIS_CURSOS = [
  { id: 10, nome: "Algoritmos", curso_id: 1 },
  { id: 11, nome: "Banco de dados", curso_id: 1 },
  { id: 20, nome: "Direito civil", curso_id: 2 },
];

// -----------------------------------------------------------------------------
describe("listarAssuntos e listarAssuntosDoProfessor", () => {
  test("listarAssuntos devolve os assuntos do curso com a contagem de questoes", async () => {
    await comBanco(
      {
        assuntos: ASSUNTOS_DOIS_CURSOS,
        questoes: [questaoFake({ id: 1, assunto_id: 10 }), questaoFake({ id: 2, assunto_id: 10 })],
      },
      async () => {
        const lista = await listarAssuntos(1);
        assert.deepEqual(
          lista.map((a) => [a.nome, a.qtd_questoes]),
          [
            ["Algoritmos", 2],
            ["Banco de dados", 0],
          ],
        );
      },
    );
  });

  test("listarAssuntos nao vaza assunto de outro curso", async () => {
    await comBanco({ assuntos: ASSUNTOS_DOIS_CURSOS }, async () => {
      const lista = await listarAssuntos(2);
      assert.deepEqual(
        lista.map((a) => a.nome),
        ["Direito civil"],
      );
    });
  });

  test("listarAssuntosDoProfessor cobre TODOS os cursos onde ele tem turma", async () => {
    await comBanco(
      { cursosDoProfessor: [1, 2], assuntos: ASSUNTOS_DOIS_CURSOS },
      async () => {
        const lista = await listarAssuntosDoProfessor(PROFESSOR);
        assert.equal(lista.length, 3);
      },
    );
  });

  // VALOR LIMITE: professor sem nenhuma turma.
  test("valor limite: professor sem turma nenhuma recebe lista vazia, sem erro", async () => {
    await comBanco({ cursosDoProfessor: [], assuntos: ASSUNTOS_DOIS_CURSOS }, async () => {
      assert.deepEqual(await listarAssuntosDoProfessor(PROFESSOR), []);
    });
  });
});

// -----------------------------------------------------------------------------
describe("listarQuestoes · escopo, filtro e busca", () => {
  const CENARIO: CenarioCrud = {
    cursosDoProfessor: [1],
    assuntos: ASSUNTOS_DOIS_CURSOS,
    questoes: [
      questaoFake({ id: 1, assunto_id: 10, enunciado: "Heap binario e fila de prioridade" }),
      questaoFake({ id: 2, assunto_id: 11, enunciado: "Normalizacao ate a terceira forma" }),
      questaoFake({ id: 3, assunto_id: 20, enunciado: "Questao de outro curso" }),
    ],
  };

  test("lista so questoes dos cursos do professor", async () => {
    await comBanco(CENARIO, async () => {
      const r = await listarQuestoes(PROFESSOR, {});
      assert.equal(r.total, 2);
      assert.ok(!r.questoes.some((q) => q.id === 3), "questao de outro curso nao pode aparecer");
    });
  });

  test("ordena da mais nova para a mais antiga (id decrescente)", async () => {
    await comBanco(CENARIO, async () => {
      const r = await listarQuestoes(PROFESSOR, {});
      assert.deepEqual(
        r.questoes.map((q) => q.id),
        [2, 1],
      );
    });
  });

  test("filtro por assunto restringe a lista", async () => {
    await comBanco(CENARIO, async () => {
      const r = await listarQuestoes(PROFESSOR, { assunto_id: 11 });
      assert.deepEqual(
        r.questoes.map((q) => q.id),
        [2],
      );
    });
  });

  test("filtrar por assunto INEXISTENTE e 404, nao lista vazia", async () => {
    await comBanco(CENARIO, async () => {
      await assert.rejects(
        () => listarQuestoes(PROFESSOR, { assunto_id: 999 }),
        (e: unknown) => e instanceof ErroQuestao && e.status === 404,
      );
    });
  });

  test("filtrar por assunto de curso ALHEIO e 403, nao lista vazia", async () => {
    // a diferenca importa: lista vazia esconderia um erro de permissao como se fosse um
    // banco sem questao.
    await comBanco(CENARIO, async () => {
      await assert.rejects(
        () => listarQuestoes(PROFESSOR, { assunto_id: 20 }),
        (e: unknown) => e instanceof ErroQuestao && e.status === 403,
      );
    });
  });

  test("busca por texto e insensivel a caixa e casa por trecho", async () => {
    await comBanco(CENARIO, async () => {
      const r = await listarQuestoes(PROFESSOR, { busca: "HEAP" });
      assert.deepEqual(
        r.questoes.map((q) => q.id),
        [1],
      );
    });
  });

  test("busca so com espacos e tratada como busca vazia", async () => {
    await comBanco(CENARIO, async () => {
      assert.equal((await listarQuestoes(PROFESSOR, { busca: "   " })).total, 2);
    });
  });

  test("busca sem resultado devolve lista vazia com total zero", async () => {
    await comBanco(CENARIO, async () => {
      const r = await listarQuestoes(PROFESSOR, { busca: "termo que nao existe" });
      assert.equal(r.total, 0);
      assert.deepEqual(r.questoes, []);
    });
  });

  test("professor sem turma nenhuma recebe lista vazia paginada e coerente", async () => {
    await comBanco({ ...CENARIO, cursosDoProfessor: [] }, async () => {
      const r = await listarQuestoes(PROFESSOR, {});
      assert.deepEqual(r, {
        questoes: [],
        total: 0,
        pagina: 1,
        paginas: 1,
        por_pagina: QUESTOES_POR_PAGINA,
      });
    });
  });

  test("o item da lista traz assunto, tipo, uso em provas e se tem imagem", async () => {
    await comBanco(
      {
        assuntos: ASSUNTOS_DOIS_CURSOS,
        questoes: [
          questaoFake({ id: 1, assunto_id: 10, usos_em_provas: 3, imagem_url: "questoes/1.png" }),
        ],
      },
      async () => {
        const item = (await listarQuestoes(PROFESSOR, {})).questoes[0];
        assert.equal(item.assunto, "Algoritmos");
        assert.equal(item.tipo, "multipla_escolha");
        assert.equal(item.usada_em_provas, 3);
        assert.equal(item.tem_imagem, true);
        // o caminho no disco nunca vai para a UI.
        assert.ok(!Object.prototype.hasOwnProperty.call(item, "imagem_url"));
      },
    );
  });
});

describe("listarQuestoes · paginacao e truncamento", () => {
  const muitas = (quantidade: number) =>
    Array.from({ length: quantidade }, (_, i) => questaoFake({ id: i + 1, assunto_id: 10 }));

  // VALOR LIMITE: exatamente uma pagina cheia.
  test("valor limite: com exatamente uma pagina cheia ha 1 pagina", async () => {
    await comBanco({ questoes: muitas(QUESTOES_POR_PAGINA) }, async () => {
      const r = await listarQuestoes(PROFESSOR, {});
      assert.equal(r.paginas, 1);
      assert.equal(r.questoes.length, QUESTOES_POR_PAGINA);
    });
  });

  test("valor limite: uma questao a mais que a pagina cria a segunda pagina", async () => {
    await comBanco({ questoes: muitas(QUESTOES_POR_PAGINA + 1) }, async () => {
      const r = await listarQuestoes(PROFESSOR, { pagina: 2 });
      assert.equal(r.paginas, 2);
      assert.equal(r.pagina, 2);
      assert.equal(r.questoes.length, 1);
    });
  });

  test("valor limite: pagina 0 ou negativa e corrigida para 1", async () => {
    await comBanco({ questoes: muitas(5) }, async () => {
      assert.equal((await listarQuestoes(PROFESSOR, { pagina: 0 })).pagina, 1);
      assert.equal((await listarQuestoes(PROFESSOR, { pagina: -3 })).pagina, 1);
    });
  });

  test("valor limite: pagina alem da ultima cai na ultima (nao devolve tela vazia)", async () => {
    await comBanco({ questoes: muitas(5) }, async () => {
      const r = await listarQuestoes(PROFESSOR, { pagina: 99 });
      assert.equal(r.pagina, 1);
      assert.equal(r.questoes.length, 5);
    });
  });

  test("valor limite: banco vazio ainda reporta 1 pagina (nao zero)", async () => {
    await comBanco({ questoes: [] }, async () => {
      const r = await listarQuestoes(PROFESSOR, {});
      assert.equal(r.paginas, 1);
      assert.equal(r.total, 0);
    });
  });

  // VALOR LIMITE do truncamento: 180 caracteres.
  test("valor limite: enunciado de 180 caracteres NAO e truncado", async () => {
    const enunciado = "a".repeat(180);
    await comBanco({ questoes: [questaoFake({ id: 1, enunciado })] }, async () => {
      const item = (await listarQuestoes(PROFESSOR, {})).questoes[0];
      assert.equal(item.enunciado, enunciado);
      assert.ok(!item.enunciado.endsWith("..."));
    });
  });

  test("valor limite: enunciado de 181 caracteres e truncado com reticencias", async () => {
    await comBanco({ questoes: [questaoFake({ id: 1, enunciado: "a".repeat(181) })] }, async () => {
      const item = (await listarQuestoes(PROFESSOR, {})).questoes[0];
      assert.ok(item.enunciado.endsWith("..."));
      assert.equal(item.enunciado.length, 183);
    });
  });

  test("o truncamento nao deixa espaco solto antes das reticencias", async () => {
    const enunciado = "b".repeat(179) + " " + "c".repeat(50);
    await comBanco({ questoes: [questaoFake({ id: 1, enunciado })] }, async () => {
      const item = (await listarQuestoes(PROFESSOR, {})).questoes[0];
      assert.ok(!item.enunciado.includes(" ..."));
    });
  });

  test("o detalhe devolve o enunciado INTEIRO, mesmo truncado na lista", async () => {
    const enunciado = "d".repeat(400);
    await comBanco({ questoes: [questaoFake({ id: 1, enunciado })] }, async () => {
      assert.equal((await detalheQuestao(PROFESSOR, 1)).enunciado, enunciado);
    });
  });
});

// -----------------------------------------------------------------------------
describe("detalheQuestao", () => {
  test("devolve as alternativas com ordem, texto, justificativa e qual e a correta", async () => {
    await comBanco({ questoes: [questaoFake({ id: 1 })] }, async () => {
      const d = await detalheQuestao(PROFESSOR, 1);
      assert.deepEqual(
        d.alternativas.map((a) => a.ordem),
        [1, 2, 3, 4],
      );
      const corretas = d.alternativas.filter((a) => a.correta);
      assert.equal(corretas.length, 1);
      assert.equal(corretas[0].ordem, 2);
    });
  });

  test("questao discursiva vem sem alternativas e com a resposta esperada", async () => {
    await comBanco(
      {
        questoes: [
          questaoFake({
            id: 1,
            tipo: "discursiva",
            alternativas: [],
            resposta_esperada: "guia de correcao",
          }),
        ],
      },
      async () => {
        const d = await detalheQuestao(PROFESSOR, 1);
        assert.deepEqual(d.alternativas, []);
        assert.equal(d.resposta_esperada, "guia de correcao");
      },
    );
  });

  test("questao inexistente e 404", async () => {
    await comBanco({ questoes: [] }, async () => {
      await assert.rejects(
        () => detalheQuestao(PROFESSOR, 123),
        (e: unknown) => e instanceof ErroQuestao && e.status === 404,
      );
    });
  });

  test("questao de curso alheio e 403, nao 404 e nao o conteudo", async () => {
    await comBanco(
      {
        cursosDoProfessor: [1],
        assuntos: ASSUNTOS_DOIS_CURSOS,
        questoes: [questaoFake({ id: 1, assunto_id: 20 })],
      },
      async () => {
        await assert.rejects(
          () => detalheQuestao(PROFESSOR, 1),
          (e: unknown) => e instanceof ErroQuestao && e.status === 403,
        );
      },
    );
  });
});

// -----------------------------------------------------------------------------
describe("criarQuestao", () => {
  test("cria multipla escolha com a alternativa correta marcada pela ordem", async () => {
    await comBanco({ questoes: [] }, async () => {
      const d = await criarQuestao(PROFESSOR, {
        tipo: "multipla_escolha",
        assunto_id: 10,
        enunciado: "Nova questao manual",
        fonte: "ENADE 2022",
        correta: 3,
        alternativas: [1, 2, 3, 4].map((ordem) => ({
          ordem,
          texto: `t${ordem}`,
          justificativa: `j${ordem}`,
        })),
      });
      assert.equal(d.tipo, "multipla_escolha");
      assert.equal(d.fonte, "ENADE 2022");
      assert.deepEqual(
        d.alternativas.filter((a) => a.correta).map((a) => a.ordem),
        [3],
      );
    });
  });

  test("cria discursiva sem alternativas e com resposta esperada", async () => {
    await comBanco({ questoes: [] }, async () => {
      const d = await criarQuestao(PROFESSOR, {
        tipo: "discursiva",
        assunto_id: 10,
        enunciado: "Explique.",
        fonte: null,
        resposta_esperada: "Espera-se que ...",
      });
      assert.equal(d.tipo, "discursiva");
      assert.deepEqual(d.alternativas, []);
      assert.equal(d.resposta_esperada, "Espera-se que ...");
    });
  });

  test("assunto inexistente e 404", async () => {
    await comBanco({ questoes: [] }, async () => {
      await assert.rejects(
        () =>
          criarQuestao(PROFESSOR, {
            tipo: "discursiva",
            assunto_id: 999,
            enunciado: "x",
            fonte: null,
            resposta_esperada: "y",
          }),
        (e: unknown) => e instanceof ErroQuestao && e.status === 404,
      );
    });
  });

  test("assunto de curso alheio e 403", async () => {
    await comBanco({ cursosDoProfessor: [1], assuntos: ASSUNTOS_DOIS_CURSOS }, async () => {
      await assert.rejects(
        () =>
          criarQuestao(PROFESSOR, {
            tipo: "discursiva",
            assunto_id: 20,
            enunciado: "x",
            fonte: null,
            resposta_esperada: "y",
          }),
        (e: unknown) => e instanceof ErroQuestao && e.status === 403,
      );
    });
  });
});

// -----------------------------------------------------------------------------
// editarQuestao.
// TABELA DE DECISAO do guard de 409:
//   usos em prova | respostas de aluno | saida
//   --------------|--------------------|-------
//   0             | 0                  | edita
//   >0            | 0                  | 409
//   0             | >0                 | 409
//   >0            | >0                 | 409
// -----------------------------------------------------------------------------
describe("editarQuestao", () => {
  const alternativasNovas = [1, 2, 3, 4].map((ordem) => ({
    ordem,
    texto: `novo ${ordem}`,
    justificativa: `nova just ${ordem}`,
  }));

  test("questao livre: troca enunciado, fonte e alternativas numa transacao", async () => {
    await comBanco({ questoes: [questaoFake({ id: 1 })] }, async ({ registro }) => {
      const d = await editarQuestao(PROFESSOR, 1, {
        assunto_id: 10,
        enunciado: "Enunciado editado",
        fonte: "nova fonte",
        correta: 4,
        alternativas: alternativasNovas,
      });
      assert.equal(d.enunciado, "Enunciado editado");
      assert.equal(d.fonte, "nova fonte");
      assert.deepEqual(
        d.alternativas.filter((a) => a.correta).map((a) => a.ordem),
        [4],
      );
      assert.equal(registro.transacoes, 1);
      // as alternativas sao recriadas, nao atualizadas uma a uma.
      assert.equal(registro.alternativasApagadas.length, 1);
      assert.equal(registro.alternativasCriadas.length, 1);
    });
  });

  test("questao USADA em prova: 409 e nenhuma escrita", async () => {
    await comBanco(
      { questoes: [questaoFake({ id: 1, usos_em_provas: 2 })] },
      async ({ registro }) => {
        await assert.rejects(
          () =>
            editarQuestao(PROFESSOR, 1, {
              assunto_id: 10,
              enunciado: "tentativa",
              fonte: null,
              correta: 1,
              alternativas: alternativasNovas,
            }),
          (e: unknown) => e instanceof ErroQuestao && e.status === 409,
        );
        assert.equal(registro.transacoes, 0);
        assert.equal(registro.updates.length, 0);
      },
    );
  });

  test("a mensagem do 409 pluraliza a contagem de provas e sugere a saida", async () => {
    await comBanco({ questoes: [questaoFake({ id: 1, usos_em_provas: 1 })] }, async () => {
      try {
        await editarQuestao(PROFESSOR, 1, {
          assunto_id: 10,
          enunciado: "x",
          fonte: null,
          correta: 1,
          alternativas: alternativasNovas,
        });
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.match(e.message, /1 prova\b/);
        assert.match(e.message, /crie uma nova questão a partir dela/);
      }
    });
  });

  test("com RESPOSTAS de aluno mas sem uso em prova tambem e 409", async () => {
    // as duas contagens travam a edicao de forma independente.
    await comBanco({ questoes: [questaoFake({ id: 1, respostas: 5 })] }, async () => {
      await assert.rejects(
        () =>
          editarQuestao(PROFESSOR, 1, {
            assunto_id: 10,
            enunciado: "x",
            fonte: null,
            correta: 1,
            alternativas: alternativasNovas,
          }),
        (e: unknown) => e instanceof ErroQuestao && e.status === 409,
      );
    });
  });

  test("mover para assunto de curso alheio e 403", async () => {
    await comBanco(
      {
        cursosDoProfessor: [1],
        assuntos: ASSUNTOS_DOIS_CURSOS,
        questoes: [questaoFake({ id: 1, assunto_id: 10 })],
      },
      async () => {
        await assert.rejects(
          () =>
            editarQuestao(PROFESSOR, 1, {
              assunto_id: 20,
              enunciado: "x",
              fonte: null,
              correta: 1,
              alternativas: alternativasNovas,
            }),
          (e: unknown) => e instanceof ErroQuestao && e.status === 403,
        );
      },
    );
  });

  test("mover para assunto inexistente e 404", async () => {
    await comBanco({ questoes: [questaoFake({ id: 1 })] }, async () => {
      await assert.rejects(
        () =>
          editarQuestao(PROFESSOR, 1, {
            assunto_id: 999,
            enunciado: "x",
            fonte: null,
            correta: 1,
            alternativas: alternativasNovas,
          }),
        (e: unknown) => e instanceof ErroQuestao && e.status === 404,
      );
    });
  });

  // VALOR LIMITE: numero de alternativas.
  test("valor limite: multipla escolha com 3 alternativas e 400", async () => {
    await comBanco({ questoes: [questaoFake({ id: 1 })] }, async () => {
      await assert.rejects(
        () =>
          editarQuestao(PROFESSOR, 1, {
            assunto_id: 10,
            enunciado: "x",
            fonte: null,
            correta: 1,
            alternativas: alternativasNovas.slice(0, 3),
          }),
        (e: unknown) => e instanceof ErroQuestao && e.status === 400,
      );
    });
  });

  test("multipla escolha sem informar a correta e 400", async () => {
    await comBanco({ questoes: [questaoFake({ id: 1 })] }, async () => {
      await assert.rejects(
        () =>
          editarQuestao(PROFESSOR, 1, {
            assunto_id: 10,
            enunciado: "x",
            fonte: null,
            alternativas: alternativasNovas,
          }),
        (e: unknown) => e instanceof ErroQuestao && e.status === 400,
      );
    });
  });

  test("discursiva: edita a resposta esperada SEM abrir transacao de alternativas", async () => {
    await comBanco(
      {
        questoes: [
          questaoFake({ id: 1, tipo: "discursiva", alternativas: [], resposta_esperada: "antiga" }),
        ],
      },
      async ({ registro }) => {
        const d = await editarQuestao(PROFESSOR, 1, {
          assunto_id: 10,
          enunciado: "x",
          fonte: null,
          resposta_esperada: "  nova resposta  ",
        });
        // o valor e recortado antes de gravar.
        assert.equal(d.resposta_esperada, "nova resposta");
        assert.equal(registro.transacoes, 0, "discursiva nao mexe em alternativas");
      },
    );
  });

  test("discursiva com resposta esperada so de espacos e 400", async () => {
    await comBanco(
      { questoes: [questaoFake({ id: 1, tipo: "discursiva", alternativas: [] })] },
      async () => {
        await assert.rejects(
          () =>
            editarQuestao(PROFESSOR, 1, {
              assunto_id: 10,
              enunciado: "x",
              fonte: null,
              resposta_esperada: "   ",
            }),
          (e: unknown) => e instanceof ErroQuestao && e.status === 400,
        );
      },
    );
  });
});

// -----------------------------------------------------------------------------
describe("excluirQuestao", () => {
  test("questao livre: apaga a questao e as alternativas na mesma transacao", async () => {
    await comBanco({ questoes: [questaoFake({ id: 1 })] }, async ({ registro, questoes }) => {
      await excluirQuestao(PROFESSOR, 1);
      assert.equal(registro.transacoes, 1);
      assert.equal(registro.alternativasApagadas.length, 1);
      assert.equal(registro.deletes.length, 1);
      assert.equal(questoes.length, 0);
    });
  });

  test("questao usada em prova: 409 e a questao continua no banco", async () => {
    await comBanco(
      { questoes: [questaoFake({ id: 1, usos_em_provas: 4 })] },
      async ({ registro, questoes }) => {
        await assert.rejects(
          () => excluirQuestao(PROFESSOR, 1),
          (e: unknown) => e instanceof ErroQuestao && e.status === 409,
        );
        assert.equal(registro.deletes.length, 0);
        assert.equal(questoes.length, 1);
      },
    );
  });

  test("a mensagem do 409 de exclusao pluraliza provas", async () => {
    await comBanco({ questoes: [questaoFake({ id: 1, usos_em_provas: 4 })] }, async () => {
      try {
        await excluirQuestao(PROFESSOR, 1);
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.match(e.message, /4 provas/);
        assert.match(e.message, /excluída/);
      }
    });
  });

  test("questao com respostas de aluno tambem e 409", async () => {
    await comBanco({ questoes: [questaoFake({ id: 1, respostas: 1 })] }, async () => {
      await assert.rejects(
        () => excluirQuestao(PROFESSOR, 1),
        (e: unknown) => e instanceof ErroQuestao && e.status === 409,
      );
    });
  });

  test("questao de curso alheio e 403", async () => {
    await comBanco(
      {
        cursosDoProfessor: [1],
        assuntos: ASSUNTOS_DOIS_CURSOS,
        questoes: [questaoFake({ id: 1, assunto_id: 20 })],
      },
      async () => {
        await assert.rejects(
          () => excluirQuestao(PROFESSOR, 1),
          (e: unknown) => e instanceof ErroQuestao && e.status === 403,
        );
      },
    );
  });
});

// -----------------------------------------------------------------------------
// criarVersaoQuestao · o clone que destrava a questao presa em prova.
// TECNICA: transicao de estados sobre o sufixo de versao, que depende do que ja existe no
// assunto (o clone tem de escapar da regra de duplicata do import).
// -----------------------------------------------------------------------------
describe("criarVersaoQuestao", () => {
  test("clona conteudo e alternativas numa questao NOVA, sem tocar na original", async () => {
    await comBanco(
      { questoes: [questaoFake({ id: 1, fonte: "ENADE 2021", usos_em_provas: 3 })] },
      async ({ questoes }) => {
        const nova = await criarVersaoQuestao(PROFESSOR, 1);
        assert.notEqual(nova.id, 1);
        assert.equal(nova.fonte, "ENADE 2021");
        assert.equal(nova.usada_em_provas, 0, "a copia nasce livre para edicao");
        assert.deepEqual(
          nova.alternativas.map((a) => a.texto),
          ["alternativa 1", "alternativa 2", "alternativa 3", "alternativa 4"],
        );
        assert.deepEqual(
          nova.alternativas.filter((a) => a.correta).map((a) => a.ordem),
          [2],
        );
        // a original continua la, intacta.
        assert.ok(questoes.some((q) => q.id === 1 && q.usos_em_provas === 3));
      },
    );
  });

  test("o enunciado clonado ganha o sufixo (v2) para nao colidir com a regra de duplicata", async () => {
    await comBanco(
      { questoes: [questaoFake({ id: 1, enunciado: "Questao original" })] },
      async () => {
        const nova = await criarVersaoQuestao(PROFESSOR, 1);
        assert.equal(nova.enunciado, "Questao original (v2)");
      },
    );
  });

  // TRANSICAO DE ESTADOS: o sufixo avanca conforme as versoes ja existentes.
  test("clonar de novo avanca para (v3) em vez de empilhar (v2) (v2)", async () => {
    await comBanco(
      { questoes: [questaoFake({ id: 1, enunciado: "Questao original" })] },
      async () => {
        const v2 = await criarVersaoQuestao(PROFESSOR, 1);
        const v3 = await criarVersaoQuestao(PROFESSOR, v2.id);
        assert.equal(v2.enunciado, "Questao original (v2)");
        assert.equal(v3.enunciado, "Questao original (v3)");
      },
    );
  });

  test("clonar discursiva copia a resposta esperada e nao inventa alternativas", async () => {
    await comBanco(
      {
        questoes: [
          questaoFake({
            id: 1,
            tipo: "discursiva",
            alternativas: [],
            resposta_esperada: "guia de correcao",
          }),
        ],
      },
      async () => {
        const nova = await criarVersaoQuestao(PROFESSOR, 1);
        assert.equal(nova.tipo, "discursiva");
        assert.equal(nova.resposta_esperada, "guia de correcao");
        assert.deepEqual(nova.alternativas, []);
      },
    );
  });

  test("clonar questao de curso alheio e 403", async () => {
    await comBanco(
      {
        cursosDoProfessor: [1],
        assuntos: ASSUNTOS_DOIS_CURSOS,
        questoes: [questaoFake({ id: 1, assunto_id: 20 })],
      },
      async () => {
        await assert.rejects(
          () => criarVersaoQuestao(PROFESSOR, 1),
          (e: unknown) => e instanceof ErroQuestao && e.status === 403,
        );
      },
    );
  });
});
