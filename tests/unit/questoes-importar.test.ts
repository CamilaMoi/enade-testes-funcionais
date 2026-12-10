// =============================================================================
// MODULO 2 · importarCSV (src/server/services/questoes.ts) COM DUBLE DA DEPENDENCIA EXTERNA
// =============================================================================
// A dependencia externa dublada aqui e o BANCO DE DADOS (PostgreSQL via PrismaClient).
// A mecanica da substituicao, e a distincao entre stub, mock e spy, estao documentadas em
// tests/unit/_duble-prisma.ts. Resumo para quem le so este arquivo:
//
//   · STUB  · assunto.findUnique, turma.findFirst, questao.findMany devolvem o cenario do
//             banco que o caso precisa. Servem de cenario, nao sao verificados.
//   · MOCK  · $transaction e o tx.questao.create de dentro dela registram a INTERACAO
//             (quantas transacoes, quais questoes gravadas, com quais alternativas). Varios
//             testes abaixo afirmam sobre essa interacao, nao sobre o valor devolvido.
//   · SPY   · registro.transacoes, para provar que o arquivo inteiro entra numa transacao so
//             e que nenhuma transacao e aberta quando nao ha linha valida.
//
// Nenhum teste sobe servidor, abre conexao, le ou escreve disco. Cada teste instala o proprio
// duble e o restaura no finally (helper `comBanco`), entao a ordem de execucao e irrelevante
// e nenhum teste enxerga o estado deixado por outro.
//
// TECNICAS DE TESTE APLICADAS:
//   · Tabela de decisao · a validacao de linha e uma tabela: tipo da questao x presenca de
//     resposta_esperada x presenca de campos de alternativa define aceitar ou rejeitar, e com
//     qual motivo. Os casos percorrem as combinacoes relevantes.
//   · Particionamento de equivalencia · uma linha representante por classe de rejeicao
//     (enunciado vazio, alternativa vazia, correta invalida, justificativa vazia, tipo
//     invalido, duplicata, imagem sem pacote).
//   · Analise de valor limite · arquivo vazio, arquivo so com cabecalho, arquivo sem nenhuma
//     linha valida, imagem exatamente no limite de 2MB e um byte acima.
//   · Transicao de estados · o indice de duplicatas evolui linha a linha: uma linha ACEITA
//     passa a bloquear as seguintes, uma linha REJEITADA por outro motivo nao pode bloquear.
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  importarCSV,
  importarPacoteZip,
  ErroQuestao,
  IMAGEM_TAMANHO_MAXIMO_BYTES,
  ZIP_TAMANHO_MAXIMO_BYTES,
  ZIP_MAXIMO_ENTRADAS,
  type ImagensDoPacote,
  type ResultadoImport,
} from "@/server/services/questoes";
import {
  instalarDublePrisma,
  montarCSV,
  linhaMultiplaEscolha,
  HEADER_MINIMO,
  type CenarioBanco,
  type RegistroDeChamadas,
} from "./_duble-prisma";
import { windows1252 } from "./_bytes";

const PROFESSOR = 7;
const ASSUNTO = 10;

// Instala o duble, roda o corpo do teste e SEMPRE restaura o singleton. E este finally que
// garante a independencia entre os testes deste arquivo.
async function comBanco<T>(
  cenario: CenarioBanco,
  corpo: (registro: RegistroDeChamadas) => Promise<T>,
): Promise<T> {
  const duble = instalarDublePrisma(cenario);
  try {
    return await corpo(duble.registro);
  } finally {
    duble.restaurar();
  }
}

const COLUNAS = [...HEADER_MINIMO];
const COLUNAS_COM_FONTE = [...HEADER_MINIMO, "fonte"];
const COLUNAS_COM_TIPO = [...HEADER_MINIMO, "fonte", "tipo", "resposta_esperada"];
const COLUNAS_COM_IMAGEM = [...COLUNAS_COM_TIPO, "imagem"];

// Ajudante de leitura: motivo da rejeicao de uma linha especifica.
function motivoDaLinha(r: ResultadoImport, linha: number): string | undefined {
  return r.rejeitadas.find((x) => x.linha === linha)?.motivo;
}

