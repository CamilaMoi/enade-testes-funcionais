// POST /api/provas/:id/publicar (professor dono) · rascunho -> publicada.
// 409 se a prova nao estiver em rascunho.
import { NextResponse } from "next/server";
import { publicarProva, ErroProva } from "@/server/services/provas";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const prova = await publicarProva(Number(sessao.sub), id);
    return NextResponse.json(prova);
  } catch (e) {
    if (e instanceof ErroProva) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao publicar prova" }, { status: 500 });
  }
}
