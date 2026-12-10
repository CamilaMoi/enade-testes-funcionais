// Perfil da conta (R4, contrato v1.10).
// GET /api/perfil · perfil do usuario da sessao (aluno ou professor).
// PUT /api/perfil · { nome } · edita o nome. O nome tambem vive no payload do JWT de sessao
//   (a topbar le de la), entao a sessao e REEMITIDA aqui; sem isso a tela continuaria
//   mostrando o nome antigo ate o proximo login.
import { NextResponse } from "next/server";
import { schemaEditarPerfil } from "@/lib/validacao/perfil";
import { atualizarPerfil, obterPerfil, ErroPerfil } from "@/server/services/perfil";
import { usuarioAtual } from "@/server/auth/helpers";
import { criarSessao } from "@/server/auth/sessao";

export const dynamic = "force-dynamic";

export async function GET() {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }
  try {
    return NextResponse.json(await obterPerfil(Number(sessao.sub)));
  } catch (e) {
    if (e instanceof ErroPerfil) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao carregar o perfil" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }

  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Corpo invalido" }, { status: 400 });
  }

  const parsed = schemaEditarPerfil.safeParse(corpo);
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  try {
    const perfil = await atualizarPerfil(Number(sessao.sub), parsed.data);
    await criarSessao({
      sub: String(perfil.id),
      nome: perfil.nome,
      email: perfil.email,
      tipo: perfil.tipo,
    });
    return NextResponse.json(perfil);
  } catch (e) {
    if (e instanceof ErroPerfil) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao salvar o perfil" }, { status: 500 });
  }
}
