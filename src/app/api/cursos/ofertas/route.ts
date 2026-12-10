// GET /api/cursos/ofertas · lista de ofertas para o select do cadastro de aluno.
import { NextResponse } from "next/server";
import { listarOfertas } from "@/server/services/cursos";

// Sempre consulta o banco em tempo de requisicao (nao prerender estatico).
export const dynamic = "force-dynamic";

export async function GET() {
  const ofertas = await listarOfertas();
  return NextResponse.json(ofertas);
}
