// GET /api/historico (aluno) · turmas em que participa/participou (mesmo inscricao cancelada,
// se tem tentativa), com as provas feitas. Saida (contrato):
// [{ turma: { id, materia_nome, codigo }, provas: [{ tentativa_id, titulo, nota, prazo,
// entregue_em }] }]. nota null enquanto o prazo nao vencer (nada libera antes do prazo).
import { NextResponse } from "next/server";
import { obterHistorico } from "@/server/services/historico";
import { exigirAluno, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function GET() {
  const sessao = await exigirAluno();
  if (ehNextResponse(sessao)) return sessao;

  try {
    const turmas = await obterHistorico(Number(sessao.sub));
    return NextResponse.json(turmas);
  } catch {
    return NextResponse.json({ erro: "Erro ao carregar o historico" }, { status: 500 });
  }
}
