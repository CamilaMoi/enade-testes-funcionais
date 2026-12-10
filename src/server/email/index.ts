// Camada de email abstrata (mesmo padrao do storage): desacopla a REGRA DE NEGOCIO (montar a
// mensagem de recuperacao) do MEIO de entrega. Dois adaptadores concretos implementam a mesma
// interface: CONSOLE (dev/teste/CI · imprime no log e guarda o ultimo email num buffer em
// memoria, para o e2e ler o link sem depender de banco) e RESEND (staging · REST, sem SDK). O
// adaptador ativo e escolhido no boot por variavel de ambiente; sem Resend configurado, cai no
// console e nada e enviado de verdade.
import { ConsoleEmail } from "./console";
import { ResendEmail } from "./resend";

export interface Email {
  // Envia (ou registra) a mensagem. Falha lanca; quem chama decide o que fazer.
  enviar(msg: { para: string; assunto: string; texto: string; html?: string }): Promise<void>;
}

// Resend so quando EMAIL_DRIVER=resend E RESEND_API_KEY presente; qualquer coisa fora disso cai
// no console. Sem a chave, o adaptador Resend nao tem como funcionar, entao o console e o default
// seguro (o codigo do Resend fica pronto e testavel por unidade, ligando por env quando a conta
// existir).
export function driverResendAtivo(): boolean {
  return process.env.EMAIL_DRIVER === "resend" && Boolean(process.env.RESEND_API_KEY);
}

// Fabrica com cache de instancia (singleton por processo). Loga uma unica linha no boot dizendo
// qual driver ficou ativo, igual ao storage.
let instancia: Email | null = null;

export function getEmail(): Email {
  if (instancia) return instancia;

  if (driverResendAtivo()) {
    instancia = new ResendEmail();
    console.info("[email] driver ativo: resend (API REST)");
  } else {
    instancia = new ConsoleEmail();
    if (process.env.EMAIL_DRIVER === "resend") {
      console.info(
        "[email] driver ativo: console (EMAIL_DRIVER=resend pedido, mas falta RESEND_API_KEY)",
      );
    } else {
      console.info("[email] driver ativo: console (imprime no log; nao envia de verdade)");
    }
  }
  return instancia;
}
