// DELETE /api/materiais/:id · exclui o material (professor dono da turma): apaga o
// registro E o arquivo do disco.
import { NextResponse } from "next/server";
import { excluirMaterial, ErroMaterial } from "@/server/services/materiais";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    await excluirMaterial(Number(sessao.sub), id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ErroMaterial) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao excluir material" }, { status: 500 });
  }
}
