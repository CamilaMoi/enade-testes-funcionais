// Servico do Banco de questoes (regra de negocio pura, testavel sem HTTP).
// listarAssuntos(curso_id) com qtd_questoes; importarCSV(professor, assunto_id, conteudo)
// com parser CSV proprio (sem lib externa). Autoridade no servidor: valida o assunto,
// checa dono/curso, valida linha a linha e importa transacional por questao.
// Onda 2 (contrato v1.4): CRUD do banco · listarQuestoes (paginada, filtro por assunto e
// busca por texto), detalheQuestao, editarQuestao e excluirQuestao, ambos com 409 quando a
// questao ja foi usada em alguma prova (preserva o historico das provas aplicadas).
import path from "path";
import { prisma } from "@/lib/prisma";
import { Prisma, TipoQuestao } from "@prisma/client";
import { getStorage } from "@/server/storage";

// Erro tipado: carrega o status HTTP que o handler deve devolver.
export class ErroQuestao extends Error {
  status: number;
  constructor(mensagem: string, status: number) {
    super(mensagem);
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Tipos de saida (DTOs do contrato, snake_case)
// ---------------------------------------------------------------------------
export type AssuntoResumo = { id: number; nome: string; qtd_questoes: number };

export type LinhaRejeitada = { linha: number; motivo: string };

// R5 · chave de comparacao de enunciado para detectar questao duplicada DENTRO DO MESMO
// assunto (o mesmo enunciado em assuntos diferentes e legitimo). Normalizacao minima e
// previsivel: recorte das pontas, caixa baixa e espacos em branco colapsados em um so.
// Acento e pontuacao ficam de fora de proposito: sao sinal de conteudo, nao ruido de digitacao.
export function normalizarEnunciado(enunciado: string): string {
  return enunciado.trim().toLowerCase().replace(/\s+/g, " ");
}

export type ResultadoImport = {
  importadas: number;
  rejeitadas: LinhaRejeitada[];
  // aviso opcional: presente quando o CSV trouxe uma coluna "assunto" ignorada.
  aviso?: string;
};

// ---------------------------------------------------------------------------
// listarAssuntos(curso_id): assuntos do curso com contagem de questoes.
// ---------------------------------------------------------------------------
export async function listarAssuntos(cursoId: number): Promise<AssuntoResumo[]> {
  const assuntos = await prisma.assunto.findMany({
    where: { curso_id: cursoId },
    include: { _count: { select: { questoes: true } } },
    orderBy: { nome: "asc" },
  });
  return assuntos.map((a) => ({ id: a.id, nome: a.nome, qtd_questoes: a._count.questoes }));
}

// ---------------------------------------------------------------------------
// Deteccao e decodificacao de encoding (bytes -> string).
// Motivo: o Excel no Brasil salva CSV em windows-1252 (latin-1) por padrao. Se a
// rota decodifica os bytes como UTF-8 as cegas, os acentos viram U+FFFD (mojibake)
// antes do parser rodar. A decisao correta depende dos BYTES CRUS, entao a deteccao
// vive aqui e a rota entrega o arquivo cru (Uint8Array), nunca uma string ja decodificada.
// Estrategia: 1) BOM UTF-8/UTF-16 explicito manda; 2) se os bytes sao UTF-8 validos,
// decodifica UTF-8; 3) caso contrario, cai para windows-1252 (superset do latin-1 usado
// pelo Excel BR). windows-1252 nunca "falha" (todo byte mapeia), por isso e o fallback.
// ---------------------------------------------------------------------------

export type EncodingDetectado = "utf-8-bom" | "utf-8" | "utf-16" | "windows-1252";

// Verifica se a sequencia de bytes e UTF-8 valida (sem usar TextDecoder fatal, para
// nao depender de detalhes de plataforma). Percorre as sequencias multibyte.
function ehUtf8Valido(bytes: Uint8Array): boolean {
  let i = 0;
  const n = bytes.length;
  while (i < n) {
    const b = bytes[i];
    if (b <= 0x7f) {
      i++;
      continue;
    }
    let extras: number;
    let min: number;
    if (b >= 0xc2 && b <= 0xdf) {
      extras = 1;
      min = 0x80;
    } else if (b >= 0xe0 && b <= 0xef) {
      extras = 2;
      min = 0x800;
    } else if (b >= 0xf0 && b <= 0xf4) {
      extras = 3;
      min = 0x10000;
    } else {
      return false; // byte inicial invalido (inclui 0xc0/0xc1 e 0x80-0xbf soltos)
    }
    if (i + extras >= n) return false; // sequencia truncada
    let cp = b & (0x7f >> extras);
    for (let k = 1; k <= extras; k++) {
      const cb = bytes[i + k];
      if (cb < 0x80 || cb > 0xbf) return false; // continuacao invalida
      cp = (cp << 6) | (cb & 0x3f);
    }
    if (cp < min) return false; // overlong
    if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return false; // fora do range / surrogate
    i += extras + 1;
  }
  return true;
}

// Decodifica bytes para string escolhendo o encoding por deteccao. Devolve o texto
// e o encoding usado (para diagnostico/teste). BOM e removido do texto resultante.
export function decodificarCSV(bytes: Uint8Array): { texto: string; encoding: EncodingDetectado } {
  // BOM UTF-16 (LE/BE): raro, mas o Excel as vezes exporta assim.
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { texto: new TextDecoder("utf-16le").decode(bytes.subarray(2)), encoding: "utf-16" };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { texto: new TextDecoder("utf-16be").decode(bytes.subarray(2)), encoding: "utf-16" };
  }
  // BOM UTF-8: manda, e removido.
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { texto: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "utf-8-bom" };
  }
  // Sem BOM: se e UTF-8 valido, usa UTF-8; senao, windows-1252 (Excel BR).
  if (ehUtf8Valido(bytes)) {
    return { texto: new TextDecoder("utf-8").decode(bytes), encoding: "utf-8" };
  }
  return { texto: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252" };
}

// ---------------------------------------------------------------------------
// Parser CSV proprio (sem lib externa).
// Decisao: parser proprio em vez de papaparse. O formato e fechado e conhecido
// (11 colunas), entao evitar dependencia nova reduz superficie de build e da
// controle total sobre deteccao de separador, BOM e aspas. Trata: aspas duplas
// com escape "", virgula ou ponto-e-virgula dentro de campo entre aspas, quebra de
// linha CRLF/LF, BOM UTF-8, e campo MULTILINHA entre aspas (parser por caractere,
// nao split por linha) para suportar celulas do Excel com quebra interna.
// ---------------------------------------------------------------------------

// Remove BOM UTF-8 se presente (defesa extra: decodificarCSV ja remove, mas
// parsearCSV pode ser chamado direto com texto que ainda tenha o BOM).
function removerBOM(texto: string): string {
  return texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto;
}

// Detecta o separador (virgula ou ponto-e-virgula) pela primeira linha (header),
// contando ocorrencias fora de aspas. Empate ou zero: assume virgula.
function detectarSeparador(primeiraLinha: string): "," | ";" {
  let virgulas = 0;
  let pontoVirgulas = 0;
  let dentroAspas = false;
  for (let i = 0; i < primeiraLinha.length; i++) {
    const ch = primeiraLinha[i];
    if (ch === '"') {
      dentroAspas = !dentroAspas;
    } else if (!dentroAspas && ch === ",") {
      virgulas++;
    } else if (!dentroAspas && ch === ";") {
      pontoVirgulas++;
    }
  }
  return pontoVirgulas > virgulas ? ";" : ",";
}

// Parser de CSV completo: devolve matriz de linhas (cada linha = array de campos).
// Respeita aspas (campo entre aspas pode conter separador e quebra de linha; "" = aspas literal).
export function parsearCSV(conteudo: string): string[][] {
  const texto = removerBOM(conteudo);

  // extrai a primeira linha "logica" so para detectar separador (ate a primeira
  // quebra fora de aspas). Simplificacao: header nao costuma ter campos multilinha.
  let cabecalhoBruto = "";
  {
    let dentroAspas = false;
    for (let i = 0; i < texto.length; i++) {
      const ch = texto[i];
      if (ch === '"') dentroAspas = !dentroAspas;
      if (!dentroAspas && (ch === "\n" || ch === "\r")) break;
      cabecalhoBruto += ch;
    }
  }
  const sep = detectarSeparador(cabecalhoBruto);

  const linhas: string[][] = [];
  let campoAtual = "";
  let linhaAtual: string[] = [];
  let dentroAspas = false;
  let iniciouLinha = false;

  const fecharCampo = () => {
    linhaAtual.push(campoAtual);
    campoAtual = "";
  };
  const fecharLinha = () => {
    fecharCampo();
    linhas.push(linhaAtual);
    linhaAtual = [];
    iniciouLinha = false;
  };

  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];

