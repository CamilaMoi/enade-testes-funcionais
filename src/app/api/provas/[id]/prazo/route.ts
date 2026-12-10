// PATCH /api/provas/:id/prazo (professor dono) · R2 item 6 dos gaps mapeados.
// Estende ou REABRE o prazo de uma prova publicada (ou encerrada) · { prazo (ISO futuro) }.
// 400 se o prazo novo ja passou; 409 se a prova ainda e rascunho (nesse caso o caminho e
// PUT /api/provas/:id); 403 se nao for o professor dono; 404 se a prova nao existe.
// Efeitos (autoridade no servidor): prova encerrada volta a publicada; aluno SEM tentativa
// volta a poder iniciar; tentativa ja ENTREGUE continua entregue com a mesma nota; resultado
// e correcao do aluno voltam a respeitar o prazo novo.
import { NextResponse } from "next/server";
import { alterarPrazoProva, ErroProva } from "@/server/services/provas";
import { schemaAlterarPrazo } from "@/lib/validacao/provas";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Corpo invalido" }, { status: 400 });
  }

  const parsed = schemaAlterarPrazo.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const prova = await alterarPrazoProva(Number(sessao.sub), id, parsed.data.prazo);
    return NextResponse.json(prova);
  } catch (e) {
    if (e instanceof ErroProva) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao alterar o prazo da prova" }, { status: 500 });
  }
}
