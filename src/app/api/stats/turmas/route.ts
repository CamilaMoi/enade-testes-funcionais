// GET /api/stats/turmas (professor) · turmas do professor com qtd_provas e media consolidada.
// Saida (contrato v1.2): [{ turma: { id, materia_nome, codigo, periodo }, qtd_provas, media }].
// Escopo: so as turmas que o professor administra.
import { NextResponse } from "next/server";
import { statsTurmas } from "@/server/services/stats";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function GET() {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  try {
    const turmas = await statsTurmas(Number(sessao.sub));
    return NextResponse.json(turmas);
  } catch {
    return NextResponse.json({ erro: "Erro ao carregar estatisticas" }, { status: 500 });
  }
}
