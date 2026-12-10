// DELETE /api/turmas/:id/inscricao (aluno) · cancela a propria inscricao na turma.
import { NextResponse } from "next/server";
import { cancelarInscricao, ErroTurma } from "@/server/services/turmas";
import { exigirAluno, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirAluno();
  if (ehNextResponse(sessao)) return sessao;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    await cancelarInscricao(Number(sessao.sub), id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ErroTurma) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao cancelar inscricao" }, { status: 500 });
  }
}
