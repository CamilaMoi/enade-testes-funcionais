// PUT /api/tentativas/:id/correcoes/:questaoId (professor dono da prova) · R6, contrato v1.8.
// Corpo: { nota_manual (0-100), comentario? }. Grava a correcao manual da questao discursiva
// (nota_manual, comentario_professor, corrigida_em) e RECALCULA a nota da tentativa no
// servidor: quando a ultima discursiva e corrigida, a nota deixa de ser null e o aluno passa a
// ver o resultado. Erros: 403 (nao-dono), 404 (tentativa/questao fora da prova), 409 (tentativa
// nao entregue), 422 (questao nao e discursiva).
import { NextResponse } from "next/server";
import { schemaCorrigirDiscursiva } from "@/lib/validacao/tentativas";
import { corrigirDiscursiva, ErroTentativa } from "@/server/services/tentativas";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function PUT(
  req: Request,
  { params }: { params: { id: string; questaoId: string } },
) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const tentativaId = parseId(params.id);
  const questaoId = parseId(params.questaoId);
  if (tentativaId === null || questaoId === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Envie um JSON valido" }, { status: 400 });
  }

  const parsed = schemaCorrigirDiscursiva.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const resultado = await corrigirDiscursiva(Number(sessao.sub), tentativaId, questaoId, {
      nota_manual: parsed.data.nota_manual,
      comentario: parsed.data.comentario,
    });
    return NextResponse.json(resultado);
  } catch (e) {
    if (e instanceof ErroTentativa) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao salvar a correcao" }, { status: 500 });
  }
}
