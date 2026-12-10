// =============================================================================
// MODULO 8 · src/lib/utils.ts
// =============================================================================
// Formatacao usada pela UI (tamanho de arquivo, data, data e hora, e a ida e volta entre ISO
// em UTC e o valor de <input type="datetime-local">). Unidade pura.
//
// FUSO HORARIO: formatarData, formatarDataHora e isoParaDatetimeLocal dependem do fuso do
// processo. Para os testes nao dependerem da maquina de quem roda, os casos sensiveis a fuso
// sao escritos de forma INDEPENDENTE de fuso: constroem um Date a partir de componentes
// LOCAIS conhecidos e exigem que a saida mostre esses MESMOS componentes. E exatamente a
// propriedade que importa (o prazo e gravado em UTC e tem de aparecer na hora de quem le), e
// ela vale em qualquer fuso, com ou sem horario de verao.
//
// TECNICAS DE TESTE APLICADAS:
//   · Analise de valor limite · as fronteiras de formatarTamanho (zero, 1 byte, 1023, 1024,
//     um byte abaixo de 1MB, 1MB exato) e as entradas invalidas.
//   · Particionamento de equivalencia · classes de entrada de cx (string util, falsy de cada
//     tipo) e de formatarTamanho (KB x MB x invalido).
//   · Teste de ida e volta (round trip) · ISO para datetime-local e de volta.
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  cx,
  formatarTamanho,
  formatarData,
  formatarDataHora,
  isoParaDatetimeLocal,
} from "@/lib/utils";

describe("cx", () => {
  test("junta as classes com um espaco", () => {
    assert.equal(cx("botao", "primario"), "botao primario");
  });

  // PARTICIONAMENTO: cada valor falsy e uma classe de entrada que tem de sumir.
  test("descarta false, null, undefined e string vazia", () => {
    assert.equal(cx("a", false, null, undefined, "", "b"), "a b");
  });

  test("condicional desligada nao deixa espaco sobrando", () => {
    const ativo = false;
    assert.equal(cx("aba", ativo && "aba-ativa"), "aba");
  });

  test("valor limite: sem argumento nenhum devolve string vazia", () => {
    assert.equal(cx(), "");
  });

  test("valor limite: so valores falsy devolve string vazia", () => {
    assert.equal(cx(false, null, undefined, ""), "");
  });
});

describe("formatarTamanho", () => {
  // VALOR LIMITE: as tres fronteiras do formato.
  test("valor limite: zero e negativo devolvem 0 KB", () => {
    assert.equal(formatarTamanho(0), "0 KB");
    assert.equal(formatarTamanho(-1), "0 KB");
  });

  test("valor limite: 1 byte nunca arredonda para baixo ate 0 KB", () => {
    // o piso de 1 KB existe para a lista de materiais nunca mostrar "0 KB" num arquivo real.
    assert.equal(formatarTamanho(1), "1 KB");
  });

  test("valor limite: 1023 bytes e 1024 bytes exibem 1 KB", () => {
    assert.equal(formatarTamanho(1023), "1 KB");
    assert.equal(formatarTamanho(1024), "1 KB");
  });

  test("abaixo de 1 MB, a unidade e KB", () => {
    assert.equal(formatarTamanho(500 * 1024), "500 KB");
  });

  test("valor limite: 1 MB exato vira 1,0 MB (virgula decimal do pt-BR)", () => {
    assert.equal(formatarTamanho(1024 * 1024), "1,0 MB");
  });

  test("valor limite: um byte abaixo de 1 MB continua em KB", () => {
    assert.equal(formatarTamanho(1024 * 1024 - 1), "1024 KB");
  });

  test("acima de 1 MB usa uma casa decimal, com virgula", () => {
    assert.equal(formatarTamanho(Math.round(1.5 * 1024 * 1024)), "1,5 MB");
    assert.equal(formatarTamanho(Math.round(12.34 * 1024 * 1024)), "12,3 MB");
  });

  // PARTICIONAMENTO: entrada nao finita e uma classe propria.
  test("NaN e Infinity devolvem 0 KB em vez de lixo na tela", () => {
    assert.equal(formatarTamanho(Number.NaN), "0 KB");
    assert.equal(formatarTamanho(Number.POSITIVE_INFINITY), "0 KB");
  });
});

// Data construida a partir de componentes LOCAIS: o teste nao depende do fuso do processo.
const p = (n: number) => String(n).padStart(2, "0");

