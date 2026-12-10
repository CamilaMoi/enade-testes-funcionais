// GET /api/auth/me · retorna o usuario da sessao ou 401.
import { NextResponse } from "next/server";
import { usuarioAtual } from "@/server/auth/helpers";

export async function GET() {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }
  return NextResponse.json({
    usuario: {
      id: Number(sessao.sub),
      nome: sessao.nome,
      email: sessao.email,
      tipo: sessao.tipo,
    },
  });
}
