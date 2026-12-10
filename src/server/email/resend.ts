// Adaptador RESEND da camada de email: envia via API REST (sem SDK, so fetch). Ativado por env
// quando EMAIL_DRIVER=resend e RESEND_API_KEY presente (staging). O codigo fica pronto e testavel
// por unidade mesmo sem a conta: montarRequisicaoResend e pura e monta a requisicao correta.
import type { Email } from "./index";

const ENDPOINT = "https://api.resend.com/emails";
// Remetente default do sandbox do Resend (funciona sem dominio verificado). Em staging, defina
// RESEND_FROM com um remetente de dominio verificado.
const FROM_DEFAULT = "ENADE <onboarding@resend.dev>";

export type RequisicaoResend = {
  url: string;
  headers: Record<string, string>;
  body: string;
};

// Pura e testavel: monta a requisicao correta sem chamar a API.
export function montarRequisicaoResend(
  msg: { para: string; assunto: string; texto: string; html?: string },
  cfg: { apiKey: string; from?: string },
): RequisicaoResend {
  const corpo: Record<string, unknown> = {
    from: cfg.from || FROM_DEFAULT,
    to: [msg.para],
    subject: msg.assunto,
    text: msg.texto,
  };
  if (msg.html) corpo.html = msg.html;

  return {
    url: ENDPOINT,
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(corpo),
  };
}

export class ResendEmail implements Email {
  async enviar(msg: {
    para: string;
    assunto: string;
    texto: string;
    html?: string;
  }): Promise<void> {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      throw new Error("RESEND_API_KEY ausente; nao e possivel enviar email via Resend.");
    }
    const req = montarRequisicaoResend(msg, { apiKey, from: process.env.RESEND_FROM });
    const res = await fetch(req.url, { method: "POST", headers: req.headers, body: req.body });
    if (!res.ok) {
      const detalhe = await res.text().catch(() => "");
      throw new Error(`Falha ao enviar email via Resend (${res.status}): ${detalhe}`);
    }
  }
}
