import { defineConfig, devices } from "@playwright/test";

// Suíte de testes de INTERFACE (Entrega 2 · Tópicos IV): 3 fluxos críticos dirigidos pela tela.
// Separada da suíte antiga (tests/e2e): roda só tests/ui e grava as evidências em evidencias/ui.
// Comando: npx playwright test -c playwright.ui.config.ts
const PORTA = 3100;
const BASE_URL = process.env.UI_BASE_URL ?? `http://localhost:${PORTA}`;

export default defineConfig({
  testDir: "./tests/ui",
  fullyParallel: false,
  // um worker só: os testes compartilham o banco e o rate limit de login por IP.
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: [
    ["list"],
    ["html", { outputFolder: "evidencias/ui/relatorio-html", open: "never" }],
    ["junit", { outputFile: "evidencias/ui/junit.xml" }],
  ],
  // capturas, traces e anexos de cada teste ficam junto das evidências.
  outputDir: "evidencias/ui/artefatos",
  use: {
    baseURL: BASE_URL,
    // screenshot de todo teste (passou ou falhou) serve de evidência visual da execução.
    screenshot: "on",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  // igual ao playwright.config.ts original: sobe o build de produção na 3100 se ninguém estiver nela.
  webServer: {
    command: `STORAGE_DRIVER=local E2E_DEBUG_EMAIL=1 npm run start:e2e -- -p ${PORTA}`,
    url: `http://localhost:${PORTA}`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
