// GET /api/tentativas/:id/resultado (aluno dono) · SO POS-PRAZO da prova.
// 403 antes do prazo (mesmo entregue) e 403 se nao for o dono. Saida (contrato):
// { nota, certas, erradas, erros_por_assunto: [{ assunto, pct_erro }] } (ordenado desc).
// Nada de nota/gabarito antes do prazo: a regra vive no service (obterResultado).
import { NextResponse } from "next/server";
import { obterResultado, ErroTentativa } from "@/server/services/tentativas";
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
    const resultado = await obterResultado(Number(sessao.sub), id);
    return NextResponse.json(resultado);
  } catch (e) {
    if (e instanceof ErroTentativa) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao carregar o resultado" }, { status: 500 });
  }
}
