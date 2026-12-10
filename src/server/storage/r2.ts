// Adaptador R2 da camada de storage: Cloudflare R2 via API S3 compativel (@aws-sdk/client-s3).
// R2 fala o protocolo S3, entao o mesmo cliente S3 da AWS serve, apontado para o endpoint do
// R2. Config por variavel de ambiente (ver .env.example); a chave de storage vira, sem
// traducao, a Key do objeto no bucket.
//
// O SDK (@aws-sdk/client-s3) e carregado por DYNAMIC IMPORT, so na primeira chamada real a um
// metodo. Com o driver local ativo, este arquivo e ate importado (a fabrica referencia a
// classe), mas o SDK pesado nunca entra no processo. Isso evita carregar ~MBs de dependencia
// em quem nao usa R2.
import type { Storage } from "./index";
import { contentTypePorExtensao } from "./index";
// import TYPE: erasado em runtime (nao carrega o SDK), so serve para tipar o cliente.
import type { S3Client } from "@aws-sdk/client-s3";

export class R2Storage implements Storage {
  private cliente: S3Client | null = null;
  private comandos: typeof import("@aws-sdk/client-s3") | null = null;
  private readonly bucket = process.env.R2_BUCKET as string;

  // Inicializa cliente e comandos uma vez, sob dynamic import. Idempotente: chamadas seguintes
  // reusam a instancia ja construida.
  private async init(): Promise<{
    cliente: S3Client;
    sdk: typeof import("@aws-sdk/client-s3");
  }> {
    if (this.cliente && this.comandos) {
      return { cliente: this.cliente, sdk: this.comandos };
    }
    const sdk = await import("@aws-sdk/client-s3");
    const accountId = process.env.R2_ACCOUNT_ID as string;
    this.cliente = new sdk.S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: process.env.R2_ACCESS_KEY_ID as string,
        secretAccessKey: process.env.R2_SECRET_ACCESS_KEY as string,
      },
    });
    this.comandos = sdk;
    return { cliente: this.cliente, sdk };
  }

  async salvar(chave: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const { cliente, sdk } = await this.init();
    await cliente.send(
      new sdk.PutObjectCommand({
        Bucket: this.bucket,
        Key: chave,
        Body: bytes,
        ContentType: contentType,
      }),
    );
  }

  async ler(chave: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    const { cliente, sdk } = await this.init();
    try {
      const saida = await cliente.send(
        new sdk.GetObjectCommand({ Bucket: this.bucket, Key: chave }),
      );
      const bytes = await corpoParaBytes(saida.Body);
      const contentType: string = saida.ContentType || contentTypePorExtensao(chave);
      return { bytes, contentType };
    } catch (e) {
      if (ehNaoEncontrado(e)) return null;
      throw e;
    }
  }

  async remover(chave: string): Promise<void> {
    const { cliente, sdk } = await this.init();
    // DeleteObject no S3/R2 e idempotente: apagar chave inexistente retorna sucesso.
    await cliente.send(new sdk.DeleteObjectCommand({ Bucket: this.bucket, Key: chave }));
  }

  async tamanho(chave: string): Promise<number | null> {
    const { cliente, sdk } = await this.init();
    try {
      const saida = await cliente.send(
        new sdk.HeadObjectCommand({ Bucket: this.bucket, Key: chave }),
      );
      return typeof saida.ContentLength === "number" ? saida.ContentLength : null;
    } catch (e) {
      if (ehNaoEncontrado(e)) return null;
      throw e;
    }
  }
}

// Erro de objeto ausente no S3/R2: nome NoSuchKey/NotFound ou status HTTP 404.
function ehNaoEncontrado(e: unknown): boolean {
  const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    err?.name === "NoSuchKey" ||
    err?.name === "NotFound" ||
    err?.$metadata?.httpStatusCode === 404
  );
}

// O corpo do GetObject no runtime Node e um stream legivel. Consome tudo em memoria (os
// arquivos do app tem teto de 2MB imagem / 20MB PDF, entao buffer em memoria e aceitavel e
// mantem a paridade com o adaptador local, que tambem devolve bytes completos).
async function corpoParaBytes(corpo: unknown): Promise<Uint8Array> {
  if (!corpo) return new Uint8Array(0);
  // Web ReadableStream (tem transformToByteArray no SDK v3) ou Node Readable.
  const comHelper = corpo as { transformToByteArray?: () => Promise<Uint8Array> };
  if (typeof comHelper.transformToByteArray === "function") {
    return comHelper.transformToByteArray();
  }
  const partes: Buffer[] = [];
  for await (const pedaco of corpo as AsyncIterable<Buffer | Uint8Array>) {
    partes.push(Buffer.from(pedaco));
  }
  return new Uint8Array(Buffer.concat(partes));
}
