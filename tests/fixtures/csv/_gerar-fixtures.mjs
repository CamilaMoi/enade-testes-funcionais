// Gerador das fixtures CSV de teste do import de questoes (onda 2, item 1a).
// Roda uma vez para materializar os arquivos em tests/fixtures/csv/ com os bytes
// corretos (latin-1 real, BOM, CRLF). Conteudo: questoes reais de computacao.
// Uso: node tests/fixtures/csv/_gerar-fixtures.mjs
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));
const out = (nome, buf) => writeFileSync(join(DIR, nome), buf);

const HEADER =
  "enunciado,alternativa_a,alternativa_b,alternativa_c,alternativa_d,correta,justificativa_a,justificativa_b,justificativa_c,justificativa_d,fonte";

// Campo entre aspas quando contem virgula/ponto-e-virgula/aspas/quebra.
function q(s) {
  return '"' + String(s).replace(/"/g, '""') + '"';
}

// Uma questao real de computacao (objeto -> array na ordem canonica).
function questao(o) {
  return [
    o.enunciado,
    o.a,
    o.b,
    o.c,
    o.d,
    o.correta,
    o.ja,
    o.jb,
    o.jc,
    o.jd,
    o.fonte ?? "",
  ];
}

// Banco de questoes reais de computacao reutilizavel entre fixtures.
const BANCO = [
  {
    enunciado:
      "Em uma tabela relacional normalizada até a 3FN, o que caracteriza uma dependência transitiva?",
    a: "Um atributo não-chave depende de outro atributo não-chave",
    b: "A chave primária é composta por dois atributos",
    c: "Todo atributo depende funcionalmente da chave",
    d: "Não existem atributos multivalorados",
    correta: "A",
    ja: "Correto: A -> B e B -> C configura transitividade, violando a 3FN.",
    jb: "Chave composta é característica da 2FN, não define transitividade.",
    jc: "Isso é a definição de 2FN plena, não de dependência transitiva.",
    jd: "Ausência de multivalorados é a 1FN.",
    fonte: "ENADE 2021",
  },
  {
    enunciado:
      "Qual a complexidade de tempo, no pior caso, da busca em uma árvore binária de busca desbalanceada?",
    a: "O(1)",
    b: "O(log n)",
    c: "O(n)",
    d: "O(n log n)",
    correta: "C",
    ja: "Busca nunca é constante em BST.",
    jb: "O(log n) só vale para árvore balanceada.",
    jc: "Correto: uma BST degenerada vira uma lista encadeada, dando O(n).",
    jd: "O(n log n) é típico de ordenação por comparação, não de busca.",
    fonte: "ENADE 2017",
  },
  {
    enunciado:
      "No modelo TCP/IP, qual protocolo da camada de transporte oferece entrega confiável e orientada a conexão?",
    a: "UDP",
    b: "TCP",
    c: "IP",
    d: "ICMP",
    correta: "B",
    ja: "UDP não é confiável nem orientado a conexão.",
    jb: "Correto: o TCP faz controle de fluxo, retransmissão e ordenação.",
    jc: "IP é da camada de rede, sem garantia de entrega.",
    jd: "ICMP serve para mensagens de controle e diagnóstico.",
    fonte: "ENADE 2019",
  },
  {
    enunciado:
      "Em programação orientada a objetos, o que descreve o princípio de encapsulamento?",
    a: "Uma classe herda comportamento de outra",
    b: "Um objeto pode assumir múltiplas formas",
    c: "Os detalhes internos ficam ocultos e o acesso se dá por uma interface pública",
    d: "Métodos com mesmo nome e assinaturas diferentes",
    correta: "C",
    ja: "Isso descreve herança.",
    jb: "Isso descreve polimorfismo.",
    jc: "Correto: encapsulamento protege o estado interno expondo apenas a interface.",
    jd: "Isso descreve sobrecarga de métodos.",
    fonte: "ENADE 2014",
  },
  {
    enunciado:
      "Qual estrutura de dados é mais adequada para implementar uma fila de prioridade eficiente?",
    a: "Lista encadeada não ordenada",
    b: "Heap binário",
    c: "Pilha",
    d: "Array estático não ordenado",
    correta: "B",
    ja: "Inserção ordenada em lista custa O(n).",
    jb: "Correto: heap dá inserção e remoção do máximo em O(log n).",
    jc: "Pilha é LIFO, sem noção de prioridade.",
    jd: "Remoção do máximo em array não ordenado exige busca linear.",
    fonte: "ENADE 2023",
  },
  {
    enunciado:
      "No paradigma REST, qual método HTTP é idempotente e usado para substituir um recurso por completo?",
    a: "POST",
    b: "PATCH",
    c: "PUT",
    d: "CONNECT",
    correta: "C",
    ja: "POST cria recursos e não é idempotente.",
    jb: "PATCH aplica modificação parcial.",
    jc: "Correto: PUT substitui o recurso inteiro e é idempotente.",
    jd: "CONNECT estabelece um túnel, não manipula recursos.",
    fonte: "Fielding 2000",
  },
];

// Monta um CSV a partir de N questoes do banco, com separador dado.
function montarCsv(qtd, sep = ",", opts = {}) {
  const header = opts.header ?? HEADER;
  const headerCols = header.split(",");
  const linhas = [headerCols.map((c, i) => (sep === ";" ? c : c)).join(sep)];
  for (let i = 0; i < qtd; i++) {
    const base = BANCO[i % BANCO.length];
    // varia o enunciado para 200 questoes distintas
    const o = qtd > BANCO.length ? { ...base, enunciado: `${base.enunciado} (variação ${i + 1})` } : base;
    const arr = questao(o).map(q);
    linhas.push(arr.join(sep));
  }
  return linhas.join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------------------
// 1. feliz-utf8-virgula.csv · caso base, UTF-8, separador virgula, 3 questoes.
out("feliz-utf8-virgula.csv", Buffer.from(montarCsv(3, ","), "utf-8"));

// 2. feliz-pontovirgula.csv · separador ; (Excel BR), 3 questoes.
out("feliz-pontovirgula.csv", Buffer.from(montarCsv(3, ";"), "utf-8"));

// 3. latin1-excel-br.csv · encoding windows-1252/latin-1 REAL (bytes), acentos.
//    Gera o texto em unicode e converte para latin1 (bytes 0xE7, 0xE3, etc).
out("latin1-excel-br.csv", Buffer.from(montarCsv(3, ";"), "latin1"));

// 4. com-bom-crlf.csv · BOM UTF-8 + CRLF (montarCsv ja usa \r\n).
out("com-bom-crlf.csv", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(montarCsv(3, ","), "utf-8")]));

