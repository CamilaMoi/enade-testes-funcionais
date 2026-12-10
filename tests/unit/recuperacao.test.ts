// =============================================================================
// MODULO 5 · src/server/services/recuperacao.ts
// =============================================================================
// Duas camadas no mesmo arquivo, ambas de unidade pura (sem banco, sem HTTP, sem email real):
//   (a) helpers puros de token: geracao, hash e expiracao com `agora` injetado;
//   (b) o servico, que ja nasceu com INJECAO DE DEPENDENCIA explicita (DepsSolicitar e
//       DepsRedefinir). Aqui os dubles entram pela porta da frente, sem monkey patch.
//
// VOCABULARIO DOS DUBLES USADOS AQUI (contraste proposital com o modulo do importador, que
// nao tem essa costura e precisa substituir o singleton do Prisma):
//   · STUB · buscarUsuarioPorEmail e buscarTokenPorHash, que so devolvem o cenario.
//   · MOCK · salvarToken, enviarEmail, atualizarSenha, marcarUsado e invalidarOutrosTokens,
//            que registram a interacao. Varios testes afirmam sobre O QUE foi chamado, nao
//            sobre o valor devolvido, porque o contrato de seguranca e comportamental
//            (ex: "nao envia email para conta inexistente", "nunca salva o token cru").
//
// Migrado de tests/e2e/recuperacao-unidade.spec.ts e tests/e2e/recuperacao-servico.spec.ts,
// que subiam o servidor Next sem precisar.
//
// TECNICAS DE TESTE APLICADAS:
//   · Tabela de decisao · a redefinicao decide por tres condicoes (token existe, ja usado,
//     expirado); os casos cobrem cada combinacao que muda a saida.
//   · Analise de valor limite · o instante exato da expiracao (a comparacao e estrita).
//   · Particionamento de equivalencia · conta existente x inexistente na solicitacao.
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  gerarTokenRecuperacao,
  hashToken,
  tokenExpirado,
  solicitarRecuperacao,
  redefinirSenha,
  ErroRecuperacao,
  VALIDADE_MIN,
  type DepsSolicitar,
  type DepsRedefinir,
  type MensagemEmail,
} from "@/server/services/recuperacao";

// -----------------------------------------------------------------------------
// (a) Helpers puros de token.
// -----------------------------------------------------------------------------
describe("gerarTokenRecuperacao", () => {
  test("produz token em base64url, sem padding", () => {
    assert.match(gerarTokenRecuperacao(), /^[A-Za-z0-9_-]+$/);
  });

  // VALOR LIMITE: 32 bytes em base64url dao 43 caracteres. Menos que isso enfraquece o token.
  test("valor limite: tem ao menos 43 caracteres (32 bytes de entropia)", () => {
    assert.ok(gerarTokenRecuperacao().length >= 43);
  });

  test("duas geracoes seguidas nunca colidem", () => {
    const vistos = new Set(Array.from({ length: 50 }, () => gerarTokenRecuperacao()));
    assert.equal(vistos.size, 50);
  });
});

describe("hashToken", () => {
  test("devolve sha256 em hex (64 caracteres)", () => {
    assert.match(hashToken("token-de-exemplo"), /^[0-9a-f]{64}$/);
  });

  test("e deterministico: a mesma entrada da o mesmo hash", () => {
    // precisa ser deterministico para o banco conseguir localizar o registro pelo hash.
    assert.equal(hashToken("token-de-exemplo"), hashToken("token-de-exemplo"));
  });

  test("entradas diferentes dao hashes diferentes", () => {
    assert.notEqual(hashToken("token-a"), hashToken("token-b"));
  });

  test("o hash NUNCA e igual ao token cru", () => {
    const cru = "token-de-exemplo";
    assert.notEqual(hashToken(cru), cru);
  });

  test("valor limite: string vazia tambem hasheia (nao lanca)", () => {
    assert.match(hashToken(""), /^[0-9a-f]{64}$/);
  });
});

