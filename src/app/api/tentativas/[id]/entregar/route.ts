// POST /api/tentativas/:id/entregar (aluno dono) · entrega a prova.
// Idempotente: calcula e grava a nota no servidor, marca entregue. Se o tempo ja tinha
// esgotado, entrega com o horario de termino. NAO devolve nota/gabarito (resultado = Etapa 7).
// Saida: { tentativa } com status entregue. Erros: 403/404 (dono/existencia).
import { NextResponse } from "next/server";
import { entregarTentativa, ErroTentativa } from "@/server/services/tentativas";
import { exigirAluno, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirAluno();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const resultado = await entregarTentativa(Number(sessao.sub), id);
    return NextResponse.json(resultado);
  } catch (e) {
    if (e instanceof ErroTentativa) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao entregar a prova" }, { status: 500 });
  }
}
