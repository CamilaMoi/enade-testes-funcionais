// GET /api/materias (professor) · catalogo de materias para montar turma.
import { NextResponse } from "next/server";
import { listarMaterias } from "@/server/services/turmas";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function GET() {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const materias = await listarMaterias();
  return NextResponse.json(materias);
}
