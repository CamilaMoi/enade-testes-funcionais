// GET  /api/questoes?assunto_id=&busca=&pagina= (professor) · lista paginada (20/pagina) das
// questoes dos cursos onde o professor administra ao menos uma turma. Filtro opcional por
// assunto e busca por texto no enunciado. Cada item traz usada_em_provas (contrato v1.4),
// tipo e tem_imagem (v1.8).
// POST /api/questoes (professor) · R6, contrato v1.8: cria questao manualmente pela UI.
// multipla escolha = 4 alternativas + justificativas + a correta; discursiva = enunciado +
// resposta_esperada (obrigatoria). O import por CSV segue criando SO multipla escolha.
import { NextResponse } from "next/server";
import { schemaCriarQuestao, schemaListarQuestoes } from "@/lib/validacao/questoes";
import {
  criarQuestao,
  listarQuestoes,
  ErroQuestao,
  type DadosCriarQuestao,
} from "@/server/services/questoes";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const { searchParams } = new URL(req.url);
  const parsed = schemaListarQuestoes.safeParse({
    assunto_id: searchParams.get("assunto_id"),
    busca: searchParams.get("busca"),
    pagina: searchParams.get("pagina"),
  });
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Parametro invalido";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const lista = await listarQuestoes(Number(sessao.sub), parsed.data);
    return NextResponse.json(lista);
  } catch (e) {
    if (e instanceof ErroQuestao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao listar questoes" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Envie um JSON valido" }, { status: 400 });
  }

  const parsed = schemaCriarQuestao.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  const d = parsed.data;
  const dados: DadosCriarQuestao =
    d.tipo === "discursiva"
      ? {
          tipo: "discursiva",
          assunto_id: d.assunto_id,
          enunciado: d.enunciado,
          fonte: d.fonte,
          resposta_esperada: d.resposta_esperada!,
        }
      : {
          tipo: "multipla_escolha",
          assunto_id: d.assunto_id,
          enunciado: d.enunciado,
          fonte: d.fonte,
          correta: d.correta!,
          alternativas: d.alternativas!,
        };

  try {
    const questao = await criarQuestao(Number(sessao.sub), dados);
    return NextResponse.json(questao, { status: 201 });
  } catch (e) {
    if (e instanceof ErroQuestao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao criar questao" }, { status: 500 });
  }
}
