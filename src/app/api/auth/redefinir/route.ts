// POST /api/auth/redefinir · conclui a recuperacao trocando a senha a partir do token do email.
// Valida: token existe (por hash), nao expirado, nao usado. Ok: troca a senha (bcrypt, mesmo custo
// do cadastro), marca usado_em e invalida os outros tokens do usuario. Erros: 422 senha fraca,
// 400 token invalido/expirado/usado. Nao revela detalhe alem do necessario.
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { schemaRedefinir } from "@/lib/validacao/recuperacao";
import { redefinirSenha, ErroRecuperacao } from "@/server/services/recuperacao";

export async function POST(req: Request) {
  let corpo: unknown;
  try {
    corpo = await req.json();
  } catch {
    return NextResponse.json({ erro: "Corpo invalido" }, { status: 400 });
  }

  const parsed = schemaRedefinir.safeParse(corpo);
  if (!parsed.success) {
    // Distingue senha fraca (422) de token ausente/invalido (400).
    const problemaSenha = parsed.error.issues.some((i) => i.path[0] === "senha_nova");
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: problemaSenha ? 422 : 400 });
  }

  try {
    await redefinirSenha(parsed.data.token, parsed.data.senha_nova, {
      buscarTokenPorHash: (h) =>
        prisma.tokenRecuperacaoSenha.findFirst({
          where: { token_hash: h },
          select: { id: true, usuario_id: true, expira_em: true, usado_em: true },
        }),
      atualizarSenha: async (usuarioId, senhaHash) => {
        await prisma.usuario.update({ where: { id: usuarioId }, data: { senha_hash: senhaHash } });
      },
      marcarUsado: async (tokenId, quando) => {
        await prisma.tokenRecuperacaoSenha.update({
          where: { id: tokenId },
          data: { usado_em: quando },
        });
      },
      invalidarOutrosTokens: async (usuarioId, exetoTokenId) => {
        await prisma.tokenRecuperacaoSenha.deleteMany({
          where: { usuario_id: usuarioId, id: { not: exetoTokenId }, usado_em: null },
        });
      },
      hashSenha: (s) => bcrypt.hash(s, 10),
    });
    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (e) {
    if (e instanceof ErroRecuperacao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao redefinir a senha" }, { status: 500 });
  }
}