describe("tokenExpirado", () => {
  const expiraEm = new Date("2026-01-01T12:00:00.000Z");

  test("antes do vencimento, nao esta expirado", () => {
    assert.equal(tokenExpirado(expiraEm, new Date("2026-01-01T11:59:59.999Z")), false);
  });

  test("depois do vencimento, esta expirado", () => {
    assert.equal(tokenExpirado(expiraEm, new Date("2026-01-01T12:00:00.001Z")), true);
  });

  // VALOR LIMITE: a comparacao e `agora > expiraEm`, entao o instante EXATO ainda vale.
  test("valor limite: no instante exato do vencimento o token ainda e valido", () => {
    assert.equal(tokenExpirado(expiraEm, new Date("2026-01-01T12:00:00.000Z")), false);
  });
});

// -----------------------------------------------------------------------------
// (b) solicitarRecuperacao · anti-enumeracao de contas.
// -----------------------------------------------------------------------------
function depsSolicitar(usuarioExiste: boolean) {
  const emails: MensagemEmail[] = [];
  const tokensSalvos: Array<{ usuarioId: number; tokenHash: string; expiraEm: Date }> = [];
  const invalidacoes: number[] = [];
  const deps: DepsSolicitar = {
    // STUB
    buscarUsuarioPorEmail: async (email) => (usuarioExiste ? { id: 7, email } : null),
    // MOCKS
    invalidarTokensAnteriores: async (usuarioId) => {
      invalidacoes.push(usuarioId);
    },
    salvarToken: async (usuarioId, tokenHash, expiraEm) => {
      tokensSalvos.push({ usuarioId, tokenHash, expiraEm });
    },
    enviarEmail: async (msg) => {
      emails.push(msg);
    },
    appUrl: "http://localhost:3000",
    // relogio e gerador de token fixados: o teste fica deterministico.
    agora: () => new Date("2026-05-01T10:00:00.000Z"),
    gerarToken: () => "TOKEN-CRU-FIXO",
  };
  return { deps, emails, tokensSalvos, invalidacoes };
}

describe("solicitarRecuperacao", () => {
  test("conta INEXISTENTE: responde ok sem enviar email nem salvar token", () => {
    const f = depsSolicitar(false);
    return solicitarRecuperacao("nao-existe@uea.edu.br", f.deps).then((r) => {
      assert.deepEqual(r, { ok: true });
      assert.equal(f.emails.length, 0);
      assert.equal(f.tokensSalvos.length, 0);
      assert.equal(f.invalidacoes.length, 0);
    });
  });

  test("conta EXISTENTE: responde exatamente o mesmo ok (anti-enumeracao)", async () => {
    // a resposta e byte a byte igual a do caso inexistente; e isso que impede descobrir
    // quais emails tem conta no sistema.
    const existente = await solicitarRecuperacao("aluna@uea.edu.br", depsSolicitar(true).deps);
    const inexistente = await solicitarRecuperacao("x@uea.edu.br", depsSolicitar(false).deps);
    assert.deepEqual(existente, inexistente);
  });

  test("conta existente: salva o HASH do token, nunca o valor cru", async () => {
    const f = depsSolicitar(true);
    await solicitarRecuperacao("aluna@uea.edu.br", f.deps);
    assert.equal(f.tokensSalvos.length, 1);
    assert.equal(f.tokensSalvos[0].tokenHash, hashToken("TOKEN-CRU-FIXO"));
    assert.notEqual(f.tokensSalvos[0].tokenHash, "TOKEN-CRU-FIXO");
  });

  test("conta existente: a expiracao e exatamente VALIDADE_MIN minutos a frente", async () => {
    const f = depsSolicitar(true);
    await solicitarRecuperacao("aluna@uea.edu.br", f.deps);
    const esperado = new Date(Date.UTC(2026, 4, 1, 10, 0, 0) + VALIDADE_MIN * 60 * 1000);
    assert.equal(f.tokensSalvos[0].expiraEm.toISOString(), esperado.toISOString());
  });

  test("conta existente: invalida os tokens anteriores do MESMO usuario", async () => {
    // um pedido novo tem de derrubar os links antigos, senao varios links ficam validos juntos.
    const f = depsSolicitar(true);
    await solicitarRecuperacao("aluna@uea.edu.br", f.deps);
    assert.deepEqual(f.invalidacoes, [7]);
  });

  test("conta existente: envia UM email, para o endereco do usuario", async () => {
    const f = depsSolicitar(true);
    await solicitarRecuperacao("aluna@uea.edu.br", f.deps);
    assert.equal(f.emails.length, 1);
    assert.equal(f.emails[0].para, "aluna@uea.edu.br");
  });

  test("o email leva o link com o token CRU (e o link aponta para o appUrl configurado)", async () => {
    const f = depsSolicitar(true);
    await solicitarRecuperacao("aluna@uea.edu.br", f.deps);
    const esperado = "http://localhost:3000/redefinir-senha?token=TOKEN-CRU-FIXO";
    assert.ok(f.emails[0].texto.includes(esperado));
    assert.ok((f.emails[0].html ?? "").includes(esperado));
  });

  test("o email informa a validade em minutos", async () => {
    const f = depsSolicitar(true);
    await solicitarRecuperacao("aluna@uea.edu.br", f.deps);
    assert.ok(f.emails[0].texto.includes(String(VALIDADE_MIN)));
  });

  test("token com caractere especial de URL e escapado no link", async () => {
    // base64url nao gera esses caracteres, mas o servico aceita gerador injetado; o escape
    // protege o link de quebrar se o gerador mudar.
    const f = depsSolicitar(true);
    f.deps.gerarToken = () => "a+b/c=d";
    await solicitarRecuperacao("aluna@uea.edu.br", f.deps);
    assert.ok(f.emails[0].texto.includes("token=a%2Bb%2Fc%3Dd"));
  });
});