// 5. aspas-e-virgulas.csv · aspas escapadas "" e virgula/; dentro de aspas.
{
  const esp = {
    enunciado:
      'Considere a expressão regular /a,b;c/ e o texto de entrada. O caractere "," dentro da classe deve ser tratado como literal?',
    a: 'Sim, "," é literal dentro de colchetes',
    b: "Não, sempre delimita alternativas",
    c: 'Depende do modo "multiline"',
    d: "A vírgula é sempre um metacaractere",
    correta: "A",
    ja: 'Correto: dentro de [ ] a vírgula e o ";" perdem significado especial.',
    jb: "Regex não usa vírgula como separador de alternativas; isso é a barra vertical.",
    jc: 'O modo "multiline" afeta ^ e $, não a vírgula.',
    jd: "A vírgula não é metacaractere em POSIX ERE.",
    fonte: 'Apostila "Linguagens Formais", cap. 3',
  };
  const linhas = [
    HEADER,
    questao(esp).map(q).join(","),
    questao(BANCO[1]).map(q).join(","),
  ];
  out("aspas-e-virgulas.csv", Buffer.from(linhas.join("\r\n") + "\r\n", "utf-8"));
}

// 6. multilinha.csv · enunciado e justificativas com \n DENTRO de aspas (celula do Excel).
{
  const ml = {
    enunciado:
      'Analise o trecho de código a seguir:\n\n  for (int i = 0; i < n; i++)\n    soma += v[i];\n\nQual a complexidade de tempo do laço acima?',
    a: "O(1)",
    b: "O(log n)",
    c: "O(n)",
    d: "O(n^2)",
    correta: "C",
    ja: "O laço não é constante:\nele depende de n.",
    jb: "Não há divisão do espaço de busca;\nlogo não é logarítmico.",
    jc: "Correto: o laço executa\nexatamente n iterações,\numa por elemento.",
    jd: "Não há laço aninhado,\nentão não é quadrático.",
    fonte: "ENADE 2015",
  };
  const linhas = [
    HEADER,
    questao(ml).map(q).join(","),
    questao(BANCO[0]).map(q).join(","),
  ];
  out("multilinha.csv", Buffer.from(linhas.join("\r\n") + "\r\n", "utf-8"));
}

