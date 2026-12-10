// =============================================================================
// MODULO 1 · src/server/services/questoes.ts · FUNCOES PURAS DO IMPORTADOR
// =============================================================================
// Teste de UNIDADE puro: nao sobe servidor, nao abre conexao com o banco, nao le disco.
// Cada caso monta a propria entrada e nao deixa estado para o proximo (independencia total,
// a ordem de execucao e irrelevante).
//
// TECNICAS DE TESTE APLICADAS NESTE ARQUIVO (nomenclatura da disciplina de V&V&T):
//   · Particionamento de equivalencia · uma entrada representante por classe de comportamento
//     (ex: os quatro encodings aceitos por decodificarCSV sao quatro classes distintas).
//   · Analise de valor limite · as fronteiras onde a decisao vira (ex: o desempate do
//     separador em virgulas == pontos-e-virgula; o tamanho minimo de bytes que cada
//     assinatura de arquivo exige).
//   · Tabela de decisao · combinacoes de condicoes independentes que definem uma saida
//     (ex: BOM presente x bytes UTF-8 validos, na deteccao de encoding).
//   · Transicao de estados · o parser CSV e uma maquina de estados (dentro/fora de aspas,
//     dentro/fora de campo); os casos percorrem as transicoes, inclusive a de aspa escapada.
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  normalizarEnunciado,
  decodificarCSV,
  parsearCSV,
  ehZipPorMagicBytes,
  detectarFormatoImagem,
  gerarTemplateCSV,
} from "@/server/services/questoes";
import { utf8, utf8ComBOM, utf16le, utf16be, windows1252 } from "./_bytes";

// -----------------------------------------------------------------------------
// normalizarEnunciado · chave de comparacao usada pela regra de duplicata (R5).
// TECNICA: particionamento de equivalencia sobre os tipos de ruido de digitacao.
// Classes: (1) ruido que DEVE ser normalizado (pontas, caixa, espacos repetidos, tab,
// quebra de linha) e (2) sinal que NAO pode ser tocado (acento, pontuacao, numero).
// -----------------------------------------------------------------------------
describe("normalizarEnunciado", () => {
  test("recorta espacos das pontas", () => {
    assert.equal(normalizarEnunciado("   qual a resposta?   "), "qual a resposta?");
  });

  test("rebaixa a caixa", () => {
    assert.equal(normalizarEnunciado("QUAL A Resposta?"), "qual a resposta?");
  });

  test("colapsa qualquer sequencia de espaco em branco em um unico espaco", () => {
    // tab, quebra de linha e espacos repetidos sao a mesma classe: ruido de digitacao.
    assert.equal(normalizarEnunciado("qual    a\tresposta\n?"), "qual a resposta ?");
  });

  test("preserva acento e pontuacao (sao sinal de conteudo, nao ruido)", () => {
    assert.equal(
      normalizarEnunciado("Notação O grande, na prática?"),
      "notação o grande, na prática?",
    );
  });

  test("dois enunciados que so diferem em ruido produzem a MESMA chave", () => {
    const a = normalizarEnunciado("  O que   e uma PILHA? ");
    const b = normalizarEnunciado("o que e uma pilha?");
    assert.equal(a, b);
  });

  test("dois enunciados que diferem em acento produzem chaves DIFERENTES", () => {
    // decisao de projeto declarada no codigo: acento nao e normalizado.
    assert.notEqual(normalizarEnunciado("pilha e fila"), normalizarEnunciado("pilha é fila"));
  });

  // VALOR LIMITE: entrada vazia e entrada so de espacos colapsam para string vazia.
  test("valor limite: string vazia e string so de espacos viram string vazia", () => {
    assert.equal(normalizarEnunciado(""), "");
    assert.equal(normalizarEnunciado("     "), "");
  });
});

