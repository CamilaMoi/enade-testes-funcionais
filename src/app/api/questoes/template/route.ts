// GET /api/questoes/template (professor) · devolve o CSV template para download.
// Adicao ao contrato aprovada pelo coordenador. Content-Disposition attachment,
// header canonico + 1 linha de exemplo, BOM UTF-8 para abrir bem no Excel.
import { NextResponse } from "next/server";
import { gerarTemplateCSV } from "@/server/services/questoes";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function GET() {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const csv = gerarTemplateCSV();
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="template-questoes.csv"',
    },
  });
}
