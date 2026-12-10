// POST /api/questoes/:id/versao (R5, contrato v1.10) · clona a questao como uma questao NOVA
// e editavel no mesmo assunto. Saida do beco sem saida da questao travada por uso em prova:
// o historico das provas aplicadas continua apontando para a original, e o professor edita a
// copia. Resposta: QuestaoDetalhe da questao criada (mesmo shape de GET /api/questoes/:id).
import { NextResponse } from "next/server";
import { criarVersaoQuestao, ErroQuestao } from "@/server/services/questoes";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const questao = await criarVersaoQuestao(Number(sessao.sub), id);
    return NextResponse.json(questao, { status: 201 });
  } catch (e) {
    if (e instanceof ErroQuestao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao criar a nova versão" }, { status: 500 });
  }
}
