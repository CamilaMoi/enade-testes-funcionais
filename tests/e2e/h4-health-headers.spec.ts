import { test, expect } from "@playwright/test";

// H4 · /api/health + security headers.
// (a) GET /api/health responde 200 com { ok: true } sem exigir auth.
// (b) uma resposta qualquer traz os headers de seguranca globais.

test("H4 GET /api/health responde 200 com ok:true sem auth", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  const corpo = await res.json();
  expect(corpo.ok).toBe(true);
  expect(typeof corpo.hora).toBe("string");
});

test("H4 resposta traz os headers de seguranca esperados", async ({ request }) => {
  const res = await request.get("/api/health");
  const h = res.headers();
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(h["x-dns-prefetch-control"]).toBe("off");
  expect(h["permissions-policy"]).toBeTruthy();
});
