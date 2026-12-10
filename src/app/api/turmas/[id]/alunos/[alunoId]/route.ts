// DELETE /api/turmas/:id/alunos/:alunoId (professor dono) · remove o aluno da turma
// cancelando a inscricao (mesmo efeito de o aluno sair sozinho). Historico preservado.
import { NextResponse } from "next/server";
import { removerAlunoDaTurma, ErroTurma } from "@/server/services/turmas";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function DELETE(
  _req: Request,
  { params }: { params: { id: string; alunoId: string } },
) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const turmaId = parseId(params.id);
  const alunoId = parseId(params.alunoId);
  if (turmaId === null || alunoId === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    await removerAlunoDaTurma(Number(sessao.sub), turmaId, alunoId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ErroTurma) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao remover aluno da turma" }, { status: 500 });
  }
}
