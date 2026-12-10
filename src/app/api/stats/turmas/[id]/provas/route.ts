// GET /api/stats/turmas/:id/provas (professor dono) · provas da turma com fizeram/total/media.
// Saida (contrato v1.2): [{ prova: { id, titulo, prazo, status }, fizeram, total_alunos, media }].
import { NextResponse } from "next/server";
import { statsProvasTurma, ErroStats } from "@/server/services/stats";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const provas = await statsProvasTurma(Number(sessao.sub), id);
    return NextResponse.json(provas);
  } catch (e) {
    if (e instanceof ErroStats) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao carregar provas da turma" }, { status: 500 });
  }
}