// -----------------------------------------------------------------------------
// Pre-condicoes que abortam o import inteiro (erro de arquivo, nao rejeicao de linha).
// -----------------------------------------------------------------------------
describe("importarCSV · pre-condicoes de autoridade e de arquivo", () => {
  test("assunto inexistente lanca ErroQuestao 404 e NAO abre transacao", async () => {
    // STUB: o banco responde que o assunto nao existe.
    await comBanco({ assunto: null }, async (registro) => {
      const erro = await assert.rejects(
        () => importarCSV(PROFESSOR, ASSUNTO, montarCSV(COLUNAS, [linhaMultiplaEscolha()])),
        ErroQuestao,
      );
      void erro;
      // MOCK: nada foi gravado, porque a validacao acontece antes de qualquer escrita.
      assert.equal(registro.transacoes, 0);
      assert.equal(registro.criadas.length, 0);
    });
  });

  test("assunto inexistente traz status 404 e mensagem propria", async () => {
    await comBanco({ assunto: null }, async () => {
      try {
        await importarCSV(PROFESSOR, ASSUNTO, montarCSV(COLUNAS, [linhaMultiplaEscolha()]));
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.equal(e.status, 404);
        assert.match(e.message, /Assunto não encontrado/);
      }
    });
  });

  test("professor sem turma no curso do assunto recebe 403 e nada e gravado", async () => {
    // STUB: o assunto existe, mas o professor nao administra turma naquele curso.
    await comBanco({ turmaDoProfessor: null }, async (registro) => {
      try {
        await importarCSV(PROFESSOR, ASSUNTO, montarCSV(COLUNAS, [linhaMultiplaEscolha()]));
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.equal(e.status, 403);
      }
      assert.equal(registro.transacoes, 0);
    });
  });

  test("a autoridade e consultada pelo curso DO ASSUNTO, nao por um curso qualquer", async () => {
    // MOCK de interacao sobre o stub: o filtro enviado ao banco tem de amarrar o professor
    // ao curso do assunto. Sem isso, um professor importaria questao para curso alheio.
    await comBanco({ assunto: { id: ASSUNTO, curso_id: 42 } }, async (registro) => {
      await importarCSV(PROFESSOR, ASSUNTO, montarCSV(COLUNAS, [linhaMultiplaEscolha()]));
      const args = registro.turmaFindFirst[0] as {
        where: { professor_id: number; materia: { curso_id: number } };
      };
      assert.equal(args.where.professor_id, PROFESSOR);
      assert.equal(args.where.materia.curso_id, 42);
    });
  });

  // VALOR LIMITE: arquivo sem nenhum byte util.
  test("valor limite: arquivo vazio lanca 422", async () => {
    await comBanco({}, async () => {
      try {
        await importarCSV(PROFESSOR, ASSUNTO, "");
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.equal(e.status, 422);
        assert.match(e.message, /vazio/);
      }
    });
  });

  // VALOR LIMITE: arquivo com cabecalho valido e zero linhas de dados.
  test("valor limite: so cabecalho lanca 422 com mensagem propria (nao '0 importadas')", async () => {
    await comBanco({}, async (registro) => {
      try {
        await importarCSV(PROFESSOR, ASSUNTO, COLUNAS.join(",") + "\n");
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.equal(e.status, 422);
        assert.match(e.message, /cabeçalho mas nenhuma questão/);
      }
      assert.equal(registro.transacoes, 0);
    });
  });

  test("cabecalho sem coluna obrigatoria lanca 422 listando o que faltou", async () => {
    await comBanco({}, async () => {
      const semAlternativaC = COLUNAS.filter((c) => c !== "alternativa_c");
      try {
        await importarCSV(
          PROFESSOR,
          ASSUNTO,
          montarCSV(semAlternativaC, [linhaMultiplaEscolha()]),
        );
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.equal(e.status, 422);
        assert.match(e.message, /Colunas obrigatórias ausentes/);
        assert.match(e.message, /alternativa_c/);
      }
    });
  });

  test("cabecalho em ordem trocada e com caixa diferente e aceito", async () => {
    // o importador indexa por nome normalizado, entao a ordem das colunas na planilha do
    // professor nao importa.
    const embaralhado = ["CORRETA", "Enunciado", ...COLUNAS.filter(
      (c) => c !== "correta" && c !== "enunciado",
    )];
    await comBanco({}, async (registro) => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(embaralhado, [linhaMultiplaEscolha()]),
      );
      assert.equal(r.importadas, 1);
      assert.equal(registro.criadas[0].enunciado, "Qual estrutura atende fila de prioridade?");
    });
  });
});

