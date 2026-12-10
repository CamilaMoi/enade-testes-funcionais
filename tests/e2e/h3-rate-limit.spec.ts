import { test, expect } from "@playwright/test";

// H3 · Rate limit no login e cadastro · PONTA A PONTA.
// A parte de UNIDADE do limitador (janela deslizante com `agora` injetado) mora em
// tests/unit/limitador-taxa.test.ts: ela nao precisa de servidor no ar e roda em milissegundos
// pelo `npm run test:unit`. Aqui fica so o que exige o app de verdade: a rota devolvendo 429.

test("H3 e2e: login repetido alem do limite recebe 429", async ({ request }) => {
  // IP unico por execucao via x-forwarded-for: isola este teste do balde compartilhado dos
  // outros specs (a chave do limitador e ip + rota).
  const ipUnico = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;
  const cabecalhos = { "x-forwarded-for": ipUnico };
  const corpo = { identificador: "nao-existe@uea.edu.br", senha: "senha-errada" };

  // as 5 primeiras tentativas passam pelo limitador (credencial invalida -> 401).
  for (let i = 0; i < 5; i++) {
    const r = await request.post("/api/auth/login", { headers: cabecalhos, data: corpo });
    expect(r.status(), `tentativa ${i + 1} deveria passar pelo limitador`).not.toBe(429);
  }

  // a 6a estoura o limite -> 429 com corpo { erro }.
  const bloqueada = await request.post("/api/auth/login", { headers: cabecalhos, data: corpo });
  expect(bloqueada.status()).toBe(429);
  const json = await bloqueada.json();
  expect(json.erro).toBeTruthy();
});
