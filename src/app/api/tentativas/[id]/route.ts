// GET /api/tentativas/:id (aluno dono) · estado atual da tentativa para retomada pos-refresh:
// { tentativa, prova, termina_em, tempo_restante_s (servidor calcula), questoes (sem gabarito),
// respostas dadas }. Se o tempo esgotou e ainda esta em_andamento: AUTO-ENTREGA e devolve entregue.
import { NextResponse } from "next/server";
import { obterEstado, ErroTentativa } from "@/server/services/tentativas";
import { exigirAluno, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirAluno();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const estado = await obterEstado(Number(sessao.sub), id);
    return NextResponse.json(estado);
  } catch (e) {
    if (e instanceof ErroTentativa) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao carregar a tentativa" }, { status: 500 });
  }
}