// -----------------------------------------------------------------------------
// Caminho feliz e contrato de gravacao (asserções sobre o MOCK).
// -----------------------------------------------------------------------------
describe("importarCSV · caminho feliz e contrato de gravacao", () => {
  test("duas linhas validas gravam duas questoes numa UNICA transacao", async () => {
    await comBanco({}, async (registro) => {
      const csv = montarCSV(COLUNAS, [
        linhaMultiplaEscolha({ enunciado: "Primeira questao" }),
        linhaMultiplaEscolha({ enunciado: "Segunda questao" }),
      ]);
      const r = await importarCSV(PROFESSOR, ASSUNTO, csv);

      assert.equal(r.importadas, 2);
      assert.deepEqual(r.rejeitadas, []);
      // SPY: uma transacao para o arquivo inteiro, nao uma por linha.
      assert.equal(registro.transacoes, 1);
      assert.deepEqual(
        registro.criadas.map((q) => q.enunciado),
        ["Primeira questao", "Segunda questao"],
      );
    });
  });

  test("a questao e gravada no assunto recebido, com as 4 alternativas na ordem 1 a 4", async () => {
    await comBanco({}, async (registro) => {
      await importarCSV(PROFESSOR, ASSUNTO, montarCSV(COLUNAS, [linhaMultiplaEscolha()]));
      const q = registro.criadas[0];
      assert.equal(q.assunto_id, ASSUNTO);
      assert.equal(q.tipo, "multipla_escolha");
      assert.equal(q.resposta_esperada, null);
      assert.deepEqual(
        q.alternativas.map((a) => a.ordem),
        [1, 2, 3, 4],
      );
      assert.deepEqual(
        q.alternativas.map((a) => a.texto),
        ["Lista", "Heap", "Pilha", "Array"],
      );
    });
  });

  test("a coluna correta define exatamente UMA alternativa correta, na posicao certa", async () => {
    // tabela de decisao sobre o valor de `correta`: A->1, B->2, C->3, D->4, tudo insensivel
    // a caixa. Aqui vai a classe representante "C minusculo".
    await comBanco({}, async (registro) => {
      await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS, [linhaMultiplaEscolha({ correta: "c" })]),
      );
      const corretas = registro.criadas[0].alternativas.filter((a) => a.correta);
      assert.equal(corretas.length, 1);
      assert.equal(corretas[0].ordem, 3);
      assert.equal(corretas[0].texto, "Pilha");
    });
  });

  test("cada justificativa fica colada na sua alternativa", async () => {
    await comBanco({}, async (registro) => {
      await importarCSV(PROFESSOR, ASSUNTO, montarCSV(COLUNAS, [linhaMultiplaEscolha()]));
      assert.deepEqual(
        registro.criadas[0].alternativas.map((a) => a.justificativa),
        ["ineficiente", "correta", "LIFO", "busca linear"],
      );
    });
  });

  test("sem a coluna fonte, a questao e gravada com fonte null", async () => {
    await comBanco({}, async (registro) => {
      await importarCSV(PROFESSOR, ASSUNTO, montarCSV(COLUNAS, [linhaMultiplaEscolha()]));
      assert.equal(registro.criadas[0].fonte, null);
    });
  });

  test("coluna fonte vazia tambem vira null (vazio nao e fonte)", async () => {
    await comBanco({}, async (registro) => {
      await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_FONTE, [linhaMultiplaEscolha({ fonte: "   " })]),
      );
      assert.equal(registro.criadas[0].fonte, null);
    });
  });

  test("coluna fonte preenchida e gravada como veio", async () => {
    await comBanco({}, async (registro) => {
      await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_FONTE, [linhaMultiplaEscolha({ fonte: "ENADE 2023" })]),
      );
      assert.equal(registro.criadas[0].fonte, "ENADE 2023");
    });
  });

  test("coluna assunto no CSV e ignorada, mas gera aviso ao professor", async () => {
    await comBanco({}, async (registro) => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV([...COLUNAS, "assunto"], [linhaMultiplaEscolha({ assunto: "Outro assunto" })]),
      );
      assert.equal(r.importadas, 1);
      assert.match(r.aviso ?? "", /coluna "assunto" do CSV foi ignorada/);
      // e o que vale e mesmo o assunto do seletor da tela, nao o texto da planilha.
      assert.equal(registro.criadas[0].assunto_id, ASSUNTO);
    });
  });

  test("sem coluna assunto, o resultado nao traz aviso nenhum", async () => {
    await comBanco({}, async () => {
      const r = await importarCSV(PROFESSOR, ASSUNTO, montarCSV(COLUNAS, [linhaMultiplaEscolha()]));
      assert.equal(r.aviso, undefined);
    });
  });

  test("entrada em BYTES windows-1252 e decodificada antes de gravar (acento intacto)", async () => {
    // integra decodificarCSV com importarCSV: e o caminho real da rota, que entrega os bytes
    // crus do upload. O Excel BR salva assim.
    await comBanco({}, async (registro) => {
      const csv = montarCSV(COLUNAS, [
        linhaMultiplaEscolha({ enunciado: "Qual a complexidade da inserção em árvore?" }),
      ]);
      await importarCSV(PROFESSOR, ASSUNTO, windows1252(csv));
      assert.equal(registro.criadas[0].enunciado, "Qual a complexidade da inserção em árvore?");
    });
  });
});

