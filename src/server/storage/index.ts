// Camada de storage abstrata para arquivos binarios (imagens de questao, PDFs de material,
// fotos de perfil). Existe para desacoplar a REGRA DE NEGOCIO (autoridade, validacao, magic
// bytes, limites) da PERSISTENCIA fisica dos bytes. Dois adaptadores concretos implementam a
// mesma interface: LOCAL (disco, comportamento historico do app) e R2 (Cloudflare R2, S3
// compativel). O adaptador ativo e escolhido em tempo de boot por variavel de ambiente; sem
// R2 configurado, cai no LOCAL e o app se comporta exatamente como antes.
//
// A `chave` e SEMPRE o caminho relativo que o banco ja guarda hoje nas colunas de caminho
// (imagem_url, arquivo_url, foto_url), no formato "pasta/arquivo.ext" (ex: "questoes/12.png",
// "materiais/ab12.pdf", "perfis/3.jpg"). Nem o schema nem o formato dessas colunas mudam:
// a chave de storage e o proprio valor da coluna.
import { LocalStorage } from "./local";
import { R2Storage } from "./r2";

export interface Storage {
  // Grava (ou substitui) o objeto na chave. Cria a hierarquia de "pastas" quando o adaptador
  // tiver o conceito (LOCAL cria subpastas; R2 nao precisa, a chave e plana).
  salvar(chave: string, bytes: Uint8Array, contentType: string): Promise<void>;
  // Le o objeto. Devolve null quando a chave nao existe (nao lanca): quem chama ja trata a
  // ausencia com 404, mantendo o mesmo comportamento do fs.readFile que falhava com ENOENT.
  ler(chave: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
  // Remove o objeto. IDEMPOTENTE: remover uma chave inexistente e sucesso silencioso.
  remover(chave: string): Promise<void>;
  // Tamanho do objeto em bytes, sem baixar o conteudo. Metodo alem dos tres do contrato
  // basico porque a listagem de materiais expoe tamanho_bytes (hoje via fs.stat) e baixar o
  // PDF inteiro so para medir seria caro no R2. LOCAL usa stat; R2 usa HEAD. null se ausente.
  tamanho(chave: string): Promise<number | null>;
}

// Content-type por extensao. Fonte unica usada pelos dois adaptadores (o LOCAL infere sempre
// pela extensao; o R2 usa isto como fallback quando o objeto nao traz Content-Type). Cobre os
// formatos que o app aceita: imagens (jpg/jpeg/png/webp) e PDF de material.
const CONTENT_TYPE_POR_EXTENSAO: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
};

export function contentTypePorExtensao(chave: string): string {
  const ext = (chave.split(".").pop() ?? "").toLowerCase();
  return CONTENT_TYPE_POR_EXTENSAO[ext] ?? "application/octet-stream";
}

// Fabrica com cache de instancia (singleton por processo). R2 so quando STORAGE_DRIVER=r2 E
// todas as env do R2 presentes; qualquer coisa fora disso cai no LOCAL. Loga uma unica linha
// no boot dizendo qual driver ficou ativo, para o operador confirmar a configuracao.
// Importar a classe R2Storage aqui e barato: o SDK pesado (@aws-sdk/client-s3) so entra via
// dynamic import DENTRO do adaptador, quando um metodo dele e de fato chamado. Com o driver
// local, o SDK nunca e carregado.
let instancia: Storage | null = null;

function envR2Completa(): boolean {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET,
  );
}

export function getStorage(): Storage {
  if (instancia) return instancia;

  const querR2 = process.env.STORAGE_DRIVER === "r2";
  if (querR2 && envR2Completa()) {
    instancia = new R2Storage();
    console.info("[storage] driver ativo: r2 (Cloudflare R2, S3 compativel)");
  } else {
    instancia = new LocalStorage();
    if (querR2) {
      console.info(
        "[storage] driver ativo: local (STORAGE_DRIVER=r2 pedido, mas faltam variaveis do R2)",
      );
    } else {
      console.info("[storage] driver ativo: local (uploads/ no disco)");
    }
  }
  return instancia;
}
