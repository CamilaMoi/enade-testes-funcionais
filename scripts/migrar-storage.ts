// Migracao unica de arquivos do disco LOCAL para o Cloudflare R2. Roda a parte de FORA do
// app (script standalone), nao e chamado em runtime. Le todos os caminhos guardados nas 3
// colunas de arquivo (questao.imagem_url, material.arquivo_url, usuario.foto_url), e para cada
// um copia os bytes do local para o R2 usando a mesma chave (o caminho relativo e a Key).
//
// IDEMPOTENTE: uma chave que ja existe no R2 (mesmo tamanho) e pulada, entao rodar de novo nao
// reenvia o que ja subiu. Seguro para retomar apos interrupcao.
//
// NAO RODAR sem antes: preencher as variaveis do R2 no .env, ter o bucket criado, e ter o
// volume uploads/ com os arquivos atuais em maos. Uso:
//   node_modules/.bin/tsx scripts/migrar-storage.ts
//
// Este script NAO apaga nada do disco local: e copia, nao move. Conferir o R2 antes de
// aposentar o volume local.
import { prisma } from "../src/lib/prisma";
import { LocalStorage } from "../src/server/storage/local";
import { R2Storage } from "../src/server/storage/r2";

async function main() {
  const local = new LocalStorage();
  const r2 = new R2Storage();

  // coleta todas as chaves das 3 colunas (o valor da coluna JA e a chave de storage).
  const chaves: string[] = [];

  for (const q of await prisma.questao.findMany({
    where: { imagem_url: { not: null } },
    select: { imagem_url: true },
  })) {
    if (q.imagem_url) chaves.push(q.imagem_url);
  }
  for (const m of await prisma.material.findMany({
    where: { arquivo_url: { not: "" } },
    select: { arquivo_url: true },
  })) {
    if (m.arquivo_url) chaves.push(m.arquivo_url);
  }
  for (const u of await prisma.usuario.findMany({
    where: { foto_url: { not: null } },
    select: { foto_url: true },
  })) {
    if (u.foto_url) chaves.push(u.foto_url);
  }

  let copiadas = 0;
  let puladas = 0;
  let semArquivoLocal = 0;

  for (const chave of chaves) {
    const origem = await local.ler(chave);
    if (!origem) {
      console.warn(`[migrar-storage] sem arquivo local para "${chave}", pulando`);
      semArquivoLocal++;
      continue;
    }
    // idempotencia: se o R2 ja tem a chave com o mesmo tamanho, nao reenvia.
    const tamanhoDestino = await r2.tamanho(chave);
    if (tamanhoDestino === origem.bytes.byteLength) {
      puladas++;
      continue;
    }
    await r2.salvar(chave, origem.bytes, origem.contentType);
    copiadas++;
    console.info(`[migrar-storage] copiada "${chave}" (${origem.bytes.byteLength} bytes)`);
  }

  console.info(
    `[migrar-storage] concluido: ${copiadas} copiadas, ${puladas} ja existiam, ${semArquivoLocal} sem arquivo local (de ${chaves.length} referencias).`,
  );
}

main()
  .catch((e) => {
    console.error("[migrar-storage] falhou:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
