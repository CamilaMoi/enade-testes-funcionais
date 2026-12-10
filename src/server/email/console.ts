// Adaptador CONSOLE da camada de email: imprime a mensagem no log (nao envia de verdade) E
// guarda o ULTIMO email num buffer em memoria do processo. O buffer existe para o e2e conseguir
// ler o link/token do email sem depender do banco. Driver default: sem Resend configurado, e este
// que roda.
import type { Email } from "./index";

export type EmailRegistrado = {
  para: string;
  assunto: string;
  texto: string;
  html?: string;
  em: string; // ISO do instante em que foi registrado
};

// Buffer do ultimo email (memoria do processo). Vive so enquanto o servidor esta de pe.
let ultimo: EmailRegistrado | null = null;

export function ultimoEmailEnviado(): EmailRegistrado | null {
  return ultimo;
}

// Util para teste: zera o buffer.
export function limparUltimoEmail(): void {
  ultimo = null;
}

export class ConsoleEmail implements Email {
  async enviar(msg: {
    para: string;
    assunto: string;
    texto: string;
    html?: string;
  }): Promise<void> {
    ultimo = { ...msg, em: new Date().toISOString() };
    console.info(
      `[email:console] para=${msg.para} assunto="${msg.assunto}"\n${msg.texto}`,
    );
  }
}
