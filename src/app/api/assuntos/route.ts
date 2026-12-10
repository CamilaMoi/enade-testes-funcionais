// GET /api/assuntos?curso_id= · lista assuntos do curso com qtd_questoes.
// Consumido pelo select da aba "Adicionar questoes" do professor.
import { NextResponse } from "next/server";
import { schemaListarAssuntos } from "@/lib/validacao/questoes";
import { listarAssuntos } from "@/server/services/questoes";
import { usuarioAtual } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const parsed = schemaListarAssuntos.safeParse({ curso_id: searchParams.get("curso_id") });
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Parametro invalido";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  const assuntos = await listarAssuntos(parsed.data.curso_id);
  return NextResponse.json(assuntos);
}
