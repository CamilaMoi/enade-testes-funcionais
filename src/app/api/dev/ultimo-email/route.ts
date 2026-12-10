// GET /api/dev/ultimo-email · endpoint de DEBUG/TESTE (nao faz parte do contrato de producao).
// Devolve o ultimo email registrado pelo adaptador CONSOLE, para o e2e ler o link/token sem
// depender do banco.
// SEGURANCA: so responde quando a flag EXPLICITA de teste E2E_DEBUG_EMAIL=1 esta ligada (o
// webServer do e2e liga; nenhum deploy real liga). Sem a flag, 404 em QUALQUER ambiente,
// inclusive self-host com driver console. Sem isso, o self-host de producao com driver console
// (o default) exporia o ultimo email de reset, com token valido, para qualquer chamador.
import { NextResponse } from "next/server";
import { ultimoEmailEnviado } from "@/server/email/console";

export const dynamic = "force-dynamic";

export async function GET() {
  if (process.env.E2E_DEBUG_EMAIL !== "1") {
    return NextResponse.json({ erro: "indisponivel" }, { status: 404 });
  }
  return NextResponse.json({ email: ultimoEmailEnviado() }, { status: 200 });
}
