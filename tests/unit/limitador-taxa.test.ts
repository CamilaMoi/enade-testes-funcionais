// =============================================================================
// MODULO 3 · src/server/seguranca/limitador-taxa.ts (H3)
// =============================================================================
// Limitador de taxa em memoria, janela deslizante. Unidade pura: o relogio e injetado
// (`agora` em ms), entao nenhum caso depende do tempo real, de sleep, nem da velocidade da
// maquina. Cada teste cria o proprio limitador, logo nao ha estado compartilhado.
//
// Migrado de tests/e2e/h3-rate-limit.spec.ts, onde a parte de unidade subia o servidor Next
// a toa. O teste ponta a ponta do 429 continua la; so a unidade veio para ca.
//
// TECNICAS DE TESTE APLICADAS:
//   · Analise de valor limite · o limitador e definido por duas fronteiras (a enesima
//     tentativa permitida x a enesima mais um, e o instante exato em que a tentativa mais
//     antiga sai da janela). Os casos atacam exatamente esses pontos.
//   · Transicao de estados · a janela deslizante e um estado que evolui com o tempo:
//     livre -> parcialmente cheia -> bloqueada -> livre de novo.
//   · Particionamento de equivalencia · chaves distintas sao classes independentes (cada
//     chave tem o proprio balde).
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  criarLimitadorTaxa,
  ipDaRequisicao,
  chaveAuth,
} from "@/server/seguranca/limitador-taxa";

const JANELA = 60_000;

describe("criarLimitadorTaxa · contagem dentro da janela", () => {
  // VALOR LIMITE: a virada acontece entre a 5a e a 6a tentativa.
  test("valor limite: permite ate o limite e bloqueia a tentativa seguinte", () => {
    const lim = criarLimitadorTaxa(5, JANELA);
    const agora = 1_000;

    const resultados = Array.from({ length: 6 }, () => lim.permitir("k", agora));

    assert.equal(resultados[0].ok, true);
    assert.equal(resultados[4].ok, true, "a 5a ainda passa");
    assert.equal(resultados[5].ok, false, "a 6a e a primeira bloqueada");
  });

  test("o contador de restantes decresce de limite-1 ate zero", () => {
    const lim = criarLimitadorTaxa(3, JANELA);
    assert.deepEqual(
      [lim.permitir("k", 0), lim.permitir("k", 0), lim.permitir("k", 0)].map((r) => r.restantes),
      [2, 1, 0],
    );
  });

  test("tentativa bloqueada devolve restantes zero", () => {
    const lim = criarLimitadorTaxa(1, JANELA);
    lim.permitir("k", 0);
    const bloqueada = lim.permitir("k", 0);
    assert.equal(bloqueada.ok, false);
    assert.equal(bloqueada.restantes, 0);
  });

  test("resetaEm da tentativa PERMITIDA aponta uma janela a frente do agora", () => {
    const lim = criarLimitadorTaxa(5, JANELA);
    const r = lim.permitir("k", 10_000);
    assert.equal(r.resetaEm, 10_000 + JANELA);
  });

  test("resetaEm da tentativa BLOQUEADA aponta quando a MAIS ANTIGA sai da janela", () => {
    // e essa a informacao util para o cabecalho Retry-After: nao adianta esperar uma janela
    // inteira a partir de agora, basta esperar a tentativa mais velha expirar.
    const lim = criarLimitadorTaxa(2, JANELA);
    lim.permitir("k", 1_000); // mais antiga
    lim.permitir("k", 5_000);
    const bloqueada = lim.permitir("k", 9_000);
    assert.equal(bloqueada.ok, false);
    assert.equal(bloqueada.resetaEm, 1_000 + JANELA);
  });

  // VALOR LIMITE: um limitador de zero nao deixa passar nem a primeira.
  test("valor limite: limite zero bloqueia ja a primeira tentativa", () => {
    const lim = criarLimitadorTaxa(0, JANELA);
    assert.equal(lim.permitir("k", 0).ok, false);
  });
});

