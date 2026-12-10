// =============================================================================
// MODULO 6 · src/lib/prisma.ts (H2 · Prisma serverless-safe)
// =============================================================================
// obterClientePrisma e o helper puro que garante o reuso da instancia do PrismaClient. Em
// serverless, cada invocacao reimporta o modulo; sem cache, cada request abriria conexao nova
// e estouraria o limite de conexoes do Postgres. O helper recebe o `store` e a fabrica por
// parametro exatamente para poder ser exercitado aqui, sem globalThis e sem banco.
//
// Migrado de tests/e2e/h2-prisma-pooling.spec.ts, que subia o servidor Next sem precisar.
//
// TECNICAS DE TESTE APLICADAS:
//   · Transicao de estados · o store tem dois estados (vazio e preenchido) e o helper tem de
//     criar na primeira transicao e so ler nas seguintes.
//   · Particionamento de equivalencia · stores distintos sao caches independentes.
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { obterClientePrisma } from "@/lib/prisma";
import type { PrismaClient } from "@prisma/client";

// Fabrica dublada: conta quantas vezes foi chamada e devolve instancias distinguiveis.
// E um MOCK: o que o teste verifica e a INTERACAO (quantas vezes a fabrica rodou), nao o
// valor devolvido. Um PrismaClient de verdade aqui abriria conexao e mataria a pureza.
function fabricaContada() {
  let chamadas = 0;
  const criar = () => {
    chamadas += 1;
    return { marca: "cliente-fake", n: chamadas } as unknown as PrismaClient;
  };
  return { criar, chamadas: () => chamadas };
}

describe("obterClientePrisma", () => {
  test("cria na primeira chamada e REUSA a mesma instancia nas seguintes", () => {
    const store: Record<string, unknown> = {};
    const f = fabricaContada();

    const primeiro = obterClientePrisma(store, f.criar);
    const segundo = obterClientePrisma(store, f.criar);
    const terceiro = obterClientePrisma(store, f.criar);

    assert.equal(primeiro, segundo);
    assert.equal(segundo, terceiro);
    assert.equal(f.chamadas(), 1, "a fabrica so pode rodar uma vez por store");
  });

  test("deixa a instancia visivel no store, sob a chave prisma", () => {
    // e essa gravacao no store que sobrevive entre invocacoes quentes em serverless.
    const store: Record<string, unknown> = {};
    const f = fabricaContada();
    const cliente = obterClientePrisma(store, f.criar);
    assert.equal(store.prisma, cliente);
  });

  test("stores diferentes sao caches independentes", () => {
    const f = fabricaContada();
    const a = obterClientePrisma({}, f.criar);
    const b = obterClientePrisma({}, f.criar);
    assert.notEqual(a, b);
    assert.equal(f.chamadas(), 2);
  });

  test("store JA preenchido devolve o que estava la sem chamar a fabrica", () => {
    // simula a invocacao quente: o modulo e reimportado, mas o globalThis ainda tem o client.
    const existente = { marca: "cliente-de-antes" } as unknown as PrismaClient;
    const store: Record<string, unknown> = { prisma: existente };
    const f = fabricaContada();

    assert.equal(obterClientePrisma(store, f.criar), existente);
    assert.equal(f.chamadas(), 0, "nao pode recriar por cima de um client existente");
  });
});