describe("formatarData", () => {
  test("mostra o dia local no formato dd/mm/aaaa", () => {
    const local = new Date(2026, 4, 1, 14, 30); // 1 de maio de 2026, 14:30 no fuso local
    assert.equal(formatarData(local.toISOString()), "01/05/2026");
  });

  test("dia e mes de um digito saem com zero a esquerda", () => {
    const local = new Date(2026, 0, 9, 12, 0);
    assert.equal(formatarData(local.toISOString()), "09/01/2026");
  });

  test("a saida sempre tem o formato dd/mm/aaaa", () => {
    const local = new Date(2026, 11, 31, 23, 0);
    assert.match(formatarData(local.toISOString()), /^\d{2}\/\d{2}\/\d{4}$/);
  });
});

describe("formatarDataHora", () => {
  test("mostra data e hora LOCAIS, nao as componentes UTC", () => {
    // este e o caso que importa: o prazo e gravado em UTC, mas o professor le no fuso dele.
    const local = new Date(2026, 4, 1, 14, 30);
    const saida = formatarDataHora(local.toISOString());
    assert.ok(saida.includes("01/05/2026"), `esperava a data local em ${saida}`);
    assert.ok(saida.includes("14:30"), `esperava a hora local 14:30 em ${saida}`);
  });

  test("meia-noite local aparece como 00:00 e nao como 24:00", () => {
    const local = new Date(2026, 4, 1, 0, 0);
    assert.ok(formatarDataHora(local.toISOString()).includes("00:00"));
  });

  test("a saida tem o formato dd/mm/aaaa hh:mm", () => {
    const local = new Date(2026, 6, 15, 9, 5);
    assert.match(formatarDataHora(local.toISOString()), /^\d{2}\/\d{2}\/\d{4},? \d{2}:\d{2}$/);
  });
});

describe("isoParaDatetimeLocal", () => {
  test("converte o instante para as componentes LOCAIS no formato do input", () => {
    const local = new Date(2026, 4, 1, 14, 30);
    assert.equal(isoParaDatetimeLocal(local.toISOString()), "2026-05-01T14:30");
  });

  test("preenche com zero a esquerda mes, dia, hora e minuto", () => {
    const local = new Date(2026, 0, 2, 3, 4);
    assert.equal(isoParaDatetimeLocal(local.toISOString()), "2026-01-02T03:04");
  });

  // ROUND TRIP: o valor do input, lido de volta como hora local, tem de dar o mesmo instante.
  test("round trip: ISO -> datetime-local -> Date local devolve o mesmo minuto", () => {
    const original = new Date(2026, 8, 30, 21, 45);
    const valorInput = isoParaDatetimeLocal(original.toISOString());
    const devolta = new Date(valorInput); // datetime-local sem fuso e lido como hora local
    assert.equal(devolta.getFullYear(), original.getFullYear());
    assert.equal(devolta.getMonth(), original.getMonth());
    assert.equal(devolta.getDate(), original.getDate());
    assert.equal(devolta.getHours(), original.getHours());
    assert.equal(devolta.getMinutes(), original.getMinutes());
  });

  test("a saida nunca carrega fuso nem segundos (o input nao aceita)", () => {
    const local = new Date(2026, 4, 1, 14, 30, 59);
    const saida = isoParaDatetimeLocal(local.toISOString());
    assert.match(saida, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    assert.ok(!saida.endsWith("Z"));
  });

  // VALOR LIMITE: entrada que nao e data.
  test("valor limite: ISO invalido devolve string vazia em vez de 'NaN-NaN-NaN'", () => {
    assert.equal(isoParaDatetimeLocal("nao e data"), "");
    assert.equal(isoParaDatetimeLocal(""), "");
  });

  test("a hora local difere da hora UTC sempre que o processo nao roda em UTC", () => {
    // teste consciente do ambiente: so afirma a diferenca quando ha deslocamento de fuso.
    // Assim o caso e util na maquina da equipe (America/Manaus) e nao falha num CI em UTC.
    const iso = "2026-05-01T15:00:00.000Z";
    const deslocamento = new Date(iso).getTimezoneOffset();
    const saida = isoParaDatetimeLocal(iso);
    if (deslocamento === 0) {
      assert.equal(saida, "2026-05-01T15:00");
    } else {
      assert.notEqual(saida, "2026-05-01T15:00");
    }
  });
});
