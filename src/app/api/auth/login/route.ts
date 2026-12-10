// POST /api/auth/login · autentica por matricula OU email e abre sessao.
import { NextResponse } from "next/server";
import { schemaLogin } from "@/lib/validacao/auth";
import { login, paraPayload, ErroAuth } from "@/server/services/auth";
import { criarSessao } from "@/server/auth/sessao";
import { limitadorAuth, chaveAuth } from "@/server/seguranca/limitador-taxa";

export async function POST(req: Request) {
  // H3 · rate limit por IP + rota (protege contra brute-force no login).
  const chave = chaveAuth(req, "login");
  if (!limitadorAuth.permitir(chave, Date.now()).ok) {
    return NextResponse.json(
      { erro: "Muitas tentativas. Aguarde um momento e tente novamente." },
      { status: 429 },
    );
  }

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Corpo invalido" }, { status: 400 });
  }

  const parsed = schemaLogin.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const usuario = await login(parsed.data);
    await criarSessao(paraPayload(usuario));
    // sucesso: zera a contagem para nao penalizar logins validos repetidos.
    limitadorAuth.resetar(chave);
    return NextResponse.json({ usuario }, { status: 200 });
  } catch (e) {
    if (e instanceof ErroAuth) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao entrar" }, { status: 500 });
  }
}
