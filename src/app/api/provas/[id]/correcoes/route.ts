// GET /api/provas/:id/correcoes (professor dono) · R6, contrato v1.8.
// Fila de correcao das questoes discursivas da prova: uma pendencia por aluno x questao
// discursiva das tentativas ENTREGUES (inclusive as entregues em branco). Saida:
// { prova, correcoes: [{ tentativa_id, aluno_id, aluno_nome, questao_id, questao_ordem,
//   enunciado, resposta_esperada, texto, nota_manual, comentario_professor, corrigida_em }],
//   pendentes }.
import { NextResponse } from "next/server";
import { listarCorrecoes, ErroTentativa } from "@/server/services/tentativas";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const fila = await listarCorrecoes(Number(sessao.sub), id);
    return NextResponse.json(fila);
  } catch (e) {
    if (e instanceof ErroTentativa) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao carregar a fila de correcao" }, { status: 500 });
  }
}
