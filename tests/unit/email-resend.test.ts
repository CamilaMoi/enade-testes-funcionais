// =============================================================================
// MODULO 4 · src/server/email/resend.ts
// =============================================================================
// montarRequisicaoResend e a parte PURA do adaptador de email: monta a requisicao HTTP para
// a API do Resend sem dispara-la. Testar a montagem separada do envio e o que permite cobrir
// o adaptador sem rede, sem chave de API e sem conta criada.
//
// Migrado de tests/e2e/recuperacao-email.spec.ts, que subia o servidor Next sem precisar.
//
// TECNICAS DE TESTE APLICADAS:
//   · Particionamento de equivalencia · com html x sem html; com remetente configurado x sem.
//   · Tabela de decisao · o remetente final e decidido por duas condicoes (cfg.from ausente,
//     cfg.from vazio, cfg.from preenchido).
// =============================================================================
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { montarRequisicaoResend } from "@/server/email/resend";

const MSG = {
  para: "aluna@uea.edu.br",
  assunto: "Recuperação de senha · ENADE Classroom",
  texto: "abra o link ...",
  html: "<p>abra o link ...</p>",
};

const FROM_DEFAULT = "ENADE <onboarding@resend.dev>";

describe("montarRequisicaoResend", () => {
  test("aponta para o endpoint de envio da API do Resend", () => {
    assert.equal(montarRequisicaoResend(MSG, { apiKey: "re_teste" }).url, "https://api.resend.com/emails");
  });

  test("envia a chave como Bearer e declara o corpo como JSON", () => {
    const req = montarRequisicaoResend(MSG, { apiKey: "re_teste_123" });
    assert.equal(req.headers.Authorization, "Bearer re_teste_123");
    assert.equal(req.headers["Content-Type"], "application/json");
  });

  test("o corpo traz destinatario, assunto e texto no formato do contrato", () => {
    const corpo = JSON.parse(montarRequisicaoResend(MSG, { apiKey: "re_teste" }).body);
    // `to` e LISTA no contrato do Resend, mesmo com um unico destinatario.
    assert.deepEqual(corpo.to, ["aluna@uea.edu.br"]);
    assert.equal(corpo.subject, MSG.assunto);
    assert.equal(corpo.text, MSG.texto);
  });

  test("o corpo e JSON valido (a serializacao nao quebra com acento)", () => {
    const req = montarRequisicaoResend(MSG, { apiKey: "re_teste" });
    const corpo = JSON.parse(req.body);
    assert.equal(corpo.subject, "Recuperação de senha · ENADE Classroom");
  });

  // TABELA DE DECISAO sobre o remetente.
  test("sem from configurado, usa o remetente sandbox default", () => {
    const corpo = JSON.parse(montarRequisicaoResend(MSG, { apiKey: "re_teste" }).body);
    assert.equal(corpo.from, FROM_DEFAULT);
  });

  test("from vazio tambem cai no default (vazio nao e configuracao)", () => {
    // o valor vem de process.env.RESEND_FROM, que chega como string vazia quando a variavel
    // existe mas nao foi preenchida no .env.
    const corpo = JSON.parse(montarRequisicaoResend(MSG, { apiKey: "re_teste", from: "" }).body);
    assert.equal(corpo.from, FROM_DEFAULT);
  });

  test("from preenchido sobrepoe o default", () => {
    const corpo = JSON.parse(
      montarRequisicaoResend(MSG, {
        apiKey: "re_teste",
        from: "ENADE Classroom <no-reply@enade.uea.edu.br>",
      }).body,
    );
    assert.equal(corpo.from, "ENADE Classroom <no-reply@enade.uea.edu.br>");
  });

  // PARTICIONAMENTO: com html x sem html.
  test("com html, o campo html vai no corpo", () => {
    const corpo = JSON.parse(montarRequisicaoResend(MSG, { apiKey: "re_teste" }).body);
    assert.equal(corpo.html, MSG.html);
  });

  test("sem html, a chave html nao e enviada (nao vai como null nem vazia)", () => {
    const { html: _ignorado, ...semHtml } = MSG;
    void _ignorado;
    const corpo = JSON.parse(montarRequisicaoResend(semHtml, { apiKey: "re_teste" }).body);
    assert.ok(!("html" in corpo), "a chave html nao pode existir quando nao ha html");
    assert.equal(corpo.text, MSG.texto);
  });

  test("a funcao e pura: chamar duas vezes com a mesma entrada da a mesma saida", () => {
    const a = montarRequisicaoResend(MSG, { apiKey: "re_teste" });
    const b = montarRequisicaoResend(MSG, { apiKey: "re_teste" });
    assert.deepEqual(a, b);
  });

  test("a chave de API aparece SO no cabecalho, nunca no corpo", () => {
    // regra de higiene: o corpo pode acabar em log de erro do provedor.
    const req = montarRequisicaoResend(MSG, { apiKey: "re_segredo_do_projeto" });
    assert.ok(!req.body.includes("re_segredo_do_projeto"));
  });
});
