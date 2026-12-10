// H5 · helper da senha do seed.
// A senha do seed vem de env (SEED_PASSWORD) para nao ficar hardcoded; sem override, cai num
// default de dev CLARO ('senha123'), que so vale para ambiente local. NUNCA use esse default
// em qualquer ambiente exposto: defina SEED_PASSWORD.
export const SENHA_SEED_DEV = "senha123"

export function senhaSeed(env: Record<string, string | undefined>): string {
  return env.SEED_PASSWORD ?? SENHA_SEED_DEV
}