// -----------------------------------------------------------------------------
// (c) redefinirSenha.
// TABELA DE DECISAO:
//   registro encontrado | usado_em | expirado | saida
//   --------------------|----------|----------|----------------------------------
//   nao                 | -        | -        | ErroRecuperacao 400 (link invalido)
//   sim                 | sim      | -        | ErroRecuperacao 400 (link invalido)
//   sim                 | nao      | sim      | ErroRecuperacao 400 (link expirado)
//   sim                 | nao      | nao      | troca a senha, marca usado, invalida os outros
// -----------------------------------------------------------------------------
type RegistroToken = {
  id: number;
  usuario_id: number;
  expira_em: Date;
  usado_em: Date | null;
};

const AGORA = new Date("2026-05-01T10:30:00.000Z");

function depsRedefinir(registro: RegistroToken | null) {
  const hashesBuscados: string[] = [];
  const marcados: Array<{ id: number; quando: Date }> = [];
  const senhas: Array<{ usuarioId: number; senhaHash: string }> = [];
  const invalidacoes: Array<{ usuarioId: number; exceto: number }> = [];
  const deps: DepsRedefinir = {
    // STUB (com registro do argumento, para provar que a busca e pelo HASH)
    buscarTokenPorHash: async (hash) => {
      hashesBuscados.push(hash);
      return registro;
    },
    // MOCKS
    atualizarSenha: async (usuarioId, senhaHash) => {
      senhas.push({ usuarioId, senhaHash });
    },
    marcarUsado: async (id, quando) => {
      marcados.push({ id, quando });
    },
    invalidarOutrosTokens: async (usuarioId, exceto) => {
      invalidacoes.push({ usuarioId, exceto });
    },
    hashSenha: async (s) => `hash(${s})`,
    agora: () => AGORA,
  };
  return { deps, hashesBuscados, marcados, senhas, invalidacoes };
}

const TOKEN_VALIDO: RegistroToken = {
  id: 5,
  usuario_id: 7,
  expira_em: new Date("2026-05-01T11:00:00.000Z"),
  usado_em: null,
};

