/** @type {import('next').NextConfig} */
// distDir por variavel de ambiente: o `next dev` (porta 3000, usado no dia a dia) e o build
// de producao que serve os testes e2e (porta 3100) compartilhariam a mesma pasta .next e um
// sobrescreveria os artefatos do outro (chunks 404, pagina sem hidratacao). Os scripts de e2e
// usam NEXT_DIST_DIR=.next-e2e para rodar em paralelo com o dev sem se atropelarem.

// H4 · security headers globais, aplicados a toda resposta.
const securityHeaders = [
  // impede a pagina de ser embutida em iframe (clickjacking).
  { key: "X-Frame-Options", value: "DENY" },
  // impede o browser de adivinhar o content-type (MIME sniffing).
  { key: "X-Content-Type-Options", value: "nosniff" },
  // limita o Referer enviado para outras origens.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // desliga o prefetch de DNS especulativo.
  { key: "X-DNS-Prefetch-Control", value: "off" },
  // Permissions-Policy minima: nega recursos sensiveis que o app nao usa.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig = {
  // output standalone: o `next build` emite .next/standalone com um server.js autossuficiente
  // (so as dependencias usadas), para a imagem Docker de producao self-host rodar sem carregar
  // node_modules inteiro.
  // CORRECAO (14/09): standalone QUEBRA `next start` (o proprio Next avisa no log: "next start
  // does not work with output: standalone... use node server.js instead"). Isso derrubava a
  // suite e2e inteira, que usa `next start` via start:e2e. Por isso o standalone so liga com a
  // flag explicita NEXT_OUTPUT_STANDALONE=1, setada SO no Dockerfile antes do build de producao;
  // dev e e2e (que usam next dev / next start) nunca ligam essa flag e ficam intocados.
  output: process.env.NEXT_OUTPUT_STANDALONE === "1" ? "standalone" : undefined,
  distDir: process.env.NEXT_DIST_DIR || ".next",
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
