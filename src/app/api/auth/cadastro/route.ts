// POST /api/auth/cadastro · cria usuario (aluno/professor) e abre sessao.
import { NextResponse } from "next/server";
import { schemaCadastro } from "@/lib/validacao/auth";
import { cadastrar, paraPayload, ErroAuth } from "@/server/services/auth";
import { criarSessao } from "@/server/auth/sessao";
import { limitadorAuth, chaveAuth } from "@/server/seguranca/limitador-taxa";

export async function POST(req: Request) {
  // H3 · rate limit por IP + rota (protege contra abuso do cadastro).
  const chave = chaveAuth(req, "cadastro");
  if (!limitadorAuth.permitir(chave, Date.now()).ok) {
    return NextResponse.json(
      { erro: "Muitas tentativas. Aguarde um momento e tente novamente." },
      { status: 429 },
    );
  }

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Corpo invalido" }, { status: 400 });
  }

  const parsed = schemaCadastro.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const usuario = await cadastrar(parsed.data);
    await criarSessao(paraPayload(usuario));
    // sucesso: zera a contagem para nao penalizar cadastros validos.
    limitadorAuth.resetar(chave);
    return NextResponse.json({ usuario }, { status: 201 });
  } catch (e) {
    if (e instanceof ErroAuth) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao cadastrar" }, { status: 500 });
  }
}