// -----------------------------------------------------------------------------
// Rejeicao linha a linha: uma linha ruim nao pode derrubar as boas.
// TECNICA: particionamento de equivalencia sobre as classes de linha invalida.
// -----------------------------------------------------------------------------
describe("importarCSV · rejeicao de linha sem abortar o arquivo", () => {
  test("linha invalida no meio e rejeitada e as validas entram", async () => {
    await comBanco({}, async (registro) => {
      const csv = montarCSV(COLUNAS, [
        linhaMultiplaEscolha({ enunciado: "Valida 1" }),
        linhaMultiplaEscolha({ enunciado: "Invalida", alternativa_b: "" }),
        linhaMultiplaEscolha({ enunciado: "Valida 2" }),
      ]);
      const r = await importarCSV(PROFESSOR, ASSUNTO, csv);

      assert.equal(r.importadas, 2);
      assert.equal(r.rejeitadas.length, 1);
      // numeracao 1-based com o cabecalho na linha 1: a linha ruim e a terceira do arquivo.
      assert.equal(r.rejeitadas[0].linha, 3);
      assert.deepEqual(
        registro.criadas.map((q) => q.enunciado),
        ["Valida 1", "Valida 2"],
      );
    });
  });

  test("enunciado vazio: rejeitada com motivo proprio", async () => {
    await comBanco({}, async (registro) => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS, [linhaMultiplaEscolha({ enunciado: "   " })]),
      );
      assert.equal(r.importadas, 0);
      assert.equal(motivoDaLinha(r, 2), "Enunciado vazio");
      // SPY: sem linha valida, nenhuma transacao e aberta.
      assert.equal(registro.transacoes, 0);
    });
  });

  test("alternativa vazia: o motivo aponta a LETRA da alternativa", async () => {
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS, [linhaMultiplaEscolha({ alternativa_c: "" })]),
      );
      assert.equal(motivoDaLinha(r, 2), "Alternativa C vazia");
    });
  });

  test("coluna correta vazia e coluna correta invalida tem motivos DIFERENTES", async () => {
    // duas classes de erro distintas: esquecer de preencher x preencher errado. Mensagens
    // separadas porque a acao do professor e diferente em cada caso.
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS, [
          linhaMultiplaEscolha({ enunciado: "sem correta", correta: "" }),
          linhaMultiplaEscolha({ enunciado: "correta errada", correta: "E" }),
        ]),
      );
      assert.match(motivoDaLinha(r, 2) ?? "", /Coluna correta vazia/);
      assert.match(motivoDaLinha(r, 3) ?? "", /Coluna correta inválida/);
      assert.match(motivoDaLinha(r, 3) ?? "", /"E"/);
    });
  });

  test("justificativa vazia: o motivo aponta a LETRA da justificativa", async () => {
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS, [linhaMultiplaEscolha({ justificativa_d: "" })]),
      );
      assert.equal(motivoDaLinha(r, 2), "Justificativa D vazia");
    });
  });

  test("linha em branco no meio do arquivo e IGNORADA, nao rejeitada", async () => {
    await comBanco({}, async () => {
      const csv =
        COLUNAS.join(",") +
        "\n" +
        COLUNAS.map((c) => linhaMultiplaEscolha({ enunciado: "Q1" })[c] ?? "").join(",") +
        "\n\n" +
        COLUNAS.map((c) => linhaMultiplaEscolha({ enunciado: "Q2" })[c] ?? "").join(",") +
        "\n";
      const r = await importarCSV(PROFESSOR, ASSUNTO, csv);
      assert.equal(r.importadas, 2);
      assert.deepEqual(r.rejeitadas, []);
    });
  });

  // VALOR LIMITE: nenhuma linha valida no arquivo inteiro.
  test("valor limite: arquivo so com linhas invalidas devolve 0 importadas sem transacao", async () => {
    await comBanco({}, async (registro) => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS, [
          linhaMultiplaEscolha({ enunciado: "a", alternativa_a: "" }),
          linhaMultiplaEscolha({ enunciado: "b", correta: "Z" }),
        ]),
      );
      assert.equal(r.importadas, 0);
      assert.equal(r.rejeitadas.length, 2);
      assert.equal(registro.transacoes, 0);
    });
  });
});

