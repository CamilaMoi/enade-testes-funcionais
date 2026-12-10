// POST /api/provas/:id/tentativas (aluno) · inicia (ou retoma) a tentativa da prova.
// 1 por aluno+prova; cronometro contado no servidor a partir de iniciada_em. Saida (contrato):
// { tentativa, termina_em (ISO), questoes: [{ id, ordem, enunciado, alternativas }] } SEM gabarito.
// Erros: 403 (aluno fora da turma / nao aluno), 404 (prova inexistente), 409 (ja entregue,
// prazo vencido, prova nao publicada, ou tempo esgotado na retomada).
// GET /api/provas/:id/tentativas (professor dono) · R2 item 10: quem fez a prova.
// Saida: [{ tentativa_id, aluno_id, aluno_nome, matricula, status, nota, entregue_em }].
import { NextResponse } from "next/server";
import { iniciarTentativa, ErroTentativa } from "@/server/services/tentativas";
import { listarTentativasDaProva, ErroProva } from "@/server/services/provas";
import { exigirAluno, exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirAluno();
  if (ehNextResponse(sessao)) return sessao;

  const provaId = parseId(params.id);
  if (provaId === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const resultado = await iniciarTentativa(Number(sessao.sub), provaId);
    return NextResponse.json(resultado, { status: 201 });
  } catch (e) {
    if (e instanceof ErroTentativa) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao iniciar a prova" }, { status: 500 });
  }
}

// GET · lista as tentativas dos alunos nesta prova (professor dono da turma).
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const provaId = parseId(params.id);
  if (provaId === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const tentativas = await listarTentativasDaProva(Number(sessao.sub), provaId);
    return NextResponse.json({ tentativas });
  } catch (e) {
    if (e instanceof ErroProva) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao carregar as tentativas" }, { status: 500 });
  }
}
