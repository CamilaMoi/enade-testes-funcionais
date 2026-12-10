// POST /api/auth/recuperar · inicia a recuperacao de senha.
// Anti-enumeracao: SEMPRE responde 200 { ok: true }, exista ou nao a conta. So quando existe e
// que gera token (aleatorio forte), salva o HASH (nunca o cru), expira em 60 min, invalida os
// tokens anteriores nao usados e envia o email com o link. Rate limit por IP + rota.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { schemaRecuperar } from "@/lib/validacao/recuperacao";
import { solicitarRecuperacao } from "@/server/services/recuperacao";
import { getEmail } from "@/server/email";
import { limitadorAuth, chaveAuth } from "@/server/seguranca/limitador-taxa";

export async function POST(req: Request) {
  const chave = chaveAuth(req, "recuperar");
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

  const parsed = schemaRecuperar.safeParse(corpo);
  // Email mal formado nao tem o que recuperar; respondemos o mesmo 200 neutro (anti-enumeracao
  // tambem por forma), sem disparar nada.
  if (!parsed.success) {
    return NextResponse.json({ ok: true }, { status: 200 });
  }

  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const email = getEmail();

  await solicitarRecuperacao(parsed.data.email, {
    buscarUsuarioPorEmail: (e) =>
      prisma.usuario.findUnique({ where: { email: e }, select: { id: true, email: true } }),
    invalidarTokensAnteriores: async (usuarioId) => {
      await prisma.tokenRecuperacaoSenha.deleteMany({
        where: { usuario_id: usuarioId, usado_em: null },
      });
    },
    salvarToken: async (usuarioId, tokenHash, expiraEm) => {
      await prisma.tokenRecuperacaoSenha.create({
        data: { usuario_id: usuarioId, token_hash: tokenHash, expira_em: expiraEm },
      });
    },
    enviarEmail: (msg) => email.enviar(msg),
    appUrl,
  });

  return NextResponse.json({ ok: true }, { status: 200 });
}
