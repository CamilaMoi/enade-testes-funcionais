// =============================================================================
// MODULO 7 · prisma/senha-seed.ts (H5 · higiene de segredos do seed)
// =============================================================================
// A senha do seed vem de env (SEED_PASSWORD) em vez de ficar hardcoded no script. O helper e
// puro porque recebe o mapa de env por parametro: o teste nao precisa mexer em process.env,
// entao nao deixa vazamento de estado para nenhum outro teste.
//
// Migrado de tests/e2e/h5-senha-seed.spec.ts, que subia o servidor Next sem precisar.
//
// TECNICA APLICADA: particionamento de equivalencia sobre o estado da variavel de ambiente
// (definida, ausente, definida como string vazia) mais analise de valor limite nesse ultimo
// caso, que e a fronteira entre "configurado" e "nao configurado".
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { senhaSeed, SENHA_SEED_DEV } from "../../prisma/senha-seed";

describe("senhaSeed", () => {
  test("usa SEED_PASSWORD quando a variavel esta definida", () => {
    assert.equal(senhaSeed({ SEED_PASSWORD: "super-secreta-de-verdade" }), "super-secreta-de-verdade");
  });

  test("cai no default de desenvolvimento quando a variavel esta ausente", () => {
    assert.equal(senhaSeed({}), SENHA_SEED_DEV);
    assert.equal(senhaSeed({}), "senha123");
  });

  test("outras variaveis de ambiente nao interferem", () => {
    assert.equal(senhaSeed({ NODE_ENV: "production", DATABASE_URL: "postgres://x" }), SENHA_SEED_DEV);
  });

  // VALOR LIMITE: a fronteira entre configurado e nao configurado.
  // ACHADO documentado (nao e correcao, e observacao de projeto): o operador do metodo e `??`,
  // que so cai no default com undefined. Uma SEED_PASSWORD declarada vazia no .env e aceita
  // como senha, e o seed criaria usuarios com senha em branco.
  test("valor limite: SEED_PASSWORD vazia e aceita como senha (comportamento atual do `??`)", () => {
    assert.equal(senhaSeed({ SEED_PASSWORD: "" }), "");
  });

  test("valor limite: SEED_PASSWORD explicitamente undefined cai no default", () => {
    assert.equal(senhaSeed({ SEED_PASSWORD: undefined }), SENHA_SEED_DEV);
  });

  test("o default exportado e o mesmo valor que a funcao devolve (sem string duplicada)", () => {
    // impede que alguem mude o default numa ponta e esqueca da outra.
    assert.equal(senhaSeed({}), SENHA_SEED_DEV);
  });
});
