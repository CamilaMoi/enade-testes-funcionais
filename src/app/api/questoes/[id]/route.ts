// GET    /api/questoes/:id (professor) · detalhe completo, com alternativas, gabarito e
//        justificativas, e a contagem usada_em_provas.
// PUT    /api/questoes/:id (professor) · edita a questao inteira; 409 se ja usada em prova.
// DELETE /api/questoes/:id (professor) · apaga com as alternativas; 409 se ja usada em prova.
// Escopo em todos: questao de curso onde o professor administra turma (senao 403/404).
// Contrato v1.4. Rotas irmas estaticas (/importar, /template) tem precedencia sobre este
// segmento dinamico no App Router, entao continuam funcionando.
import { NextResponse } from "next/server";
import { schemaEditarQuestao } from "@/lib/validacao/questoes";
import {
  detalheQuestao,
  editarQuestao,
  excluirQuestao,
  ErroQuestao,
} from "@/server/services/questoes";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const questao = await detalheQuestao(Number(sessao.sub), id);
    return NextResponse.json(questao);
  } catch (e) {
    if (e instanceof ErroQuestao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao carregar questao" }, { status: 500 });
  }
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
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
    return NextResponse.json({ erro: "Envie um JSON valido" }, { status: 400 });
  }

  const parsed = schemaEditarQuestao.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const questao = await editarQuestao(Number(sessao.sub), id, parsed.data);
    return NextResponse.json(questao);
  } catch (e) {
    if (e instanceof ErroQuestao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao editar questao" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    await excluirQuestao(Number(sessao.sub), id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ErroQuestao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao excluir questao" }, { status: 500 });
  }
}