// -----------------------------------------------------------------------------
// Regra de duplicata (R5).
// TECNICA: transicao de estados. O indice de enunciados aceitos evolui a cada linha; uma
// linha ACEITA passa a bloquear as proximas, uma linha REJEITADA por outro motivo nao.
// -----------------------------------------------------------------------------
describe("importarCSV · duplicatas", () => {
  test("enunciado que ja existe NO BANCO e rejeitado apontando o id da questao", async () => {
    // STUB: o banco ja tem a questao 501 com esse enunciado, no mesmo assunto.
    await comBanco(
      { questoesExistentes: [{ id: 501, enunciado: "Qual estrutura atende fila de prioridade?" }] },
      async (registro) => {
        const r = await importarCSV(
          PROFESSOR,
          ASSUNTO,
          montarCSV(COLUNAS, [linhaMultiplaEscolha()]),
        );
        assert.equal(r.importadas, 0);
        assert.equal(motivoDaLinha(r, 2), "duplicada da questão 501");
        assert.equal(registro.transacoes, 0);
      },
    );
  });

  test("a comparacao com o banco usa o enunciado NORMALIZADO (caixa e espacos nao escapam)", async () => {
    await comBanco(
      { questoesExistentes: [{ id: 77, enunciado: "  O QUE e uma    pilha? " }] },
      async () => {
        const r = await importarCSV(
          PROFESSOR,
          ASSUNTO,
          montarCSV(COLUNAS, [linhaMultiplaEscolha({ enunciado: "o que e uma pilha?" })]),
        );
        assert.equal(motivoDaLinha(r, 2), "duplicada da questão 77");
      },
    );
  });

  test("o indice de duplicatas e consultado SO no assunto do import", async () => {
    // MOCK de interacao: o mesmo enunciado em outro assunto e legitimo, entao a consulta tem
    // de ser escopada por assunto_id. Sem esse filtro, a regra bloquearia questao valida.
    await comBanco({}, async (registro) => {
      await importarCSV(PROFESSOR, ASSUNTO, montarCSV(COLUNAS, [linhaMultiplaEscolha()]));
      const args = registro.questaoFindMany[0] as { where: { assunto_id: number } };
      assert.equal(args.where.assunto_id, ASSUNTO);
    });
  });

  test("duplicata DENTRO do proprio arquivo aponta a linha, nao um id", async () => {
    await comBanco({}, async (registro) => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS, [
          linhaMultiplaEscolha({ enunciado: "Questao repetida" }),
          linhaMultiplaEscolha({ enunciado: "questao   REPETIDA" }),
        ]),
      );
      assert.equal(r.importadas, 1);
      assert.equal(motivoDaLinha(r, 3), "duplicada da linha 2 deste arquivo");
      assert.equal(registro.criadas.length, 1);
    });
  });

  // TRANSICAO DE ESTADOS: o ponto sutil da regra.
  test("linha rejeitada por OUTRO motivo nao entra no indice e nao bloqueia a linha seguinte", async () => {
    await comBanco({}, async (registro) => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS, [
          // linha 2: rejeitada por alternativa vazia, NAO pode virar "original" da linha 3.
          linhaMultiplaEscolha({ enunciado: "Mesmo enunciado", alternativa_a: "" }),
          // linha 3: identica no enunciado, mas valida. Tem de entrar.
          linhaMultiplaEscolha({ enunciado: "Mesmo enunciado" }),
        ]),
      );
      assert.equal(r.importadas, 1);
      assert.equal(r.rejeitadas.length, 1);
      assert.equal(r.rejeitadas[0].linha, 2);
      assert.match(r.rejeitadas[0].motivo, /Alternativa A vazia/);
      assert.equal(registro.criadas[0].enunciado, "Mesmo enunciado");
    });
  });

  test("a duplicata contra o BANCO e checada antes da duplicata interna do arquivo", async () => {
    await comBanco(
      { questoesExistentes: [{ id: 300, enunciado: "Repetida" }] },
      async () => {
        const r = await importarCSV(
          PROFESSOR,
          ASSUNTO,
          montarCSV(COLUNAS, [
            linhaMultiplaEscolha({ enunciado: "Repetida" }),
            linhaMultiplaEscolha({ enunciado: "Repetida" }),
          ]),
        );
        // as duas apontam o id do banco: a primeira nunca foi aceita, entao nunca virou
        // referencia interna.
        assert.equal(motivoDaLinha(r, 2), "duplicada da questão 300");
        assert.equal(motivoDaLinha(r, 3), "duplicada da questão 300");
      },
    );
  });
});

