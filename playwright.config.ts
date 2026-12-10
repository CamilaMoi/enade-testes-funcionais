import { defineConfig, devices } from "@playwright/test";

// E2E da Etapa 2 (auth + perfis). Sobe o app via webServer e testa contra ele.
// Usa build de producao em distDir proprio (.next-e2e, via npm run build:e2e / start:e2e):
// assim o `next dev` da porta 3000 pode continuar rodando sem sobrescrever os artefatos.
const PORTA = 3100;
const BASE_URL = `http://localhost:${PORTA}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    // STORAGE_DRIVER=local forca a suite a rodar contra o disco (hermetica): nao depende de
    // rede nem de credencial do R2, e nao suja o bucket de producao. O R2 e validado a parte.
    command: `STORAGE_DRIVER=local E2E_DEBUG_EMAIL=1 npm run start:e2e -- -p ${PORTA}`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
