// POST /api/turmas/entrar (aluno) · entra por codigo de convite, cria inscricao ativa
// (reativa se cancelada). Retorna a turma para a UI refletir na home.
import { NextResponse } from "next/server";
import { schemaEntrarTurma } from "@/lib/validacao/turmas";
import { entrarPorConvite, ErroTurma } from "@/server/services/turmas";
import { exigirAluno, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sessao = await exigirAluno();
  if (ehNextResponse(sessao)) return sessao;

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Corpo invalido" }, { status: 400 });
  }

  const parsed = schemaEntrarTurma.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const turma = await entrarPorConvite(Number(sessao.sub), parsed.data.codigo_convite);
    return NextResponse.json({ turma }, { status: 201 });
  } catch (e) {
    if (e instanceof ErroTurma) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao entrar na turma" }, { status: 500 });
  }
}
