// PUT /api/perfil/senha (R4, contrato v1.10) · troca a senha do usuario LOGADO.
// { senha_atual, senha_nova (min 8) } · 401 quando a senha atual nao confere.
// Diferente de "esqueci a senha" (fluxo por email, onda 2): aqui a prova de identidade e a
// propria senha atual, entao nao ha token nem email envolvidos.
import { NextResponse } from "next/server";
import { schemaTrocarSenha } from "@/lib/validacao/perfil";
import { trocarSenha, ErroPerfil } from "@/server/services/perfil";
import { usuarioAtual } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function PUT(req: Request) {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Corpo invalido" }, { status: 400 });
  }

  const parsed = schemaTrocarSenha.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    await trocarSenha(Number(sessao.sub), parsed.data);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ErroPerfil) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao trocar a senha" }, { status: 500 });
  }
}
