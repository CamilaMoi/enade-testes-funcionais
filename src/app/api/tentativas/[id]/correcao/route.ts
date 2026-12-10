// GET /api/tentativas/:id/correcao · duas visoes, mesma rota:
// - ALUNO dono, SO POS-PRAZO: 403 antes do prazo (mesmo entregue) e 403 se nao for o dono.
//   Saida: { questoes: [{ enunciado, assunto, alternativas: [{ ordem, texto, correta,
//   justificativa }], resposta_aluno (ordem marcada ou null), acertou }] }.
// - PROFESSOR dono da turma (R2 item 10), SEM restricao de prazo: alem de questoes, devolve
//   { aluno, prova, tentativa } para o banner "Visao do professor · aluno X".
// A regra "nada de gabarito antes do prazo" protege o aluno e vive no service (obterCorrecao);
// o professor e o autor da prova e ja ve o gabarito desde o preview do rascunho.
import { NextResponse } from "next/server";
import {
  obterCorrecao,
  obterCorrecaoProfessor,
  ErroTentativa,
} from "@/server/services/tentativas";
import { usuarioAtual } from "@/server/auth/helpers";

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
    if (sessao.tipo === "professor") {
      const correcao = await obterCorrecaoProfessor(Number(sessao.sub), id);
      return NextResponse.json(correcao);
    }
    const questoes = await obterCorrecao(Number(sessao.sub), id);
    return NextResponse.json({ questoes });
  } catch (e) {
    if (e instanceof ErroTentativa) {
      return NextResponse.json({ erro: e.message, ...e.extra }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao carregar a correcao" }, { status: 500 });
  }
}
