// GET    /api/provas/:id · professor dono: prova + preview com gabarito; aluno inscrito: so
//         metadados (sem questoes), apenas provas nao-rascunho.
// PUT    /api/provas/:id · professor dono, SO em rascunho (409 senao) · { titulo?, prazo?,
//         duracao_min? }. Nao re-sorteia questoes.
// DELETE /api/provas/:id · professor dono; 409 se publicada/encerrada com tentativas.
import { NextResponse } from "next/server";
import {
  detalharProva,
  editarProvaRascunho,
  excluirProva,
  ErroProva,
} from "@/server/services/provas";
import { schemaEditarProva } from "@/lib/validacao/provas";
import { exigirProfessor, usuarioAtual, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }
  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const prova = await detalharProva({ id: Number(sessao.sub), tipo: sessao.tipo }, id);
    return NextResponse.json(prova);
  } catch (e) {
    if (e instanceof ErroProva) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao carregar prova" }, { status: 500 });
  }
}

// PUT · edita o rascunho (titulo, prazo, duracao). 409 se a prova ja foi publicada.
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
    return NextResponse.json({ erro: "Corpo invalido" }, { status: 400 });
  }

  const parsed = schemaEditarProva.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const prova = await editarProvaRascunho(Number(sessao.sub), id, parsed.data);
    return NextResponse.json(prova);
  } catch (e) {
    if (e instanceof ErroProva) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao editar prova" }, { status: 500 });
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
    await excluirProva(Number(sessao.sub), id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ErroProva) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao excluir prova" }, { status: 500 });
  }
}
