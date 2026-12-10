// Ajudantes de construcao de BYTES para os testes de unidade do importador.
// Ficam fora dos arquivos *.test.ts de proposito: o runner so coleta *.test.ts, entao este
// modulo e apenas biblioteca de apoio, nunca uma suite silenciosa.
//
// Motivo de existir: decodificarCSV decide o encoding olhando os BYTES CRUS. Testar essa
// decisao exige montar as sequencias na mao (BOM, UTF-16, windows-1252), porque uma string
// de TypeScript ja nasce decodificada e nao exercita nenhum ramo da deteccao.

// Texto em UTF-8 puro (sem BOM).
export function utf8(texto: string): Uint8Array {
  return new TextEncoder().encode(texto);
}

// Texto em UTF-8 precedido do BOM EF BB BF (o que o Excel escreve quando salva como
// "CSV UTF-8").
export function utf8ComBOM(texto: string): Uint8Array {
  const corpo = utf8(texto);
  const saida = new Uint8Array(corpo.length + 3);
  saida.set([0xef, 0xbb, 0xbf], 0);
  saida.set(corpo, 3);
  return saida;
}

// Texto em UTF-16 little endian com BOM FF FE.
export function utf16le(texto: string): Uint8Array {
  const saida = new Uint8Array(2 + texto.length * 2);
  saida[0] = 0xff;
  saida[1] = 0xfe;
  for (let i = 0; i < texto.length; i++) {
    const cp = texto.charCodeAt(i);
    saida[2 + i * 2] = cp & 0xff;
    saida[2 + i * 2 + 1] = cp >> 8;
  }
  return saida;
}

// Texto em UTF-16 big endian com BOM FE FF.
export function utf16be(texto: string): Uint8Array {
  const saida = new Uint8Array(2 + texto.length * 2);
  saida[0] = 0xfe;
  saida[1] = 0xff;
  for (let i = 0; i < texto.length; i++) {
    const cp = texto.charCodeAt(i);
    saida[2 + i * 2] = cp >> 8;
    saida[2 + i * 2 + 1] = cp & 0xff;
  }
  return saida;
}

// Texto em windows-1252 (latin-1), que e como o Excel BR salva CSV por padrao.
// Para os caracteres de Latin-1 (U+0000 a U+00FF) o byte e o proprio code point, o que cobre
// toda a acentuacao do portugues. Caractere fora dessa faixa nao e representavel e vira "?".
export function windows1252(texto: string): Uint8Array {
  const saida = new Uint8Array(texto.length);
  for (let i = 0; i < texto.length; i++) {
    const cp = texto.charCodeAt(i);
    saida[i] = cp <= 0xff ? cp : 0x3f;
  }
  return saida;
}
