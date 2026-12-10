// GET /api/turmas/:id/alunos (professor dono) · lista os alunos inscritos na turma
// (ativas primeiro; canceladas aparecem marcadas). Autoridade de dono fica no service.
// R3 (contrato v1.9) · paginada e com busca no servidor: ?busca=&pagina=
// responde { alunos, total, ativos, pagina, paginas, por_pagina }.
import { NextResponse } from "next/server";
import { listarAlunosDaTurma, ErroTurma } from "@/server/services/turmas";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  const url = new URL(req.url);
  const busca = url.searchParams.get("busca") ?? undefined;
  const paginaBruta = Number(url.searchParams.get("pagina") ?? "1");
  const pagina = Number.isInteger(paginaBruta) && paginaBruta > 0 ? paginaBruta : 1;

  try {
    const alunos = await listarAlunosDaTurma(Number(sessao.sub), id, { busca, pagina });
    return NextResponse.json(alunos);
  } catch (e) {
    if (e instanceof ErroTurma) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao listar alunos da turma" }, { status: 500 });
  }
}
