// POST /api/provas (professor) · monta a prova por nuvem de assuntos, sorteia questoes no
// servidor e cria em rascunho. Saida (contrato): { prova + questoes: preview com gabarito }.
// Erros: 400 (soma != total ou validacao), 422 (questoes insuficientes, com
// disponivel_por_assunto), 403/404 (autoridade sobre a turma).
import { NextResponse } from "next/server";
import { schemaCriarProva } from "@/lib/validacao/provas";
import { gerarProva, ErroProva } from "@/server/services/provas";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Envie um JSON valido" }, { status: 400 });
  }

  const parsed = schemaCriarProva.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const resultado = await gerarProva(Number(sessao.sub), parsed.data);
    // { prova (campos no topo) + questoes: preview com gabarito }
    return NextResponse.json(resultado, { status: 201 });
  } catch (e) {
    if (e instanceof ErroProva) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao gerar prova" }, { status: 500 });
  }
}