describe("redefinirSenha", () => {
  test("token valido: grava a senha HASHEADA do usuario dono do token", async () => {
    const f = depsRedefinir(TOKEN_VALIDO);
    const r = await redefinirSenha("qualquer-cru", "senhaForte123", f.deps);
    assert.deepEqual(r, { ok: true });
    assert.deepEqual(f.senhas, [{ usuarioId: 7, senhaHash: "hash(senhaForte123)" }]);
  });

  test("token valido: marca o token como usado no instante corrente (single use)", async () => {
    const f = depsRedefinir(TOKEN_VALIDO);
    await redefinirSenha("qualquer-cru", "senhaForte123", f.deps);
    assert.deepEqual(f.marcados, [{ id: 5, quando: AGORA }]);
  });

  test("token valido: invalida os OUTROS tokens do usuario, poupando o que acabou de usar", async () => {
    const f = depsRedefinir(TOKEN_VALIDO);
    await redefinirSenha("qualquer-cru", "senhaForte123", f.deps);
    assert.deepEqual(f.invalidacoes, [{ usuarioId: 7, exceto: 5 }]);
  });

  test("a busca no banco e feita pelo HASH do token, nunca pelo valor cru", async () => {
    const f = depsRedefinir(TOKEN_VALIDO);
    await redefinirSenha("token-cru-da-url", "senhaForte123", f.deps);
    assert.deepEqual(f.hashesBuscados, [hashToken("token-cru-da-url")]);
    assert.ok(!f.hashesBuscados.includes("token-cru-da-url"));
  });

  test("token inexistente: 400 e NENHUMA escrita", async () => {
    const f = depsRedefinir(null);
    await assert.rejects(
      () => redefinirSenha("x", "senhaForte123", f.deps),
      (e: unknown) => e instanceof ErroRecuperacao && e.status === 400,
    );
    assert.equal(f.senhas.length, 0);
    assert.equal(f.marcados.length, 0);
    assert.equal(f.invalidacoes.length, 0);
  });

  test("token ja usado: 400 e nenhuma escrita", async () => {
    const f = depsRedefinir({ ...TOKEN_VALIDO, usado_em: new Date("2026-05-01T10:20:00.000Z") });
    await assert.rejects(
      () => redefinirSenha("x", "senhaForte123", f.deps),
      (e: unknown) => e instanceof ErroRecuperacao && e.status === 400,
    );
    assert.equal(f.senhas.length, 0);
  });

  test("token expirado: 400 com mensagem PROPRIA de expiracao", async () => {
    const f = depsRedefinir({ ...TOKEN_VALIDO, expira_em: new Date("2026-05-01T10:00:00.000Z") });
    await assert.rejects(
      () => redefinirSenha("x", "senhaForte123", f.deps),
      (e: unknown) =>
        e instanceof ErroRecuperacao && e.status === 400 && /expirado/i.test(e.message),
    );
    assert.equal(f.senhas.length, 0);
  });

  test("token inexistente e token usado devolvem a MESMA mensagem (nao vaza qual foi)", async () => {
    const mensagem = async (registro: RegistroToken | null) => {
      try {
        await redefinirSenha("x", "senhaForte123", depsRedefinir(registro).deps);
        return "nao lancou";
      } catch (e) {
        return (e as Error).message;
      }
    };
    assert.equal(
      await mensagem(null),
      await mensagem({ ...TOKEN_VALIDO, usado_em: new Date("2026-05-01T10:20:00.000Z") }),
    );
  });

  // VALOR LIMITE: expira exatamente no instante corrente.
  test("valor limite: token que expira no instante EXATO de agora ainda e aceito", async () => {
    const f = depsRedefinir({ ...TOKEN_VALIDO, expira_em: AGORA });
    const r = await redefinirSenha("x", "senhaForte123", f.deps);
    assert.deepEqual(r, { ok: true });
  });

  test("valor limite: um milissegundo depois do vencimento ja e rejeitado", async () => {
    const f = depsRedefinir({ ...TOKEN_VALIDO, expira_em: new Date(AGORA.getTime() - 1) });
    await assert.rejects(() => redefinirSenha("x", "senhaForte123", f.deps), ErroRecuperacao);
  });

  test("a senha crua nunca chega ao repositorio: so o hash passa adiante", async () => {
    const f = depsRedefinir(TOKEN_VALIDO);
    await redefinirSenha("x", "minha-senha-secreta", f.deps);
    assert.ok(!f.senhas.some((s) => s.senhaHash === "minha-senha-secreta"));
  });
});
