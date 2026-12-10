// GET /api/stats/provas/:id?por=assunto|questao|aluno (professor dono) · dashboard da prova.
// Saida (contrato v1.2): { kpis: { fizeram, total, media, assunto_critico, questao_dificil },
// series: [{ chave, pct_erro }], prazo_vencido, alunos }. Considera so tentativas entregues.
// v1.3: com ?aluno_id=<id> (aluno que entregou, senao 404) o recorte vira individual:
// { kpis: { nota, certas, erradas }, series (erros por assunto do aluno), questoes_erradas,
//   prazo_vencido }.
import { NextResponse } from "next/server";
import { dashboardProva, dashboardProvaAluno, ErroStats } from "@/server/services/stats";
import { schemaFiltroDashboard, schemaAlunoId } from "@/lib/validacao/stats";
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

  const { searchParams } = new URL(req.url);

  // v1.3 · recorte por aluno tem precedencia quando aluno_id vem na query.
  const alunoIdBruto = searchParams.get("aluno_id");
  if (alunoIdBruto !== null) {
    const parsedAluno = schemaAlunoId.safeParse(alunoIdBruto);
    if (!parsedAluno.success) {
      return NextResponse.json({ erro: "aluno_id invalido" }, { status: 400 });
    }
    try {
      const dashboard = await dashboardProvaAluno(Number(sessao.sub), id, parsedAluno.data);
      return NextResponse.json(dashboard);
    } catch (e) {
      if (e instanceof ErroStats) {
        return NextResponse.json({ erro: e.message }, { status: e.status });
      }
      return NextResponse.json({ erro: "Erro ao carregar o dashboard" }, { status: 500 });
    }
  }

  const bruto = searchParams.get("por");
  const parsed = schemaFiltroDashboard.safeParse(bruto === null ? undefined : bruto);
  if (!parsed.success) {
    return NextResponse.json({ erro: "Filtro invalido (use assunto, questao ou aluno)" }, { status: 400 });
  }

  try {
    const dashboard = await dashboardProva(Number(sessao.sub), id, parsed.data);
    return NextResponse.json(dashboard);
  } catch (e) {
    if (e instanceof ErroStats) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao carregar o dashboard" }, { status: 500 });
  }
}