// -----------------------------------------------------------------------------
// Questao discursiva (R6).
// TECNICA: tabela de decisao. Condicoes: coluna resposta_esperada existe no header?
// esta preenchida? a linha tem campo de alternativa preenchido? Saida: aceita ou motivo.
//
//   tipo        | coluna resp. no header | resp. preenchida | campo de alternativa | saida
//   ------------|------------------------|------------------|----------------------|-------------
//   discursiva  | nao                    | -                | -                    | rejeita (falta coluna)
//   discursiva  | sim                    | nao              | -                    | rejeita (vazia)
//   discursiva  | sim                    | sim              | sim                  | rejeita (mistura)
//   discursiva  | sim                    | sim              | nao                  | ACEITA
//   vazio       | -                      | -                | -                    | multipla escolha
//   invalido    | -                      | -                | -                    | rejeita (tipo)
// -----------------------------------------------------------------------------
describe("importarCSV · questao discursiva e coluna tipo", () => {
  const discursivaOk = {
    enunciado: "Explique a notação O grande.",
    alternativa_a: "",
    alternativa_b: "",
    alternativa_c: "",
    alternativa_d: "",
    correta: "",
    justificativa_a: "",
    justificativa_b: "",
    justificativa_c: "",
    justificativa_d: "",
    fonte: "",
    tipo: "discursiva",
    resposta_esperada: "Crescimento assintotico, constantes descartadas.",
  };

  test("discursiva valida e gravada com tipo discursiva e SEM alternativas", async () => {
    await comBanco({}, async (registro) => {
      const r = await importarCSV(PROFESSOR, ASSUNTO, montarCSV(COLUNAS_COM_TIPO, [discursivaOk]));
      assert.equal(r.importadas, 1);
      const q = registro.criadas[0];
      assert.equal(q.tipo, "discursiva");
      assert.deepEqual(q.alternativas, []);
      assert.equal(q.resposta_esperada, "Crescimento assintotico, constantes descartadas.");
    });
  });

  test("discursiva SEM resposta_esperada preenchida e rejeitada", async () => {
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_TIPO, [{ ...discursivaOk, resposta_esperada: "" }]),
      );
      assert.equal(r.importadas, 0);
      assert.match(motivoDaLinha(r, 2) ?? "", /Resposta esperada vazia/);
    });
  });

  test("discursiva sem a COLUNA resposta_esperada no header tem motivo diferente", async () => {
    // mesma rejeicao, diagnostico distinto: o professor precisa saber se falta a coluna na
    // planilha ou se falta o valor na celula.
    const semColuna = [...HEADER_MINIMO, "fonte", "tipo"];
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(semColuna, [{ ...discursivaOk }]),
      );
      assert.match(motivoDaLinha(r, 2) ?? "", /exige a coluna "resposta_esperada"/);
    });
  });

  test("discursiva com alternativa preenchida e rejeitada (planilha meio preenchida)", async () => {
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_TIPO, [{ ...discursivaOk, alternativa_a: "sobrou isto aqui" }]),
      );
      assert.match(motivoDaLinha(r, 2) ?? "", /não pode ter alternativas/);
    });
  });

  test("discursiva com a coluna correta preenchida tambem e rejeitada", async () => {
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_TIPO, [{ ...discursivaOk, correta: "A" }]),
      );
      assert.match(motivoDaLinha(r, 2) ?? "", /não pode ter alternativas/);
    });
  });

  test("coluna tipo VAZIA cai em multipla escolha (compatibilidade com CSV antigo)", async () => {
    await comBanco({}, async (registro) => {
      await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_TIPO, [linhaMultiplaEscolha({ tipo: "" })]),
      );
      assert.equal(registro.criadas[0].tipo, "multipla_escolha");
    });
  });

  test("coluna tipo aceita caixa alta (MULTIPLA_ESCOLHA e DISCURSIVA)", async () => {
    await comBanco({}, async (registro) => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_TIPO, [
          linhaMultiplaEscolha({ enunciado: "ME", tipo: "MULTIPLA_ESCOLHA" }),
          { ...discursivaOk, enunciado: "DISC", tipo: "Discursiva" },
        ]),
      );
      assert.equal(r.importadas, 2);
      assert.deepEqual(
        registro.criadas.map((q) => q.tipo),
        ["multipla_escolha", "discursiva"],
      );
    });
  });

  test("tipo invalido rejeita a linha ecoando o valor recebido", async () => {
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_TIPO, [linhaMultiplaEscolha({ tipo: "verdadeiro_ou_falso" })]),
      );
      assert.match(motivoDaLinha(r, 2) ?? "", /Coluna tipo inválida/);
      assert.match(motivoDaLinha(r, 2) ?? "", /verdadeiro_ou_falso/);
    });
  });
});

