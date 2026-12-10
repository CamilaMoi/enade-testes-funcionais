// POST /api/turmas (professor) · cria turma, gera codigo_convite unico.
// GET  /api/turmas          · aluno: turmas inscritas; professor: turmas que administra.
import { NextResponse } from "next/server";
import { schemaCriarTurma } from "@/lib/validacao/turmas";
import { criarTurma, listarTurmas, ErroTurma } from "@/server/services/turmas";
import { exigirProfessor, usuarioAtual, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Corpo invalido" }, { status: 400 });
  }

  const parsed = schemaCriarTurma.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const turma = await criarTurma(Number(sessao.sub), parsed.data);
    return NextResponse.json({ turma }, { status: 201 });
  } catch (e) {
    if (e instanceof ErroTurma) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao criar turma" }, { status: 500 });
  }
}

export async function GET() {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }
  const turmas = await listarTurmas({ id: Number(sessao.sub), tipo: sessao.tipo });
  return NextResponse.json(turmas);
}