    if (dentroAspas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          campoAtual += '"';
          i++; // consome a aspa escapada
        } else {
          dentroAspas = false;
        }
      } else {
        campoAtual += ch;
      }
      continue;
    }

    if (ch === '"') {
      dentroAspas = true;
      iniciouLinha = true;
      continue;
    }
    if (ch === sep) {
      fecharCampo();
      iniciouLinha = true;
      continue;
    }
    if (ch === "\r") {
      // trata \r\n como uma unica quebra; \r sozinho tambem quebra
      if (texto[i + 1] === "\n") i++;
      fecharLinha();
      continue;
    }
    if (ch === "\n") {
      fecharLinha();
      continue;
    }
    campoAtual += ch;
    iniciouLinha = true;
  }

  // ultima linha sem quebra final
  if (iniciouLinha || campoAtual.length > 0 || linhaAtual.length > 0) {
    fecharLinha();
  }

  return linhas;
}

// Colunas canonicas esperadas no header (ordem canonica, mas aceitamos qualquer ordem).
const COLUNAS_OBRIGATORIAS = [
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
const COLUNA_FONTE = "fonte";
const COLUNA_ASSUNTO = "assunto";
// R6 · duas colunas OPCIONAIS no header. Ausentes, o arquivo se comporta exatamente como
// antes (tudo multipla escolha): compatibilidade retroativa total com os CSVs ja em uso.
const COLUNA_TIPO = "tipo";
const COLUNA_RESPOSTA_ESPERADA = "resposta_esperada";
// R6 · nome do arquivo de imagem dentro do .zip (ex: q12.png). Vale para os dois tipos.
// Num CSV puro (sem zip) a coluna preenchida rejeita a linha: nao ha de onde tirar os bytes.
const COLUNA_IMAGEM = "imagem";

// Valores aceitos na coluna tipo (case-insensitive). Vazio = multipla escolha.
const MAPA_TIPO: Record<string, TipoQuestao> = {
  multipla_escolha: TipoQuestao.multipla_escolha,
  discursiva: TipoQuestao.discursiva,
};

// Normaliza cabecalho: trim + lowercase.
function normalizarChave(s: string): string {
  return s.trim().toLowerCase();
}

// Mapa correta -> ordem da alternativa (1-4). Case-insensitive.
const MAPA_CORRETA: Record<string, number> = { a: 1, b: 2, c: 3, d: 4 };

type LinhaValida = {
  enunciado: string;
  fonte: string | null;
  // R6 · tipo da questao da linha. Discursiva vem com alternativas vazias e
  // resposta_esperada preenchida; multipla escolha, o contrario.
  tipo: TipoQuestao;
  resposta_esperada: string | null;
  // R6 · imagem vinda do .zip, ja validada (magic bytes + tamanho). Gravada no disco
  // DEPOIS do commit, quando a questao ja tem id (o nome no volume e <id>.<ext>).
  imagem: { bytes: Uint8Array; ext: FormatoImagem["ext"] } | null;
  alternativas: { ordem: number; texto: string; justificativa: string; correta: boolean }[];
};

// R6 · imagens extraidas do .zip, indexadas pelo NOME do arquivo em minusculas (o caminho
// dentro do zip e ignorado de proposito: a planilha referencia so o nome).
export type ImagensDoPacote = Map<string, Uint8Array>;

// ---------------------------------------------------------------------------
// importarCSV(professor, assunto_id, conteudo)
// - valida que o assunto existe e pertence ao curso que o professor administra
//   (professor -> alguma turma -> materia -> curso; o assunto tem que ser desse curso).
// - parseia o CSV, valida linha a linha, e importa transacional por questao valida.
// - linhas invalidas entram em rejeitadas SEM abortar o import das validas.
// - R5: linha cujo enunciado normalizado ja existe NO MESMO ASSUNTO (no banco ou antes no
//   proprio arquivo) e rejeitada como duplicata, para a planilha reenviada nao clonar o banco.
// ---------------------------------------------------------------------------
export async function importarCSV(
  professorId: number,
  assuntoId: number,
  // aceita bytes crus (caminho da rota, para deteccao de encoding correta) ou string
  // ja decodificada (conveniencia em testes de unidade). Bytes sao decodificados aqui.
  entrada: Uint8Array | string,
  // R6 · imagens do .zip. undefined = import de CSV puro (a coluna imagem, se preenchida,
  // rejeita a linha porque nao ha arquivo de onde tirar os bytes).
  imagens?: ImagensDoPacote,
): Promise<ResultadoImport> {
  const conteudo =
    typeof entrada === "string" ? entrada : decodificarCSV(entrada).texto;
  // assunto tem que existir
  const assunto = await prisma.assunto.findUnique({ where: { id: assuntoId } });
  if (!assunto) {
    throw new ErroQuestao("Assunto não encontrado", 404);
  }

  // autoridade: o professor precisa administrar ao menos uma turma cujo curso
  // seja o mesmo curso do assunto. Evita importar questao para curso alheio.
  const turmaDoCurso = await prisma.turma.findFirst({
    where: { professor_id: professorId, materia: { curso_id: assunto.curso_id } },
    select: { id: true },
  });
  if (!turmaDoCurso) {
    throw new ErroQuestao("Assunto fora dos cursos que você administra", 403);
  }

  // R5 · indice de enunciados que JA existem neste assunto, para rejeitar duplicata.
  // Uma consulta so antes do laco (o banco de um assunto e pequeno) em vez de um SELECT
  // por linha. Chave = enunciado normalizado; valor = id da questao ja cadastrada.
  const jaNoBanco = new Map<string, number>();
  for (const q of await prisma.questao.findMany({
    where: { assunto_id: assuntoId },
    select: { id: true, enunciado: true },
  })) {
    const chave = normalizarEnunciado(q.enunciado);
    if (!jaNoBanco.has(chave)) jaNoBanco.set(chave, q.id);
  }

  const linhas = parsearCSV(conteudo);

  // linha 0 = header. Sem header ou arquivo vazio: erro de arquivo (nao rejeicao de linha).
  if (linhas.length === 0 || linhas.every((l) => l.every((c) => c.trim() === ""))) {
    throw new ErroQuestao("O arquivo CSV está vazio", 422);
  }

  const header = linhas[0].map(normalizarChave);

  // indice de cada coluna pelo nome (aceita qualquer ordem)
  const indice: Record<string, number> = {};
  header.forEach((nome, i) => {
    if (!(nome in indice)) indice[nome] = i; // primeira ocorrencia vence
  });

  // valida presenca das colunas obrigatorias
  const faltando = COLUNAS_OBRIGATORIAS.filter((c) => !(c in indice));
  if (faltando.length > 0) {
    throw new ErroQuestao(`Colunas obrigatórias ausentes no cabeçalho: ${faltando.join(", ")}`, 422);
  }

  // arquivo so com cabecalho (nenhuma linha de dados nao-vazia): erro claro, nao "0 importadas"
  // silencioso. Distingue o caso vazio-total (acima) do caso "so header".
  const temLinhaDeDados = linhas
    .slice(1)
    .some((l) => l.some((c) => c.trim() !== ""));
  if (!temLinhaDeDados) {
    throw new ErroQuestao("O arquivo tem cabeçalho mas nenhuma questão", 422);
  }

  const temColunaAssunto = COLUNA_ASSUNTO in indice;
  const temFonte = COLUNA_FONTE in indice;
  // R6 · colunas novas, todas opcionais (arquivo antigo nem sabe que elas existem).
  const temTipo = COLUNA_TIPO in indice;
  const temRespostaEsperada = COLUNA_RESPOSTA_ESPERADA in indice;
  const temImagem = COLUNA_IMAGEM in indice;
  // nomes de imagem do zip que alguma linha referenciou (o resto vira aviso de orfa).
  const imagensUsadas = new Set<string>();

  const campo = (linha: string[], nome: string): string => {
    const idx = indice[nome];
    return idx === undefined ? "" : (linha[idx] ?? "").trim();
  };

  const rejeitadas: LinhaRejeitada[] = [];
  const validas: LinhaValida[] = [];
  // R5 · enunciados aceitos nesta MESMA planilha, para pegar a duplicata interna do arquivo
  // (que ainda nao tem id, entao a mensagem aponta a linha em vez da questao).
  const jaNoArquivo = new Map<string, number>();

  // linhas de dados: da segunda em diante. Numero de linha reportado e 1-based no
  // arquivo (header = linha 1), entao a primeira linha de dados e a linha 2.
  for (let i = 1; i < linhas.length; i++) {
    const linhaArr = linhas[i];
    const numeroLinha = i + 1;

    // linha totalmente em branco: ignora sem rejeitar (comum no fim do arquivo).
    if (linhaArr.every((c) => c.trim() === "")) continue;

    const enunciado = campo(linhaArr, "enunciado");
    const alternativas = [
      campo(linhaArr, "alternativa_a"),
      campo(linhaArr, "alternativa_b"),
      campo(linhaArr, "alternativa_c"),
      campo(linhaArr, "alternativa_d"),
    ];
    const justificativas = [
      campo(linhaArr, "justificativa_a"),
      campo(linhaArr, "justificativa_b"),
      campo(linhaArr, "justificativa_c"),
      campo(linhaArr, "justificativa_d"),
    ];
    const corretaBruta = campo(linhaArr, "correta").toLowerCase();
    const fonte = temFonte ? campo(linhaArr, "fonte") : "";
    // R6 · colunas novas. Sem a coluna tipo (ou com ela vazia), a linha e multipla escolha.
    const tipoBruto = temTipo ? campo(linhaArr, COLUNA_TIPO).toLowerCase() : "";
    const respostaEsperada = temRespostaEsperada
      ? campo(linhaArr, COLUNA_RESPOSTA_ESPERADA)
      : "";

    // validacao linha a linha
    if (enunciado === "") {
      rejeitadas.push({ linha: numeroLinha, motivo: "Enunciado vazio" });
      continue;
    }

    // R5 · duplicata no import: mesmo enunciado normalizado, mesmo assunto. Rejeita a LINHA
    // (o resto do arquivo entra normal), primeiro contra o banco e depois contra a propria
    // planilha. Vale igual para CSV e para .zip, que reusa este mesmo caminho.
    const chaveEnunciado = normalizarEnunciado(enunciado);
    const idDuplicado = jaNoBanco.get(chaveEnunciado);
    if (idDuplicado !== undefined) {
      rejeitadas.push({
        linha: numeroLinha,
        motivo: `duplicada da questão ${idDuplicado}`,
      });
      continue;
    }
    const linhaDuplicada = jaNoArquivo.get(chaveEnunciado);
    if (linhaDuplicada !== undefined) {
      rejeitadas.push({
        linha: numeroLinha,
        motivo: `duplicada da linha ${linhaDuplicada} deste arquivo`,
      });
      continue;
    }
    // o registro do enunciado desta linha e feito so quando ela e ACEITA (mais abaixo,
    // junto do push em `validas`): linha rejeitada por outro motivo nao entra no banco,
    // logo nao pode fazer uma linha posterior identica parecer duplicata.

    const tipoLinha = tipoBruto === "" ? TipoQuestao.multipla_escolha : MAPA_TIPO[tipoBruto];
    if (!tipoLinha) {
      rejeitadas.push({
        linha: numeroLinha,
        motivo: `Coluna tipo inválida (esperado multipla_escolha ou discursiva): "${campo(linhaArr, COLUNA_TIPO)}"`,
      });
      continue;
    }

    // R6 · imagem da linha (opcional, vale para os dois tipos). So existe no fluxo .zip:
    // o CSV traz o NOME do arquivo e os bytes vem do pacote. Falha aqui rejeita a LINHA,
    // sem abortar as demais.
    const nomeImagem = temImagem ? campo(linhaArr, COLUNA_IMAGEM) : "";
    let imagemDaLinha: LinhaValida["imagem"] = null;
    if (nomeImagem !== "") {
      if (!imagens) {
        rejeitadas.push({
          linha: numeroLinha,
          motivo: `Coluna imagem preenchida ("${nomeImagem}"): envie um .zip contendo as imagens`,
        });
        continue;
      }
      // casa por NOME do arquivo, case-insensitive, ignorando o caminho dentro do zip.
      const chaveImagem = (nomeImagem.split(/[\\/]/).pop() ?? "").trim().toLowerCase();
      const bytesImagem = imagens.get(chaveImagem);
      if (!bytesImagem) {
        rejeitadas.push({
          linha: numeroLinha,
          motivo: `Imagem "${nomeImagem}" não está no .zip`,
        });
        continue;
      }
      if (bytesImagem.byteLength > IMAGEM_TAMANHO_MAXIMO_BYTES) {
        rejeitadas.push({
          linha: numeroLinha,
          motivo: `Imagem "${nomeImagem}" passa do limite de 2MB`,
        });
        continue;
      }
      const formatoImagem = detectarFormatoImagem(bytesImagem);
      if (!formatoImagem) {
        rejeitadas.push({
          linha: numeroLinha,
          motivo: `Imagem "${nomeImagem}" inválida (use JPG, PNG ou WebP)`,
        });
        continue;
      }
      imagensUsadas.add(chaveImagem);
      imagemDaLinha = { bytes: bytesImagem, ext: formatoImagem.ext };
    }

    // R6 · caminho da DISCURSIVA: exige resposta_esperada e proibe os campos de alternativa
    // (linha meio-preenchida quase sempre e erro de planilha, entao rejeita com motivo claro).
    if (tipoLinha === TipoQuestao.discursiva) {
      if (respostaEsperada === "") {
        rejeitadas.push({
          linha: numeroLinha,
          motivo: temRespostaEsperada
            ? "Resposta esperada vazia (obrigatória na questão discursiva)"
            : 'Questão discursiva exige a coluna "resposta_esperada" no cabeçalho',
        });
        continue;
      }
      const temCampoDeAlternativa =
        alternativas.some((a) => a !== "") ||
        justificativas.some((j) => j !== "") ||
        campo(linhaArr, "correta") !== "";
      if (temCampoDeAlternativa) {
        rejeitadas.push({
          linha: numeroLinha,
          motivo:
            "Questão discursiva não pode ter alternativas, justificativas ou coluna correta preenchidas",
        });
        continue;
      }
      jaNoArquivo.set(chaveEnunciado, numeroLinha); // R5 · duplicata interna do arquivo
      validas.push({
        enunciado,
        fonte: fonte === "" ? null : fonte,
        tipo: TipoQuestao.discursiva,
        resposta_esperada: respostaEsperada,
        imagem: imagemDaLinha,
        alternativas: [],
      });
      continue;
    }

    // Daqui para baixo, MULTIPLA ESCOLHA: regras inalteradas desde a v1.
    const altVazia = alternativas.findIndex((a) => a === "");
    if (altVazia !== -1) {
      const letra = ["A", "B", "C", "D"][altVazia];
      rejeitadas.push({ linha: numeroLinha, motivo: `Alternativa ${letra} vazia` });
      continue;
    }
    const ordemCorreta = MAPA_CORRETA[corretaBruta];
    if (!ordemCorreta) {
      const valor = campo(linhaArr, "correta");
      rejeitadas.push({
        linha: numeroLinha,
        motivo:
          valor === ""
            ? "Coluna correta vazia (esperado A, B, C ou D)"
            : `Coluna correta inválida (esperado A, B, C ou D): "${valor}"`,
      });
      continue;
    }
    const justVazia = justificativas.findIndex((j) => j === "");
    if (justVazia !== -1) {
      const letra = ["A", "B", "C", "D"][justVazia];
      rejeitadas.push({ linha: numeroLinha, motivo: `Justificativa ${letra} vazia` });
      continue;
    }

    jaNoArquivo.set(chaveEnunciado, numeroLinha); // R5 · duplicata interna do arquivo
    validas.push({
      enunciado,
      fonte: fonte === "" ? null : fonte,
      tipo: TipoQuestao.multipla_escolha,
      resposta_esperada: null,
      imagem: imagemDaLinha,
      alternativas: alternativas.map((texto, idx) => ({
        ordem: idx + 1,
        texto,
        justificativa: justificativas[idx],
        correta: idx + 1 === ordemCorreta,
      })),
    });
  }

  // import transacional por questao (questao + 4 alternativas com ordem 1-4).
  // Uma transacao unica cobre todas as validas; alternativas criadas junto (nested create).
  let importadas = 0;
  // R6 · imagens sao gravadas no volume DEPOIS do commit: o nome no disco e <id>.<ext> e o
  // id so existe apos o insert. Escrever arquivo dentro da transacao alongaria o lock a toa.
  const imagensAGravar: { questaoId: number; bytes: Uint8Array; ext: string }[] = [];
  if (validas.length > 0) {
    await prisma.$transaction(async (tx) => {
      for (const q of validas) {
        const criada = await tx.questao.create({
          data: {
            assunto_id: assuntoId,
            enunciado: q.enunciado,
            tipo: q.tipo,
            fonte: q.fonte,
            // R6 · discursiva nasce sem alternativas e com o guia de correcao.
            resposta_esperada: q.resposta_esperada,
            ...(q.alternativas.length > 0
              ? { alternativas: { create: q.alternativas } }
              : {}),
          },
          select: { id: true },
        });
        if (q.imagem) {
          imagensAGravar.push({
            questaoId: criada.id,
            bytes: q.imagem.bytes,
            ext: q.imagem.ext,
          });
        }
        importadas++;
      }
    });
  }

  const avisos: string[] = [];
  if (temColunaAssunto) {
    avisos.push('A coluna "assunto" do CSV foi ignorada: o assunto vem do seletor da tela.');
  }

  // grava as imagens e liga cada uma a sua questao (mesmo padrao do upload manual da UI).
  let imagensComFalha = 0;
  if (imagensAGravar.length > 0) {
    const storage = getStorage();
    for (const img of imagensAGravar) {
      const url = `questoes/${img.questaoId}.${img.ext}`;
      try {
        await storage.salvar(url, img.bytes, MIME_POR_EXTENSAO[img.ext] ?? "application/octet-stream");
        await prisma.questao.update({
          where: { id: img.questaoId },
          data: { imagem_url: url },
        });
      } catch {
        // a questao entra sem imagem em vez de derrubar o import inteiro.
        imagensComFalha++;
      }
    }
  }
  if (imagensComFalha > 0) {
    avisos.push(
      `${imagensComFalha} imagem(ns) não puderam ser salvas: a questão foi importada sem imagem.`,
    );
  }

  // imagens que vieram no zip e nenhuma linha referenciou: ignoradas, mas avisadas.
  if (imagens) {
    const orfas = Array.from(imagens.keys()).filter((nome) => !imagensUsadas.has(nome));
    if (orfas.length > 0) {
      avisos.push(
        `${orfas.length} imagem(ns) do .zip não foram referenciadas por nenhuma linha e foram ignoradas: ${orfas.join(", ")}.`,
      );
    }
  }

  const resultado: ResultadoImport = { importadas, rejeitadas };
  if (avisos.length > 0) resultado.aviso = avisos.join(" · ");
  return resultado;
}

// ===========================================================================
// R6 · IMPORT EM LOTE COM IMAGENS (.zip) · contrato v1.8.
// O pacote e um .zip com UM arquivo .csv (raiz ou unica entrada .csv) e as imagens
// referenciadas pela coluna `imagem` (raiz ou subpasta; casamento por nome de arquivo,
// case-insensitive, ignorando o caminho). O CSV puro continua funcionando igual.
// Lib de zip: adm-zip (API sincrona simples, leitura em memoria; o pacote e pequeno por
// contrato). Protecoes contra pacote hostil: tamanho, numero de entradas e path traversal.
// ===========================================================================
export const ZIP_TAMANHO_MAXIMO_BYTES = 50 * 1024 * 1024; // 50MB
export const ZIP_MAXIMO_ENTRADAS = 500;

// PK\x03\x04 · assinatura de arquivo zip (a rota decide o fluxo pelos bytes, nao pelo nome).
export function ehZipPorMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

// Entrada suspeita: caminho absoluto ou com ".." em qualquer segmento (zip slip).
function caminhoDeEntradaPerigoso(nome: string): boolean {
  const normalizado = nome.replace(/\\/g, "/");
  if (normalizado.startsWith("/")) return true;
  if (/^[A-Za-z]:/.test(normalizado)) return true;
  return normalizado.split("/").some((parte) => parte === "..");
}

export async function importarPacoteZip(
  professorId: number,
  assuntoId: number,
  bytes: Uint8Array,
): Promise<ResultadoImport> {
  if (bytes.byteLength > ZIP_TAMANHO_MAXIMO_BYTES) {
    throw new ErroQuestao("O .zip passa do limite de 50MB", 413);
  }

  const AdmZip = (await import("adm-zip")).default;
  let entradas: { entryName: string; isDirectory: boolean; getData: () => Buffer }[];
  try {
    entradas = new AdmZip(Buffer.from(bytes)).getEntries();
  } catch {
    throw new ErroQuestao("Não foi possível ler o arquivo .zip", 422);
  }

  if (entradas.length > ZIP_MAXIMO_ENTRADAS) {
    throw new ErroQuestao(
      `O .zip tem entradas demais (limite de ${ZIP_MAXIMO_ENTRADAS})`,
      422,
    );
  }

  let csv: Uint8Array | null = null;
  const imagens: ImagensDoPacote = new Map();

  for (const entrada of entradas) {
    if (entrada.isDirectory) continue;
    if (caminhoDeEntradaPerigoso(entrada.entryName)) {
      throw new ErroQuestao(
        `Entrada com caminho inválido no .zip: "${entrada.entryName}"`,
        422,
      );
    }
    const nome = entrada.entryName.replace(/\\/g, "/").split("/").pop() ?? "";
    // lixo de compactador do macOS e arquivos ocultos nao entram no pacote.
    if (nome === "" || nome.startsWith(".") || entrada.entryName.startsWith("__MACOSX/")) {
      continue;
    }
    if (nome.toLowerCase().endsWith(".csv")) {
      if (csv !== null) {
        throw new ErroQuestao("O .zip tem mais de um arquivo .csv", 422);
      }
      csv = new Uint8Array(entrada.getData());
      continue;
    }
    imagens.set(nome.toLowerCase(), new Uint8Array(entrada.getData()));
  }

  if (csv === null) {
    throw new ErroQuestao("O .zip precisa conter um arquivo .csv", 422);
  }

  return importarCSV(professorId, assuntoId, csv, imagens);
}

// ---------------------------------------------------------------------------
// CSV template: header canonico + 2 linhas de exemplo. Usado por GET /api/questoes/template.
// Contrato v1.1: colunas = enunciado, alternativa_a..d, correta (A-D), justificativa_a..d,
// fonte (opcional). O assunto NAO vai no CSV (vem do seletor da tela). O template deve bater
// 100% com a lista "Formato do arquivo" da UI. Uma das linhas de exemplo traz aspas e virgula
// dentro do campo para educar o professor sobre o escape (campo entre aspas, "" = aspa literal).
// Separador virgula; BOM UTF-8 + CRLF para abrir corretamente no Excel BR.
// ---------------------------------------------------------------------------

// Coloca o campo entre aspas quando contem separador, aspas ou quebra de linha.
function citarCampoCSV(valor: string): string {
  return /[",\n\r;]/.test(valor) ? '"' + valor.replace(/"/g, '""') + '"' : valor;
}

export function gerarTemplateCSV(): string {
  // R6 · o template passa a trazer as colunas novas (tipo e resposta_esperada) e uma linha de
  // exemplo de CADA tipo. As colunas continuam opcionais no import: CSV antigo, sem elas,
  // importa como multipla escolha exatamente como antes.
  const header = [
    ...COLUNAS_OBRIGATORIAS,
    COLUNA_FONTE,
    COLUNA_TIPO,
    COLUNA_RESPOSTA_ESPERADA,
    COLUNA_IMAGEM,
  ].join(",");
  // exemplo 1 (multipla escolha): campos com virgula (exigem aspas) para demonstrar o escape.
  const exemplo1 = [
    "Qual estrutura de dados é mais adequada para uma fila de prioridade?",
    "Lista encadeada",
    "Heap binário",
    "Pilha",
    "Array não ordenado",
    "B",
    "Inserção ordenada em lista é O(n), ineficiente.",
    "Correto: inserção e remoção do máximo em O(log n).",
    "Pilha é LIFO, não respeita prioridade.",
    "Remoção do máximo em array não ordenado exige busca linear.",
    "ENADE 2023",
    "multipla_escolha",
    "",
    "",
  ].map(citarCampoCSV).join(",");
  // exemplo 2 (discursiva): alternativas, justificativas e correta VAZIAS, resposta_esperada
  // preenchida. Mostra tambem aspas literais ("") dentro de um campo entre aspas.
  const exemplo2 = [
    'Explique por que a notação O grande descarta constantes na expressão "3n + 5".',
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "Cormen, cap. 3",
    "discursiva",
    'Espera-se que o aluno diga que a análise assintótica olha o crescimento no limite, então constantes e termos menores somem e sobra "n".',
    // coluna imagem vazia de proposito: preenchida, ela so funciona no import por .zip
    // (o CSV traz o NOME do arquivo, e os bytes vem do pacote). Assim o template baixado
    // continua importavel como CSV puro, sem linha rejeitada.
    "",
  ].map(citarCampoCSV).join(",");
  // BOM UTF-8 + CRLF para abrir corretamente no Excel
  return "﻿" + header + "\r\n" + exemplo1 + "\r\n" + exemplo2 + "\r\n";
}

// ===========================================================================
// CRUD do banco de questoes (contrato v1.4, onda 2)
// ===========================================================================
// Escopo (autoridade no servidor): o professor so enxerga e mexe em questao cujo ASSUNTO
// pertence a um curso onde ele administra ao menos uma turma. Mesma regra ja aplicada no
// import (importarCSV), agora reusada por listar/detalhar/editar/excluir.
// Preservacao de historico: questao ja usada em alguma prova nao pode ser editada nem
// excluida (409). Editar mudaria retroativamente o gabarito de provas ja aplicadas, e
// excluir apagaria a questao de correcoes e estatisticas existentes.

export const QUESTOES_POR_PAGINA = 20;

// Limite de caracteres do enunciado na LISTA (o detalhe devolve o enunciado inteiro).
// Truncar no servidor evita trafegar enunciados longos so para a UI cortar depois.
const LIMITE_ENUNCIADO_LISTA = 180;

export type QuestaoLista = {
  id: number;
  enunciado: string; // truncado em LIMITE_ENUNCIADO_LISTA
  assunto: string;
  fonte: string | null;
  usada_em_provas: number;
  // R6 · tipos de questao e imagem. tem_imagem evita expor o caminho no disco.
  tipo: TipoQuestao;
  tem_imagem: boolean;
};

// Envelope da lista paginada: alem dos itens do contrato, carrega o total e a pagina
// resolvida pelo servidor (a UI precisa deles para render "pagina X de Y" e desabilitar
// os botoes de navegacao sem adivinhar pelo tamanho do array).
export type ListaQuestoes = {
  questoes: QuestaoLista[];
  total: number;
  pagina: number;
  paginas: number;
  por_pagina: number;
};

export type AlternativaDetalhe = {
  id: number;
  ordem: number;
  texto: string;
  correta: boolean;
  justificativa: string;
};

export type QuestaoDetalhe = {
  id: number;
  enunciado: string;
  assunto_id: number;
  assunto: string;
  fonte: string | null;
  usada_em_provas: number;
  tipo: TipoQuestao;
  tem_imagem: boolean;
  // so em discursiva (guia de correcao do professor); null em multipla escolha.
  resposta_esperada: string | null;
  // vazio em discursiva.
  alternativas: AlternativaDetalhe[];
};

// Edicao: multipla escolha manda as 4 alternativas e a correta; discursiva manda a
// resposta_esperada. O tipo NAO muda na edicao (questao nasce com o tipo dela).
export type DadosEdicaoQuestao = {
  assunto_id: number;
  enunciado: string;
  fonte: string | null;
  correta?: number; // ordem da alternativa correta (1-4), so multipla escolha
  alternativas?: { ordem: number; texto: string; justificativa: string }[];
  resposta_esperada?: string; // so discursiva
};

function truncarEnunciado(texto: string): string {
  if (texto.length <= LIMITE_ENUNCIADO_LISTA) return texto;
  return texto.slice(0, LIMITE_ENUNCIADO_LISTA).trimEnd() + "...";
}

// Cursos onde o professor administra ao menos uma turma. Base de todo o escopo do CRUD.
async function cursosDoProfessor(professorId: number): Promise<number[]> {
  const turmas = await prisma.turma.findMany({
    where: { professor_id: professorId },
    select: { materia: { select: { curso_id: true } } },
  });
  return Array.from(new Set(turmas.map((t) => t.materia.curso_id)));
}

// Assuntos de todos os cursos que o professor administra (alimenta o filtro da tela
// "Banco de questoes", que e transversal as turmas e nao tem um curso_id no contexto).
export async function listarAssuntosDoProfessor(professorId: number): Promise<AssuntoResumo[]> {
  const cursos = await cursosDoProfessor(professorId);
  if (cursos.length === 0) return [];
  const assuntos = await prisma.assunto.findMany({
    where: { curso_id: { in: cursos } },
    include: { _count: { select: { questoes: true } } },
    orderBy: { nome: "asc" },
  });
  return assuntos.map((a) => ({ id: a.id, nome: a.nome, qtd_questoes: a._count.questoes }));
}

// Mensagem unica do 409, com a saida sugerida (criar nova questao em vez de editar).
function mensagemQuestaoEmUso(acao: "editada" | "excluída", usos: number): string {
  const quantidade = Math.max(usos, 1);
  const provas = quantidade === 1 ? "1 prova" : `${quantidade} provas`;
  return `Esta questão já foi usada em ${provas} e não pode ser ${acao}. Para preservar o histórico das provas aplicadas, crie uma nova questão a partir dela.`;
}

// Carrega a questao com o que os guards precisam e valida escopo do professor.
async function questaoNoEscopo(professorId: number, questaoId: number) {
  const questao = await prisma.questao.findUnique({
    where: { id: questaoId },
    include: {
      assunto: { select: { id: true, nome: true, curso_id: true } },
      alternativas: { orderBy: { ordem: "asc" } },
      _count: { select: { prova_questoes: true, respostas: true } },
    },
  });
  if (!questao) {
    throw new ErroQuestao("Questão não encontrada", 404);
  }
  const cursos = await cursosDoProfessor(professorId);
  if (!cursos.includes(questao.assunto.curso_id)) {
    throw new ErroQuestao("Questão fora dos cursos que você administra", 403);
  }
  return { questao, cursos };
}

// ---------------------------------------------------------------------------
// GET /api/questoes · lista paginada, filtro opcional por assunto e busca por texto.
// ---------------------------------------------------------------------------
export async function listarQuestoes(
  professorId: number,
  filtros: { assunto_id?: number; busca?: string; pagina?: number },
): Promise<ListaQuestoes> {
  const paginaPedida = Math.max(1, filtros.pagina ?? 1);
  const cursos = await cursosDoProfessor(professorId);
  if (cursos.length === 0) {
    return { questoes: [], total: 0, pagina: 1, paginas: 1, por_pagina: QUESTOES_POR_PAGINA };
  }

  // filtro por assunto tambem passa pelo escopo: filtrar por assunto de curso alheio e 403,
  // nao lista vazia (mesma regra do import).
  if (filtros.assunto_id !== undefined) {
    const assunto = await prisma.assunto.findUnique({
      where: { id: filtros.assunto_id },
      select: { curso_id: true },
    });
    if (!assunto) {
      throw new ErroQuestao("Assunto não encontrado", 404);
    }
    if (!cursos.includes(assunto.curso_id)) {
      throw new ErroQuestao("Assunto fora dos cursos que você administra", 403);
    }
  }

  const busca = (filtros.busca ?? "").trim();
  const where: Prisma.QuestaoWhereInput = {
    assunto:
      filtros.assunto_id !== undefined
        ? { id: filtros.assunto_id }
        : { curso_id: { in: cursos } },
    ...(busca !== "" ? { enunciado: { contains: busca, mode: "insensitive" as const } } : {}),
  };

  const total = await prisma.questao.count({ where });
  const paginas = Math.max(1, Math.ceil(total / QUESTOES_POR_PAGINA));
  // pagina fora do intervalo cai na ultima (evita tela vazia depois de excluir o ultimo item).
  const pagina = Math.min(paginaPedida, paginas);

  const registros = await prisma.questao.findMany({
    where,
    include: {
      assunto: { select: { nome: true } },
      _count: { select: { prova_questoes: true } },
    },
    orderBy: { id: "desc" },
    skip: (pagina - 1) * QUESTOES_POR_PAGINA,
    take: QUESTOES_POR_PAGINA,
  });

  return {
    questoes: registros.map((q) => ({
      id: q.id,
      enunciado: truncarEnunciado(q.enunciado),
      assunto: q.assunto.nome,
      fonte: q.fonte,
      usada_em_provas: q._count.prova_questoes,
      tipo: q.tipo,
      tem_imagem: q.imagem_url != null,
    })),
    total,
    pagina,
    paginas,
    por_pagina: QUESTOES_POR_PAGINA,
  };
}

// ---------------------------------------------------------------------------
// GET /api/questoes/:id · detalhe completo (alternativas com correta e justificativa).
// ---------------------------------------------------------------------------
export async function detalheQuestao(
  professorId: number,
  questaoId: number,
): Promise<QuestaoDetalhe> {
  const { questao } = await questaoNoEscopo(professorId, questaoId);
  return {
    id: questao.id,
    enunciado: questao.enunciado,
    assunto_id: questao.assunto.id,
    assunto: questao.assunto.nome,
    fonte: questao.fonte,
    usada_em_provas: questao._count.prova_questoes,
    tipo: questao.tipo,
    tem_imagem: questao.imagem_url != null,
    resposta_esperada: questao.resposta_esperada,
    alternativas: questao.alternativas.map((a) => ({
      id: a.id,
      ordem: a.ordem,
      texto: a.texto,
      correta: a.correta,
      justificativa: a.justificativa,
    })),
  };
}

// ---------------------------------------------------------------------------
// PUT /api/questoes/:id · edita enunciado, alternativas, correta, justificativas, fonte e
// assunto. 409 se a questao ja e usada em alguma prova.
// ---------------------------------------------------------------------------
export async function editarQuestao(
  professorId: number,
  questaoId: number,
  dados: DadosEdicaoQuestao,
): Promise<QuestaoDetalhe> {
  const { questao, cursos } = await questaoNoEscopo(professorId, questaoId);

  const usos = questao._count.prova_questoes;
  if (usos > 0 || questao._count.respostas > 0) {
    throw new ErroQuestao(mensagemQuestaoEmUso("editada", usos), 409);
  }

  // assunto de destino tambem precisa estar no escopo (mover questao para curso alheio e 403).
  const destino = await prisma.assunto.findUnique({
    where: { id: dados.assunto_id },
    select: { curso_id: true },
  });
  if (!destino) {
    throw new ErroQuestao("Assunto não encontrado", 404);
  }
  if (!cursos.includes(destino.curso_id)) {
    throw new ErroQuestao("Assunto fora dos cursos que você administra", 403);
  }

  // R6 · a edicao respeita o TIPO da questao (o tipo nasce com ela e nao muda aqui).
  if (questao.tipo === TipoQuestao.discursiva) {
    const esperada = (dados.resposta_esperada ?? "").trim();
    if (esperada === "") {
      throw new ErroQuestao("Informe a resposta esperada da questão discursiva", 400);
    }
    await prisma.questao.update({
      where: { id: questaoId },
      data: {
        assunto_id: dados.assunto_id,
        enunciado: dados.enunciado,
        fonte: dados.fonte,
        resposta_esperada: esperada,
      },
    });
    return detalheQuestao(professorId, questaoId);
  }

  const alternativas = dados.alternativas ?? [];
  if (alternativas.length !== 4 || dados.correta === undefined) {
    throw new ErroQuestao("A questão de múltipla escolha precisa de 4 alternativas e da correta", 400);
  }

  await prisma.$transaction(async (tx) => {
    await tx.questao.update({
      where: { id: questaoId },
      data: {
        assunto_id: dados.assunto_id,
        enunciado: dados.enunciado,
        fonte: dados.fonte,
      },
    });
    // Alternativas sao recriadas em vez de atualizadas uma a uma: o conjunto de ordens pode
    // mudar e nao ha resposta apontando para elas (a questao nao esta em prova nenhuma, o que
    // ja foi garantido pelo 409 acima).
    await tx.alternativa.deleteMany({ where: { questao_id: questaoId } });
    await tx.alternativa.createMany({
      data: alternativas.map((a) => ({
        questao_id: questaoId,
        ordem: a.ordem,
        texto: a.texto,
        justificativa: a.justificativa,
        correta: a.ordem === dados.correta,
      })),
    });
  });

  return detalheQuestao(professorId, questaoId);
}

// ---------------------------------------------------------------------------
// DELETE /api/questoes/:id · 409 se usada em alguma prova; senao apaga com as alternativas.
// ---------------------------------------------------------------------------
export async function excluirQuestao(professorId: number, questaoId: number): Promise<void> {
  const { questao } = await questaoNoEscopo(professorId, questaoId);

  const usos = questao._count.prova_questoes;
  if (usos > 0 || questao._count.respostas > 0) {
    throw new ErroQuestao(mensagemQuestaoEmUso("excluída", usos), 409);
  }

  await prisma.$transaction(async (tx) => {
    await tx.alternativa.deleteMany({ where: { questao_id: questaoId } });
    await tx.questao.delete({ where: { id: questaoId } });
  });
  // a imagem no volume acompanha a questao (nao deixa arquivo orfao no disco).
  await apagarArquivoImagem(questao.imagem_url);
}

// ---------------------------------------------------------------------------
// R5 · POST /api/questoes/:id/versao · "Criar nova versao" (contrato v1.10).
// Questao usada em prova fica travada para edicao (409) para nao mudar retroativamente o
// gabarito de provas ja aplicadas. A saida oferecida ate aqui era "crie uma nova questao a
// partir dela", que na pratica era redigitar tudo. Esta rota faz esse clone: nasce uma
// questao NOVA (id novo, zero usos, editavel) no MESMO assunto, com tipo, fonte, resposta
// esperada, alternativas e imagem copiadas. A questao original NAO e tocada.
// Enunciado: como a copia colidiria com a regra de duplicata do import (mesmo enunciado no
// mesmo assunto), ganha sufixo " (v2)" · " (v3)" · ... ate sobrar um livre.
// Nao exige que a questao esteja em uso: clonar uma questao livre e inofensivo, e travar
// isso so criaria um 409 a mais para a UI tratar sem ganho nenhum.
// ---------------------------------------------------------------------------
export async function criarVersaoQuestao(
  professorId: number,
  questaoId: number,
): Promise<QuestaoDetalhe> {
  const { questao } = await questaoNoEscopo(professorId, questaoId);

  const existentes = new Set(
    (
      await prisma.questao.findMany({
        where: { assunto_id: questao.assunto_id },
        select: { enunciado: true },
      })
    ).map((q) => normalizarEnunciado(q.enunciado)),
  );

  // tira um " (vN)" que ja esteja no fim para nao empilhar "(v2) (v3)" na terceira versao.
  const base = questao.enunciado.replace(/\s*\(v\d+\)\s*$/i, "").trim();
  let enunciado = questao.enunciado.trim();
  let versao = 2;
  while (existentes.has(normalizarEnunciado(enunciado))) {
    enunciado = `${base} (v${versao})`;
    versao++;
  }

  const criada = await prisma.questao.create({
    data: {
      assunto_id: questao.assunto_id,
      enunciado,
      tipo: questao.tipo,
      fonte: questao.fonte,
      resposta_esperada: questao.resposta_esperada,
      ...(questao.alternativas.length > 0
        ? {
            alternativas: {
              create: questao.alternativas.map((a) => ({
                ordem: a.ordem,
                texto: a.texto,
                justificativa: a.justificativa,
                correta: a.correta,
              })),
            },
          }
        : {}),
    },
    select: { id: true },
  });

  // imagem do enunciado: copia best-effort. Falhar aqui deixa a versao nova sem imagem,
  // o que o professor resolve reanexando; derrubar o clone inteiro seria pior.
  if (questao.imagem_url) {
    const ext = path.extname(questao.imagem_url).replace(".", "") || "jpg";
    const url = `questoes/${criada.id}.${ext}`;
    try {
      const storage = getStorage();
      const original = await storage.ler(questao.imagem_url);
      if (original) {
        await storage.salvar(url, original.bytes, original.contentType);
        await prisma.questao.update({ where: { id: criada.id }, data: { imagem_url: url } });
      }
    } catch {
      // segue sem imagem
    }
  }

  return detalheQuestao(professorId, criada.id);
}

// ===========================================================================
// R6 · TIPOS DE QUESTAO (discursiva) E IMAGEM · contrato v1.8
// ===========================================================================
// Criacao manual de questao pela UI (POST /api/questoes). O import por CSV continua criando
// SO multipla escolha e nao foi tocado: discursiva nasce apenas por aqui.
// Escopo: mesmo do CRUD (assunto de curso onde o professor administra ao menos uma turma).

export type DadosCriarQuestao =
  | {
      tipo: "multipla_escolha";
      assunto_id: number;
      enunciado: string;
      fonte: string | null;
      correta: number;
      alternativas: { ordem: number; texto: string; justificativa: string }[];
    }
  | {
      tipo: "discursiva";
      assunto_id: number;
      enunciado: string;
      fonte: string | null;
      resposta_esperada: string;
    };

export async function criarQuestao(
  professorId: number,
  dados: DadosCriarQuestao,
): Promise<QuestaoDetalhe> {
  const cursos = await cursosDoProfessor(professorId);
  const assunto = await prisma.assunto.findUnique({
    where: { id: dados.assunto_id },
    select: { curso_id: true },
  });
  if (!assunto) {
    throw new ErroQuestao("Assunto não encontrado", 404);
  }
  if (!cursos.includes(assunto.curso_id)) {
    throw new ErroQuestao("Assunto fora dos cursos que você administra", 403);
  }

  const criada =
    dados.tipo === "discursiva"
      ? await prisma.questao.create({
          data: {
            assunto_id: dados.assunto_id,
            enunciado: dados.enunciado,
            tipo: TipoQuestao.discursiva,
            fonte: dados.fonte,
            resposta_esperada: dados.resposta_esperada,
          },
          select: { id: true },
        })
      : await prisma.questao.create({
          data: {
            assunto_id: dados.assunto_id,
            enunciado: dados.enunciado,
            tipo: TipoQuestao.multipla_escolha,
            fonte: dados.fonte,
            alternativas: {
              create: dados.alternativas.map((a) => ({
                ordem: a.ordem,
                texto: a.texto,
                justificativa: a.justificativa,
                correta: a.ordem === dados.correta,
              })),
            },
          },
          select: { id: true },
        });

  return detalheQuestao(professorId, criada.id);
}

// ---------------------------------------------------------------------------
// Imagem da questao · camada de storage (getStorage) sob a chave uploads/questoes/<id>.<ext>
// (mesmo esquema dos materiais em PDF). O banco guarda SO o caminho relativo (imagem_url), que
// e exatamente a chave de storage; nunca os bytes. O driver (local ou R2) e transparente aqui.
// ---------------------------------------------------------------------------
export const IMAGEM_TAMANHO_MAXIMO_BYTES = 2 * 1024 * 1024; // 2MB

export type FormatoImagem = { mime: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp" };

// Deteccao por MAGIC BYTES: o content-type do multipart e informado pelo client e mente.
// JPEG: FF D8 FF · PNG: 89 50 4E 47 0D 0A 1A 0A · WebP: "RIFF"...."WEBP".
export function detectarFormatoImagem(bytes: Uint8Array): FormatoImagem | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length >= 8 && PNG.every((b, i) => bytes[i] === b)) {
    return { mime: "image/png", ext: "png" };
  }
  const RIFF = [0x52, 0x49, 0x46, 0x46];
  const WEBP = [0x57, 0x45, 0x42, 0x50];
  if (
    bytes.length >= 12 &&
    RIFF.every((b, i) => bytes[i] === b) &&
    WEBP.every((b, i) => bytes[8 + i] === b)
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

const MIME_POR_EXTENSAO: Record<string, FormatoImagem["mime"]> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

async function apagarArquivoImagem(url: string | null): Promise<void> {
  if (!url) return;
  // remover e idempotente no storage: arquivo ausente nao e erro.
  await getStorage().remover(url);
}

// POST /api/questoes/:id/imagem (professor do curso da questao) · substitui a imagem atual.
export async function salvarImagemQuestao(
  professorId: number,
  questaoId: number,
  arquivo: { bytes: Uint8Array },
): Promise<QuestaoDetalhe> {
  const { questao } = await questaoNoEscopo(professorId, questaoId);

  if (arquivo.bytes.byteLength === 0) {
    throw new ErroQuestao("Anexe uma imagem", 422);
  }
  if (arquivo.bytes.byteLength > IMAGEM_TAMANHO_MAXIMO_BYTES) {
    throw new ErroQuestao("Imagem maior que o limite de 2MB", 413);
  }
  const formato = detectarFormatoImagem(arquivo.bytes);
  if (!formato) {
    throw new ErroQuestao("Envie uma imagem JPG, PNG ou WebP", 422);
  }

  const anterior = questao.imagem_url;
  const url = `questoes/${questao.id}.${formato.ext}`;

  try {
    await getStorage().salvar(url, arquivo.bytes, formato.mime);
  } catch {
    throw new ErroQuestao("Não foi possível salvar a imagem", 500);
  }

  await prisma.questao.update({ where: { id: questao.id }, data: { imagem_url: url } });
  // troca de formato deixa o arquivo antigo (outra extensao) para tras: apaga.
  if (anterior && anterior !== url) await apagarArquivoImagem(anterior);

  return detalheQuestao(professorId, questaoId);
}

// DELETE /api/questoes/:id/imagem (professor do curso da questao).
export async function removerImagemQuestao(
  professorId: number,
  questaoId: number,
): Promise<QuestaoDetalhe> {
  const { questao } = await questaoNoEscopo(professorId, questaoId);
  if (questao.imagem_url) {
    await prisma.questao.update({ where: { id: questao.id }, data: { imagem_url: null } });
    await apagarArquivoImagem(questao.imagem_url);
  }
  return detalheQuestao(professorId, questaoId);
}

// GET /api/questoes/:id/imagem · serve o arquivo.
// AUTORIDADE: professor de turma do curso da questao OU aluno com tentativa cuja prova
// contem a questao. Qualquer outro usuario autenticado recebe 403.
export async function lerImagemQuestao(
  usuario: { id: number; tipo: "aluno" | "professor" },
  questaoId: number,
): Promise<{ bytes: Uint8Array; mime: string }> {
  const questao = await prisma.questao.findUnique({
    where: { id: questaoId },
    include: { assunto: { select: { curso_id: true } } },
  });
  if (!questao) {
    throw new ErroQuestao("Questão não encontrada", 404);
  }

  if (usuario.tipo === "professor") {
    const cursos = await cursosDoProfessor(usuario.id);
    if (!cursos.includes(questao.assunto.curso_id)) {
      throw new ErroQuestao("Questão fora dos cursos que você administra", 403);
    }
  } else {
    const tentativa = await prisma.tentativa.findFirst({
      where: {
        aluno_id: usuario.id,
        prova: { prova_questoes: { some: { questao_id: questaoId } } },
      },
      select: { id: true },
    });
    if (!tentativa) {
      throw new ErroQuestao("Imagem restrita a quem faz esta prova", 403);
    }
  }

  if (!questao.imagem_url) {
    throw new ErroQuestao("Esta questão não tem imagem", 404);
  }

  const arquivo = await getStorage().ler(questao.imagem_url);
  if (!arquivo) {
    throw new ErroQuestao("Arquivo da imagem não encontrado", 404);
  }
  return { bytes: arquivo.bytes, mime: arquivo.contentType };
}