// 7. colunas-fora-de-ordem.csv · header em ordem diferente, 3 questoes.
{
  const headerFora =
    "correta,enunciado,fonte,alternativa_a,alternativa_b,alternativa_c,alternativa_d,justificativa_a,justificativa_b,justificativa_c,justificativa_d";
  const reordenar = (o) => {
    const map = {
      correta: o.correta,
      enunciado: o.enunciado,
      fonte: o.fonte ?? "",
      alternativa_a: o.a,
      alternativa_b: o.b,
      alternativa_c: o.c,
      alternativa_d: o.d,
      justificativa_a: o.ja,
      justificativa_b: o.jb,
      justificativa_c: o.jc,
      justificativa_d: o.jd,
    };
    return headerFora.split(",").map((col) => q(map[col]));
  };
  const linhas = [headerFora, reordenar(BANCO[0]).join(","), reordenar(BANCO[2]).join(","), reordenar(BANCO[3]).join(",")];
  out("colunas-fora-de-ordem.csv", Buffer.from(linhas.join("\r\n") + "\r\n", "utf-8"));
}

// 8. sem-fonte.csv · sem a coluna opcional fonte, 3 questoes.
{
  const headerSemFonte =
    "enunciado,alternativa_a,alternativa_b,alternativa_c,alternativa_d,correta,justificativa_a,justificativa_b,justificativa_c,justificativa_d";
  const semFonte = (o) => [o.enunciado, o.a, o.b, o.c, o.d, o.correta, o.ja, o.jb, o.jc, o.jd].map(q).join(",");
  const linhas = [headerSemFonte, semFonte(BANCO[0]), semFonte(BANCO[1]), semFonte(BANCO[4])];
  out("sem-fonte.csv", Buffer.from(linhas.join("\r\n") + "\r\n", "utf-8"));
}

// 9. com-coluna-assunto.csv · coluna assunto extra (esperar aviso e ignorar).
{
  const headerAssunto =
    "enunciado,alternativa_a,alternativa_b,alternativa_c,alternativa_d,correta,justificativa_a,justificativa_b,justificativa_c,justificativa_d,fonte,assunto";
  const comAssunto = (o, assunto) =>
    [...questao(o), assunto].map(q).join(",");
  const linhas = [
    headerAssunto,
    comAssunto(BANCO[0], "Banco de Dados"),
    comAssunto(BANCO[1], "Estruturas de Dados"),
  ];
  out("com-coluna-assunto.csv", Buffer.from(linhas.join("\r\n") + "\r\n", "utf-8"));
}

// 10. linhas-invalidas.csv · mistura de validas e invalidas.
//     válida, correta=E (fora de A-D), justificativa vazia, enunciado vazio, colunas faltando.
{
  const valida1 = questao(BANCO[0]).map(q).join(",");
  const valida2 = questao(BANCO[1]).map(q).join(",");
  const corretaE = questao({ ...BANCO[2], correta: "E" }).map(q).join(","); // linha invalida: correta fora de A-D
  const justVazia = questao({ ...BANCO[3], jc: "" }).map(q).join(","); // justificativa C vazia
  const enunVazio = questao({ ...BANCO[4], enunciado: "" }).map(q).join(","); // enunciado vazio
  const colunasFaltando = [q(BANCO[5].enunciado), q(BANCO[5].a), q(BANCO[5].b)].join(","); // faltam colunas
  const linhas = [HEADER, valida1, corretaE, valida2, justVazia, enunVazio, colunasFaltando];
  out("linhas-invalidas.csv", Buffer.from(linhas.join("\r\n") + "\r\n", "utf-8"));
}

// 11. grande-200.csv · 200 questoes validas.
out("grande-200.csv", Buffer.from(montarCsv(200, ","), "utf-8"));

// 12a. vazio.csv · arquivo totalmente vazio.
out("vazio.csv", Buffer.from("", "utf-8"));
// 12b. so-header.csv · apenas o cabecalho, sem dados.
out("so-header.csv", Buffer.from(HEADER + "\r\n", "utf-8"));

console.log("Fixtures geradas em tests/fixtures/csv/");