// -----------------------------------------------------------------------------
// decodificarCSV · deteccao de encoding por magic bytes (BOM) com fallback.
// TECNICA: tabela de decisao sobre duas condicoes independentes:
//
//   BOM presente?      | bytes sao UTF-8 validos? | encoding escolhido
//   -------------------|--------------------------|--------------------
//   FF FE / FE FF      | irrelevante              | utf-16
//   EF BB BF           | irrelevante              | utf-8-bom
//   nenhum             | sim                      | utf-8
//   nenhum             | nao                      | windows-1252
//
// Mais analise de valor limite nos comprimentos minimos que cada BOM exige (2 e 3 bytes).
// -----------------------------------------------------------------------------
describe("decodificarCSV", () => {
  test("UTF-8 com BOM: detecta utf-8-bom e REMOVE o BOM do texto", () => {
    const r = decodificarCSV(utf8ComBOM("enunciado,correta\nÁrvore binária,A"));
    assert.equal(r.encoding, "utf-8-bom");
    assert.equal(r.texto, "enunciado,correta\nÁrvore binária,A");
    // o BOM nao pode sobrar: sobrando, ele grudaria no nome da primeira coluna do header.
    assert.notEqual(r.texto.charCodeAt(0), 0xfeff);
  });

  test("UTF-8 sem BOM: detecta utf-8 e preserva a acentuacao", () => {
    const r = decodificarCSV(utf8("Qual a complexidade da inserção em heap binário?"));
    assert.equal(r.encoding, "utf-8");
    assert.equal(r.texto, "Qual a complexidade da inserção em heap binário?");
  });

  test("UTF-16 LE (BOM FF FE): detecta utf-16 e remove o BOM", () => {
    const r = decodificarCSV(utf16le("enunciado,correta\nÁrvore,A"));
    assert.equal(r.encoding, "utf-16");
    assert.equal(r.texto, "enunciado,correta\nÁrvore,A");
  });

  test("UTF-16 BE (BOM FE FF): detecta utf-16 e remove o BOM", () => {
    const r = decodificarCSV(utf16be("enunciado,correta\nÁrvore,A"));
    assert.equal(r.encoding, "utf-16");
    assert.equal(r.texto, "enunciado,correta\nÁrvore,A");
  });

  test("windows-1252 (Excel BR): cai no fallback e a acentuacao chega INTACTA", () => {
    // Este e o caso real que motivou a funcao: o Excel brasileiro salva CSV em windows-1252.
    // Decodificado como UTF-8 as cegas, cada acento viraria U+FFFD antes do parser rodar.
    const texto = "Questão de lógica: coração, ãé çü";
    const r = decodificarCSV(windows1252(texto));
    assert.equal(r.encoding, "windows-1252");
    assert.equal(r.texto, texto);
    assert.ok(!r.texto.includes("�"), "nao pode haver caractere de substituicao");
  });

  test("bytes que NAO sao UTF-8 valido caem em windows-1252, nunca em utf-8", () => {
    // 0xE7 solto (o "ç" do latin-1) e um inicio de sequencia UTF-8 de 3 bytes sem
    // continuacao valida: prova que a validacao percorre a sequencia, nao so o 1o byte.
    const r = decodificarCSV(new Uint8Array([0x61, 0xe7, 0x61]));
    assert.equal(r.encoding, "windows-1252");
    assert.equal(r.texto, "aça");
  });

  // VALOR LIMITE: comprimentos em que o BOM ainda nao cabe.
  test("valor limite: zero bytes contam como UTF-8 valido e devolvem texto vazio", () => {
    const r = decodificarCSV(new Uint8Array([]));
    assert.equal(r.encoding, "utf-8");
    assert.equal(r.texto, "");
  });

  test("valor limite: BOM UTF-8 truncado (2 dos 3 bytes) nao e tratado como BOM", () => {
    const r = decodificarCSV(new Uint8Array([0xef, 0xbb]));
    assert.equal(r.encoding, "windows-1252");
  });

  test("valor limite: 1 byte 0xFF sozinho nao e BOM UTF-16 e cai em windows-1252", () => {
    const r = decodificarCSV(new Uint8Array([0xff]));
    assert.equal(r.encoding, "windows-1252");
    assert.equal(r.texto, "ÿ");
  });

  test("UTF-8 multibyte de 4 bytes (fora do BMP) continua sendo detectado como utf-8", () => {
    const r = decodificarCSV(utf8("limite \u{1F600} ok"));
    assert.equal(r.encoding, "utf-8");
    assert.equal(r.texto, "limite \u{1F600} ok");
  });
});