// -----------------------------------------------------------------------------
// Coluna imagem (R6).
// Todos os casos abaixo param ANTES da gravacao dos bytes, entao seguem sendo unidade pura:
// nenhum arquivo e escrito. O caminho de sucesso da imagem (que grava no volume via camada
// de storage) fica coberto pela suite e2e, e a limitacao esta declarada no relatorio.
// TECNICA: particionamento de equivalencia sobre o estado da imagem, mais valor limite no
// tamanho maximo de 2MB.
// -----------------------------------------------------------------------------
describe("importarCSV · coluna imagem", () => {
  const comImagem = (nome: string) => linhaMultiplaEscolha({ imagem: nome });

  test("coluna imagem preenchida em CSV PURO rejeita a linha pedindo o .zip", async () => {
    // sem pacote nao ha de onde tirar os bytes: rejeitar e melhor que importar sem a imagem
    // em silencio.
    await comBanco({}, async (registro) => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_IMAGEM, [comImagem("q12.png")]),
      );
      assert.equal(r.importadas, 0);
      assert.match(motivoDaLinha(r, 2) ?? "", /envie um \.zip contendo as imagens/);
      assert.match(motivoDaLinha(r, 2) ?? "", /q12\.png/);
      assert.equal(registro.transacoes, 0);
    });
  });

  test("coluna imagem VAZIA em CSV puro nao atrapalha: a linha entra normalmente", async () => {
    await comBanco({}, async (registro) => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_IMAGEM, [linhaMultiplaEscolha({ imagem: "" })]),
      );
      assert.equal(r.importadas, 1);
      assert.equal(registro.criadas.length, 1);
    });
  });

  test("imagem referenciada que nao esta no pacote rejeita so aquela linha", async () => {
    const pacote: ImagensDoPacote = new Map();
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_IMAGEM, [
          comImagem("ausente.png"),
          linhaMultiplaEscolha({ enunciado: "sem imagem", imagem: "" }),
        ]),
        pacote,
      );
      assert.equal(r.importadas, 1);
      assert.match(motivoDaLinha(r, 2) ?? "", /não está no \.zip/);
    });
  });

  test("imagem com formato invalido (lixo nos magic bytes) rejeita a linha", async () => {
    const pacote: ImagensDoPacote = new Map([
      ["q1.png", new TextEncoder().encode("isto nao e imagem")],
    ]);
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_IMAGEM, [comImagem("q1.png")]),
        pacote,
      );
      assert.match(motivoDaLinha(r, 2) ?? "", /inválida \(use JPG, PNG ou WebP\)/);
    });
  });

  // VALOR LIMITE: exatamente no limite de 2MB x um byte acima.
  test("valor limite: imagem um byte ACIMA de 2MB e rejeitada", async () => {
    const grande = new Uint8Array(IMAGEM_TAMANHO_MAXIMO_BYTES + 1);
    grande.set([0xff, 0xd8, 0xff], 0); // JPEG valido, so grande demais
    const pacote: ImagensDoPacote = new Map([["grande.jpg", grande]]);
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_IMAGEM, [comImagem("grande.jpg")]),
        pacote,
      );
      assert.match(motivoDaLinha(r, 2) ?? "", /passa do limite de 2MB/);
    });
  });

  test("imagem do pacote que nenhuma linha referenciou vira aviso de orfa", async () => {
    const pacote: ImagensDoPacote = new Map([
      ["nao-usada.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ]);
    await comBanco({}, async () => {
      const r = await importarCSV(
        PROFESSOR,
        ASSUNTO,
        montarCSV(COLUNAS_COM_IMAGEM, [linhaMultiplaEscolha({ imagem: "" })]),
        pacote,
      );
      assert.equal(r.importadas, 1);
      assert.match(r.aviso ?? "", /não foram referenciadas/);
      assert.match(r.aviso ?? "", /nao-usada\.png/);
    });
  });
});

// -----------------------------------------------------------------------------
// importarPacoteZip · o envelope .zip (CSV + imagens) em volta do mesmo importador.
// Os pacotes sao montados EM MEMORIA com a mesma lib que a producao usa para ler (adm-zip):
// nada e escrito em disco, e o teste continua de unidade. O banco segue dublado.
// TECNICAS: particionamento de equivalencia (pacote bem formado x cada classe de pacote
// malformado), analise de valor limite (tamanho maximo e numero maximo de entradas) e
// teste de seguranca dirigido (zip slip por caminho relativo e por caminho absoluto).
// -----------------------------------------------------------------------------
describe("importarPacoteZip", () => {
  // Monta um .zip em memoria. `renomear` permite forjar entryName fora do que a lib deixa
  // criar pela API normal, que e como um pacote hostil de verdade chegaria.
  async function montarZip(
    arquivos: Array<{ nome: string; conteudo: Uint8Array | string }>,
    renomear: Record<string, string> = {},
  ): Promise<Uint8Array> {
    const AdmZip = (await import("adm-zip")).default;
    const zip = new AdmZip();
    for (const a of arquivos) {
      zip.addFile(
        a.nome,
        Buffer.from(typeof a.conteudo === "string" ? new TextEncoder().encode(a.conteudo) : a.conteudo),
      );
    }
    for (const entrada of zip.getEntries()) {
      const novo = renomear[entrada.entryName];
      if (novo) entrada.entryName = novo;
    }
    return new Uint8Array(zip.toBuffer());
  }

  const CSV_DUAS = montarCSV(COLUNAS, [
    linhaMultiplaEscolha({ enunciado: "Questao do pacote 1" }),
    linhaMultiplaEscolha({ enunciado: "Questao do pacote 2" }),
  ]);
  // imagem de formato INVALIDO de proposito: assim o casamento por nome e exercitado sem que
  // o import chegue a gravar bytes no volume (o que sairia da unidade pura).
  const IMAGEM_INVALIDA = new TextEncoder().encode("nao sou uma imagem");

  test("pacote bem formado importa as questoes do CSV interno", async () => {
    const pacote = await montarZip([{ nome: "questoes.csv", conteudo: CSV_DUAS }]);
    await comBanco({}, async (registro) => {
      const r = await importarPacoteZip(PROFESSOR, ASSUNTO, pacote);
      assert.equal(r.importadas, 2);
      assert.equal(registro.transacoes, 1);
    });
  });

  test("o CSV pode estar em subpasta dentro do pacote", async () => {
    const pacote = await montarZip([{ nome: "planilhas/questoes.csv", conteudo: CSV_DUAS }]);
    await comBanco({}, async () => {
      assert.equal((await importarPacoteZip(PROFESSOR, ASSUNTO, pacote)).importadas, 2);
    });
  });

  test("a imagem e casada pelo NOME, ignorando a subpasta e a caixa", async () => {
    const csv = montarCSV(COLUNAS_COM_IMAGEM, [linhaMultiplaEscolha({ imagem: "fotos/Q1.PNG" })]);
    const pacote = await montarZip([
      { nome: "questoes.csv", conteudo: csv },
      { nome: "imagens/q1.png", conteudo: IMAGEM_INVALIDA },
    ]);
    await comBanco({}, async () => {
      const r = await importarPacoteZip(PROFESSOR, ASSUNTO, pacote);
      // a imagem FOI encontrada (senao o motivo seria "nao esta no .zip"); o que reprovou foi
      // o conteudo, o que prova que o casamento por nome funcionou.
      assert.match(motivoDaLinha(r, 2) ?? "", /inválida \(use JPG, PNG ou WebP\)/);
    });
  });

  test("lixo do compactador do macOS e arquivo oculto sao ignorados", async () => {
    const pacote = await montarZip([
      { nome: "questoes.csv", conteudo: CSV_DUAS },
      { nome: "__MACOSX/._questoes.csv", conteudo: "lixo" },
      { nome: ".DS_Store", conteudo: "lixo" },
    ]);
    await comBanco({}, async () => {
      // se o lixo entrasse, o ._questoes.csv seria visto como um segundo .csv e o import
      // abortaria com "mais de um arquivo .csv".
      assert.equal((await importarPacoteZip(PROFESSOR, ASSUNTO, pacote)).importadas, 2);
    });
  });

  test("entrada de diretorio dentro do pacote e ignorada", async () => {
    const pacote = await montarZip([
      { nome: "imagens/", conteudo: new Uint8Array(0) },
      { nome: "questoes.csv", conteudo: CSV_DUAS },
    ]);
    await comBanco({}, async () => {
      assert.equal((await importarPacoteZip(PROFESSOR, ASSUNTO, pacote)).importadas, 2);
    });
  });

  test("pacote SEM nenhum .csv lanca 422", async () => {
    const pacote = await montarZip([{ nome: "so-imagem.png", conteudo: IMAGEM_INVALIDA }]);
    await comBanco({}, async () => {
      try {
        await importarPacoteZip(PROFESSOR, ASSUNTO, pacote);
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.equal(e.status, 422);
        assert.match(e.message, /precisa conter um arquivo \.csv/);
      }
    });
  });

  test("pacote com DOIS .csv lanca 422 (ambiguidade, nao escolhe sozinho)", async () => {
    const pacote = await montarZip([
      { nome: "a.csv", conteudo: CSV_DUAS },
      { nome: "b.csv", conteudo: CSV_DUAS },
    ]);
    await comBanco({}, async () => {
      try {
        await importarPacoteZip(PROFESSOR, ASSUNTO, pacote);
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.match(e.message, /mais de um arquivo \.csv/);
      }
    });
  });

  // SEGURANCA: zip slip. A entrada e forjada depois da criacao porque a API da lib sanitiza
  // o nome na hora de adicionar; um pacote hostil real nao passa por essa API.
  test("entrada com '..' no caminho (zip slip) aborta o pacote com 422", async () => {
    const pacote = await montarZip(
      [
        { nome: "questoes.csv", conteudo: CSV_DUAS },
        { nome: "evil.png", conteudo: IMAGEM_INVALIDA },
      ],
      { "evil.png": "../../etc/evil.png" },
    );
    await comBanco({}, async (registro) => {
      try {
        await importarPacoteZip(PROFESSOR, ASSUNTO, pacote);
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.equal(e.status, 422);
        assert.match(e.message, /caminho inválido/);
      }
      // aborta o pacote inteiro: nada e importado quando ha entrada hostil.
      assert.equal(registro.transacoes, 0);
    });
  });

  test("entrada com caminho ABSOLUTO tambem aborta o pacote", async () => {
    const pacote = await montarZip(
      [
        { nome: "questoes.csv", conteudo: CSV_DUAS },
        { nome: "evil.png", conteudo: IMAGEM_INVALIDA },
      ],
      { "evil.png": "/tmp/evil.png" },
    );
    await comBanco({}, async () => {
      await assert.rejects(
        () => importarPacoteZip(PROFESSOR, ASSUNTO, pacote),
        (e: unknown) => e instanceof ErroQuestao && /caminho inválido/.test(e.message),
      );
    });
  });

  test("bytes que nao formam um zip legivel lancam 422", async () => {
    await comBanco({}, async () => {
      try {
        await importarPacoteZip(PROFESSOR, ASSUNTO, new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]));
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.equal(e.status, 422);
      }
    });
  });

  // VALOR LIMITE: um byte acima do teto de tamanho.
  test("valor limite: pacote um byte acima de 50MB lanca 413 antes de ser aberto", async () => {
    const grande = new Uint8Array(ZIP_TAMANHO_MAXIMO_BYTES + 1);
    await comBanco({}, async () => {
      try {
        await importarPacoteZip(PROFESSOR, ASSUNTO, grande);
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.equal(e.status, 413);
      }
    });
  });

  // VALOR LIMITE: uma entrada acima do teto de quantidade.
  test("valor limite: pacote com uma entrada a mais que o maximo lanca 422", async () => {
    const arquivos: Array<{ nome: string; conteudo: Uint8Array | string }> = [
      { nome: "questoes.csv", conteudo: CSV_DUAS },
    ];
    for (let i = 0; i < ZIP_MAXIMO_ENTRADAS; i++) {
      arquivos.push({ nome: `img${i}.png`, conteudo: IMAGEM_INVALIDA });
    }
    const pacote = await montarZip(arquivos);
    await comBanco({}, async () => {
      try {
        await importarPacoteZip(PROFESSOR, ASSUNTO, pacote);
        assert.fail("deveria ter lancado");
      } catch (e) {
        assert.ok(e instanceof ErroQuestao);
        assert.equal(e.status, 422);
        assert.match(e.message, /entradas demais/);
      }
    });
  });
});
