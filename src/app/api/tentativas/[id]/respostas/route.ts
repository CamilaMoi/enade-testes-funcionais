// PUT /api/tentativas/:id/respostas (aluno dono) · autosave de UMA resposta.
// Corpo: { questao_id, alternativa_id|null }. Upsert por (tentativa, questao).
// Erros: 409 (tentativa ja entregue), 410 (tempo esgotado, dispara auto-entrega),
// 422 (questao fora da prova ou alternativa fora da questao), 403/404 (dono/existencia).
import { NextResponse } from "next/server";
import { schemaSalvarResposta } from "@/lib/validacao/tentativas";
import { salvarResposta, ErroTentativa } from "@/server/services/tentativas";
import { exigirAluno, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirAluno();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Envie um JSON valido" }, { status: 400 });
  }

  const parsed = schemaSalvarResposta.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const resultado = await salvarResposta(Number(sessao.sub), id, parsed.data);
    return NextResponse.json(resultado);
  } catch (e) {
    if (e instanceof ErroTentativa) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao salvar a resposta" }, { status: 500 });
  }
}