// -----------------------------------------------------------------------------
// parsearCSV · parser proprio, por caractere.
// TECNICA PRINCIPAL: transicao de estados. O parser tem dois estados booleanos
// (dentroAspas, iniciouLinha) e as transicoes sao disparadas por aspas, separador, \r, \n
// e caractere comum. Os casos abaixo percorrem cada aresta, inclusive a mais sutil: dentro
// de aspas, ver `"` seguido de `"` NAO sai do estado, escreve uma aspa literal.
// TECNICA SECUNDARIA: analise de valor limite na deteccao do separador (desempate).
// -----------------------------------------------------------------------------
describe("parsearCSV · deteccao de separador", () => {
  test("virgula: header com virgulas produz colunas separadas por virgula", () => {
    assert.deepEqual(parsearCSV("a,b,c\n1,2,3"), [
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  test("ponto-e-virgula: header com mais ';' que ',' troca o separador", () => {
    assert.deepEqual(parsearCSV("a;b;c\n1;2;3"), [
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  // VALOR LIMITE: o desempate. A regra e `pontoVirgulas > virgulas`, entao o ponto exato
  // de viragem e a igualdade, que tem de cair para a virgula.
  test("valor limite: empate (1 virgula e 1 ponto-e-virgula) assume VIRGULA", () => {
    assert.deepEqual(parsearCSV("a,b;c"), [["a", "b;c"]]);
  });

  test("valor limite: um ';' a mais que as virgulas ja vira ponto-e-virgula", () => {
    assert.deepEqual(parsearCSV("a,b;c;d"), [["a,b", "c", "d"]]);
  });

  test("valor limite: nenhum separador no header assume virgula", () => {
    assert.deepEqual(parsearCSV("coluna_unica\nvalor"), [["coluna_unica"], ["valor"]]);
  });

  test("separador dentro de aspas NO HEADER nao conta para a deteccao", () => {
    // o ';' entre aspas e conteudo, nao estrutura: o arquivo continua separado por virgula.
    assert.deepEqual(parsearCSV('"a;b",c\n1,2'), [
      ["a;b", "c"],
      ["1", "2"],
    ]);
  });

  test("o separador e decidido pelo header e vale para o arquivo inteiro", () => {
    // header com ';' -> a virgula das linhas de dados vira conteudo comum.
    assert.deepEqual(parsearCSV("a;b\n1,5;2"), [
      ["a", "b"],
      ["1,5", "2"],
    ]);
  });
});

describe("parsearCSV · aspas e caracteres especiais", () => {
  test("campo entre aspas guarda o SEPARADOR sem quebrar a coluna", () => {
    assert.deepEqual(parsearCSV('enunciado,fonte\n"Heap, fila e pilha",ENADE 2023'), [
      ["enunciado", "fonte"],
      ["Heap, fila e pilha", "ENADE 2023"],
    ]);
  });

  // TRANSICAO DE ESTADOS: "" dentro de aspas escreve uma aspa e PERMANECE dentro de aspas.
  test('aspa escapada ("") vira uma aspa literal e nao encerra o campo', () => {
    assert.deepEqual(parsearCSV('a,b\n"ele disse ""oi"" agora",fim'), [
      ["a", "b"],
      ['ele disse "oi" agora', "fim"],
    ]);
  });

  test("campo que e SO uma aspa escapada", () => {
    assert.deepEqual(parsearCSV('a\n""""'), [["a"], ['"']]);
  });

  test("campo MULTILINHA entre aspas: a quebra interna nao cria linha nova", () => {
    // celula do Excel com Alt+Enter dentro. Um parser por split de linha erraria aqui.
    assert.deepEqual(parsearCSV('a,b\n"linha1\nlinha2",fim'), [
      ["a", "b"],
      ["linha1\nlinha2", "fim"],
    ]);
  });

  test("campo multilinha com CRLF interno preserva os dois caracteres", () => {
    assert.deepEqual(parsearCSV('a,b\n"linha1\r\nlinha2",fim'), [
      ["a", "b"],
      ["linha1\r\nlinha2", "fim"],
    ]);
  });

  test("campo vazio entre aspas e campo vazio sem aspas produzem o mesmo resultado", () => {
    assert.deepEqual(parsearCSV('a,b,c\n"",,x'), [
      ["a", "b", "c"],
      ["", "", "x"],
    ]);
  });
});

describe("parsearCSV · quebras de linha e formato do arquivo", () => {
  test("CRLF (padrao do Excel no Windows) e tratado como UMA quebra", () => {
    assert.deepEqual(parsearCSV("a,b\r\n1,2\r\n3,4"), [
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  test("LF puro (padrao Unix) produz exatamente o mesmo resultado que CRLF", () => {
    assert.deepEqual(parsearCSV("a,b\n1,2\n3,4"), parsearCSV("a,b\r\n1,2\r\n3,4"));
  });

  test("CR sozinho (Mac classico) tambem quebra a linha", () => {
    assert.deepEqual(parsearCSV("a,b\r1,2"), [
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  test("BOM UTF-8 que sobrou no texto e removido antes de ler o header", () => {
    // defesa em profundidade: decodificarCSV ja remove, mas parsearCSV pode ser chamado direto.
    const linhas = parsearCSV("﻿enunciado,correta\nx,A");
    assert.equal(linhas[0][0], "enunciado");
  });

  test("quebra de linha no fim do arquivo NAO cria uma linha fantasma", () => {
    assert.deepEqual(parsearCSV("a,b\n1,2\n"), [
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  test("ultima linha sem quebra final e mesmo assim fechada", () => {
    assert.deepEqual(parsearCSV("a,b\n1,2"), [
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  test("linha em branco NO MEIO do arquivo vira uma linha de um campo vazio", () => {
    // o importador descarta essa linha depois (todo campo em branco), mas o parser preserva
    // a posicao para que a numeracao de linha reportada ao professor continue batendo.
    assert.deepEqual(parsearCSV("a,b\n\n1,2"), [["a", "b"], [""], ["1", "2"]]);
  });

  // VALOR LIMITE: os dois extremos de tamanho de arquivo.
  test("valor limite: texto vazio devolve lista vazia (nenhuma linha)", () => {
    assert.deepEqual(parsearCSV(""), []);
  });

  test("valor limite: so cabecalho devolve exatamente uma linha", () => {
    const linhas = parsearCSV("enunciado,alternativa_a,correta");
    assert.equal(linhas.length, 1);
    assert.deepEqual(linhas[0], ["enunciado", "alternativa_a", "correta"]);
  });

  test("linhas com numero de colunas diferente do header sao preservadas como vieram", () => {
    // o parser nao normaliza a largura: quem valida a forma da linha e o importador.
    assert.deepEqual(parsearCSV("a,b,c\n1,2"), [
      ["a", "b", "c"],
      ["1", "2"],
    ]);
  });
});

// -----------------------------------------------------------------------------
// ehZipPorMagicBytes · a rota escolhe o fluxo (CSV puro x pacote .zip) pelos BYTES, nunca
// pelo nome ou pelo content-type informado pelo navegador.
// TECNICA: particionamento de equivalencia (assinatura correta x qualquer outra coisa)
// combinado com analise de valor limite no comprimento minimo (4 bytes).
// -----------------------------------------------------------------------------
describe("ehZipPorMagicBytes", () => {
  test("reconhece a assinatura PK\\x03\\x04", () => {
    assert.equal(ehZipPorMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])), true);
  });

  test("rejeita um CSV de texto comum", () => {
    assert.equal(ehZipPorMagicBytes(utf8("enunciado,correta\nx,A")), false);
  });

  test("rejeita 'PK' seguido de bytes errados (zip vazio PK\\x05\\x06)", () => {
    // so a assinatura de arquivo LOCAL abre o fluxo de pacote; o resto vai para o leitor de CSV.
    assert.equal(ehZipPorMagicBytes(new Uint8Array([0x50, 0x4b, 0x05, 0x06])), false);
  });

  // VALOR LIMITE: 3 bytes (um a menos que o exigido) x 4 bytes exatos.
  test("valor limite: 3 bytes nunca sao zip, 4 bytes exatos ja sao", () => {
    assert.equal(ehZipPorMagicBytes(new Uint8Array([0x50, 0x4b, 0x03])), false);
    assert.equal(ehZipPorMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), true);
  });

  test("valor limite: zero bytes nao e zip", () => {
    assert.equal(ehZipPorMagicBytes(new Uint8Array([])), false);
  });
});

// -----------------------------------------------------------------------------
// detectarFormatoImagem · mesma politica: o formato vem dos bytes, nao do content-type.
// TECNICA: particionamento de equivalencia (uma classe por formato aceito, mais a classe
// "nao e imagem") e analise de valor limite nos comprimentos minimos de cada assinatura
// (JPEG 3, PNG 8, WebP 12).
// -----------------------------------------------------------------------------
describe("detectarFormatoImagem", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const WEBP = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);

  test("JPEG (FF D8 FF) devolve image/jpeg com extensao jpg", () => {
    assert.deepEqual(detectarFormatoImagem(JPEG), { mime: "image/jpeg", ext: "jpg" });
  });

  test("PNG (89 50 4E 47 0D 0A 1A 0A) devolve image/png com extensao png", () => {
    assert.deepEqual(detectarFormatoImagem(PNG), { mime: "image/png", ext: "png" });
  });

  test("WebP (RIFF....WEBP) devolve image/webp com extensao webp", () => {
    assert.deepEqual(detectarFormatoImagem(WEBP), { mime: "image/webp", ext: "webp" });
  });

  test("lixo generico devolve null", () => {
    assert.equal(detectarFormatoImagem(utf8("isto aqui nao e imagem nenhuma")), null);
  });

  test("um .zip disfarcado de imagem devolve null", () => {
    assert.equal(detectarFormatoImagem(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), null);
  });

  // VALOR LIMITE por formato: um byte a menos que o minimo sempre reprova.
  test("valor limite JPEG: 2 bytes (FF D8) ainda nao bastam", () => {
    assert.equal(detectarFormatoImagem(new Uint8Array([0xff, 0xd8])), null);
    assert.deepEqual(detectarFormatoImagem(new Uint8Array([0xff, 0xd8, 0xff])), {
      mime: "image/jpeg",
      ext: "jpg",
    });
  });

  test("valor limite PNG: 7 dos 8 bytes da assinatura reprovam", () => {
    assert.equal(detectarFormatoImagem(PNG.subarray(0, 7)), null);
    assert.deepEqual(detectarFormatoImagem(PNG.subarray(0, 8)), {
      mime: "image/png",
      ext: "png",
    });
  });

  test("valor limite WebP: 11 bytes reprovam, 12 aprovam", () => {
    assert.equal(detectarFormatoImagem(WEBP.subarray(0, 11)), null);
    assert.deepEqual(detectarFormatoImagem(WEBP.subarray(0, 12)), {
      mime: "image/webp",
      ext: "webp",
    });
  });

  test("RIFF sem a marca WEBP (ex: um .wav) devolve null", () => {
    const wav = new Uint8Array(WEBP);
    wav.set([0x57, 0x41, 0x56, 0x45], 8); // "WAVE" no lugar de "WEBP"
    assert.equal(detectarFormatoImagem(wav), null);
  });

  test("valor limite: zero bytes devolve null", () => {
    assert.equal(detectarFormatoImagem(new Uint8Array([])), null);
  });
});

// -----------------------------------------------------------------------------
// gerarTemplateCSV · o arquivo que o professor baixa para preencher.
// TECNICA: verificacao de contrato mais teste de ida e volta (round-trip): o template
// precisa ser reabsorvivel pelo proprio parser do sistema. Se o escape estiver errado, o
// round-trip quebra a contagem de colunas e o teste denuncia.
// -----------------------------------------------------------------------------
describe("gerarTemplateCSV", () => {
  const COLUNAS_ESPERADAS = [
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
    "fonte",
    "tipo",
    "resposta_esperada",
    "imagem",
  ];

  test("comeca com BOM UTF-8 e usa CRLF (para o Excel BR abrir certo)", () => {
    const csv = gerarTemplateCSV();
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.ok(csv.includes("\r\n"), "o template precisa usar CRLF");
    assert.ok(csv.endsWith("\r\n"), "o template termina com quebra de linha");
  });

  test("o cabecalho traz exatamente as colunas do contrato, na ordem canonica", () => {
    const linhas = parsearCSV(gerarTemplateCSV());
    assert.deepEqual(linhas[0], COLUNAS_ESPERADAS);
  });

  test("traz uma linha de exemplo de CADA tipo de questao", () => {
    const linhas = parsearCSV(gerarTemplateCSV());
    assert.equal(linhas.length, 3, "cabecalho + 2 exemplos");
    const idxTipo = COLUNAS_ESPERADAS.indexOf("tipo");
    assert.equal(linhas[1][idxTipo], "multipla_escolha");
    assert.equal(linhas[2][idxTipo], "discursiva");
  });

  test("round-trip: toda linha do template volta do parser com 14 campos", () => {
    // se o escape de virgula ou de aspa estivesse errado, alguma linha voltaria com um
    // numero de campos diferente e o import do proprio template rejeitaria a linha.
    for (const linha of parsearCSV(gerarTemplateCSV())) {
      assert.equal(linha.length, COLUNAS_ESPERADAS.length);
    }
  });

  test("o exemplo de multipla escolha preenche alternativas, correta e justificativas", () => {
    const linhas = parsearCSV(gerarTemplateCSV());
    const idx = (c: string) => COLUNAS_ESPERADAS.indexOf(c);
    const ex = linhas[1];
    for (const c of ["alternativa_a", "alternativa_b", "alternativa_c", "alternativa_d"]) {
      assert.notEqual(ex[idx(c)], "", `${c} nao pode estar vazia no exemplo`);
    }
    assert.ok(["A", "B", "C", "D"].includes(ex[idx("correta")]));
    assert.equal(ex[idx("resposta_esperada")], "", "multipla escolha nao tem resposta esperada");
  });

  test("o exemplo discursivo deixa alternativas e correta VAZIAS e preenche resposta_esperada", () => {
    const linhas = parsearCSV(gerarTemplateCSV());
    const idx = (c: string) => COLUNAS_ESPERADAS.indexOf(c);
    const ex = linhas[2];
    for (const c of [
      "alternativa_a",
      "alternativa_b",
      "alternativa_c",
      "alternativa_d",
      "correta",
      "justificativa_a",
      "justificativa_b",
      "justificativa_c",
      "justificativa_d",
    ]) {
      assert.equal(ex[idx(c)], "", `${c} tem de estar vazia na questao discursiva`);
    }
    assert.notEqual(ex[idx("resposta_esperada")], "");
  });

  test("a coluna imagem vem vazia nos dois exemplos (o template e importavel como CSV puro)", () => {
    // coluna imagem preenchida so funciona no import por .zip; preenchida aqui, o template
    // baixado teria as duas linhas rejeitadas.
    const linhas = parsearCSV(gerarTemplateCSV());
    const idxImagem = COLUNAS_ESPERADAS.indexOf("imagem");
    assert.equal(linhas[1][idxImagem], "");
    assert.equal(linhas[2][idxImagem], "");
  });

  test("o escape de aspa e o de virgula sobrevivem ao round-trip com o conteudo original", () => {
    const linhas = parsearCSV(gerarTemplateCSV());
    const idxEnunciado = COLUNAS_ESPERADAS.indexOf("enunciado");
    // o exemplo discursivo carrega aspas literais no enunciado, de proposito didatico.
    assert.ok(linhas[2][idxEnunciado].includes('"3n + 5"'));
    // o exemplo de multipla escolha carrega virgulas dentro de campos.
    assert.ok(
      linhas[1].some((campo) => campo.includes(",")),
      "algum campo do exemplo precisa ter virgula para demonstrar o escape",
    );
  });
});
