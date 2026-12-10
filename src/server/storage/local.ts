// Adaptador LOCAL da camada de storage: bytes em disco, sob `process.cwd()/uploads/<chave>`.
// E o comportamento historico do app (o volume uploads/ ja e ignorado pelo git e coberto pelo
// backup do deploy). Driver default: sem R2 configurado, e este que roda, e o app se comporta
// exatamente como antes desta camada existir.
import { promises as fs } from "fs";
import path from "path";
import type { Storage } from "./index";
import { contentTypePorExtensao } from "./index";

const RAIZ = path.join(process.cwd(), "uploads");

// Resolve a chave relativa ("questoes/12.png") para caminho absoluto no volume, aplicando
// path.basename a CADA segmento. Isso fecha path traversal por segmento (um ".." ou caminho
// absoluto embutido na chave e neutralizado), a mesma protecao que os services faziam com
// path.basename antes desta camada.
function caminho(chave: string): string {
  const segmentos = chave
    .split(/[\\/]/)
    .map((s) => path.basename(s))
    .filter((s) => s !== "" && s !== "." && s !== "..");
  return path.join(RAIZ, ...segmentos);
}

export class LocalStorage implements Storage {
  // contentType nao e persistido no LOCAL: a extensao da chave e a fonte de verdade na leitura
  // (mesma logica de antes desta camada), entao a assinatura o omite. Satisfaz a interface
  // Storage mesmo assim: uma implementacao pode ter menos parametros que o contrato.
  async salvar(chave: string, bytes: Uint8Array): Promise<void> {
    const destino = caminho(chave);
    await fs.mkdir(path.dirname(destino), { recursive: true });
    await fs.writeFile(destino, bytes);
  }

  async ler(chave: string): Promise<{ bytes: Uint8Array; contentType: string } | null> {
    try {
      const buffer = await fs.readFile(caminho(chave));
      return { bytes: new Uint8Array(buffer), contentType: contentTypePorExtensao(chave) };
    } catch {
      return null; // ENOENT (ou qualquer falha de leitura): trata como ausente, quem chama da 404
    }
  }

  async remover(chave: string): Promise<void> {
    try {
      await fs.unlink(caminho(chave));
    } catch {
      // arquivo ja nao existia: idempotente
    }
  }

  async tamanho(chave: string): Promise<number | null> {
    try {
      const info = await fs.stat(caminho(chave));
      return info.size;
    } catch {
      return null;
    }
  }
}