describe("criarLimitadorTaxa · deslize da janela", () => {
  // TRANSICAO DE ESTADOS: bloqueada -> livre, pelo unico gatilho possivel (passagem do tempo).
  test("depois que a janela inteira passa, volta a permitir", () => {
    const lim = criarLimitadorTaxa(5, JANELA);
    for (let i = 0; i < 5; i++) lim.permitir("k", 1_000);
    assert.equal(lim.permitir("k", 1_000).ok, false);
    assert.equal(lim.permitir("k", 1_000 + JANELA + 1).ok, true);
  });

  // VALOR LIMITE do deslize: a comparacao e `t > agora - janela`, entao o instante exato
  // "agora - janela" JA esta fora e o de um milissegundo antes do fim ainda esta dentro.
  test("valor limite: no instante exato de agora - janela a tentativa antiga ja saiu", () => {
    const lim = criarLimitadorTaxa(1, JANELA);
    lim.permitir("k", 1_000);
    // 1_000 nao e > (61_000 - 60_000) = 1_000, entao a antiga expirou: permite.
    assert.equal(lim.permitir("k", 1_000 + JANELA).ok, true);
  });

  test("valor limite: um milissegundo antes do fim da janela ainda bloqueia", () => {
    const lim = criarLimitadorTaxa(1, JANELA);
    lim.permitir("k", 1_000);
    assert.equal(lim.permitir("k", 1_000 + JANELA - 1).ok, false);
  });

  test("a janela desliza de verdade: tentativas antigas somem uma a uma", () => {
    const lim = criarLimitadorTaxa(2, JANELA);
    lim.permitir("k", 0);
    lim.permitir("k", 30_000);
    assert.equal(lim.permitir("k", 40_000).ok, false, "as duas ainda contam");
    // em 61_000 a de t=0 ja saiu, mas a de t=30_000 continua: abre exatamente uma vaga.
    assert.equal(lim.permitir("k", 61_000).ok, true);
    assert.equal(lim.permitir("k", 61_000).ok, false);
  });
});

describe("criarLimitadorTaxa · isolamento por chave e reset", () => {
  // PARTICIONAMENTO: cada chave e uma classe independente.
  test("chaves diferentes tem baldes independentes", () => {
    const lim = criarLimitadorTaxa(2, JANELA);
    lim.permitir("a", 0);
    lim.permitir("a", 0);
    assert.equal(lim.permitir("a", 0).ok, false);
    assert.equal(lim.permitir("b", 0).ok, true, "a chave b nao pode herdar o bloqueio de a");
  });

  test("resetar libera a chave imediatamente", () => {
    // usado apos login bem sucedido, para nao penalizar quem apenas repete logins validos.
    const lim = criarLimitadorTaxa(1, JANELA);
    lim.permitir("k", 0);
    assert.equal(lim.permitir("k", 0).ok, false);
    lim.resetar("k");
    assert.equal(lim.permitir("k", 0).ok, true);
  });

  test("resetar uma chave nao mexe nas outras", () => {
    const lim = criarLimitadorTaxa(1, JANELA);
    lim.permitir("a", 0);
    lim.permitir("b", 0);
    lim.resetar("a");
    assert.equal(lim.permitir("a", 0).ok, true);
    assert.equal(lim.permitir("b", 0).ok, false);
  });

  test("resetar chave inexistente e inofensivo", () => {
    const lim = criarLimitadorTaxa(1, JANELA);
    lim.resetar("nunca-usada");
    assert.equal(lim.permitir("nunca-usada", 0).ok, true);
  });

  test("dois limitadores criados separadamente nao compartilham estado", () => {
    const a = criarLimitadorTaxa(1, JANELA);
    const b = criarLimitadorTaxa(1, JANELA);
    a.permitir("k", 0);
    assert.equal(a.permitir("k", 0).ok, false);
    assert.equal(b.permitir("k", 0).ok, true);
  });
});

describe("ipDaRequisicao e chaveAuth", () => {
  const req = (cabecalhos: Record<string, string>) =>
    new Request("http://localhost/api/auth/login", { headers: cabecalhos });

  test("pega o PRIMEIRO ip da cadeia do x-forwarded-for", () => {
    // o primeiro e o cliente; os demais sao proxies do caminho.
    assert.equal(ipDaRequisicao(req({ "x-forwarded-for": "203.0.113.9, 10.0.0.1, 10.0.0.2" })), "203.0.113.9");
  });

  test("recorta espacos em volta do ip", () => {
    assert.equal(ipDaRequisicao(req({ "x-forwarded-for": "  203.0.113.9  " })), "203.0.113.9");
  });

  test("sem o cabecalho devolve 'desconhecido' (nunca string vazia)", () => {
    // string vazia viraria uma chave valida e juntaria clientes distintos no mesmo balde.
    assert.equal(ipDaRequisicao(req({})), "desconhecido");
  });

  // VALOR LIMITE: cabecalho presente mas sem conteudo util.
  test("valor limite: cabecalho vazio ou so com virgula tambem cai em 'desconhecido'", () => {
    assert.equal(ipDaRequisicao(req({ "x-forwarded-for": "" })), "desconhecido");
    assert.equal(ipDaRequisicao(req({ "x-forwarded-for": " , 10.0.0.1" })), "desconhecido");
  });

  test("chaveAuth combina ip e rota, separando baldes por rota", () => {
    const r = req({ "x-forwarded-for": "203.0.113.9" });
    assert.equal(chaveAuth(r, "login"), "203.0.113.9:login");
    assert.notEqual(chaveAuth(r, "login"), chaveAuth(r, "cadastro"));
  });

  test("chaveAuth de ips diferentes na mesma rota nao colide", () => {
    const a = chaveAuth(req({ "x-forwarded-for": "203.0.113.1" }), "login");
    const b = chaveAuth(req({ "x-forwarded-for": "203.0.113.2" }), "login");
    assert.notEqual(a, b);
  });
});
