// GET /api/perfil/foto/:usuarioId (R4, contrato v1.10) · serve a foto de qualquer usuario
// para QUALQUER AUTENTICADO: o avatar aparece em telas compartilhadas (topbar, turma), e
// restringir por turma faria a foto sumir em metade dos lugares sem ganho real de privacidade
// (nome e matricula ja circulam). Anonimo recebe 401; usuario sem foto, 404 (o <img> cai no
// fallback da inicial do nome).
import { NextResponse } from "next/server";
import { lerFotoPerfil, ErroPerfil } from "@/server/services/perfil";
import { usuarioAtual } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { usuarioId: string } }) {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }

  const alvo = Number(params.usuarioId);
  if (!Number.isInteger(alvo) || alvo <= 0) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const { bytes, mime } = await lerFotoPerfil(alvo);
    // ArrayBuffer proprio (BodyInit): fatia exata dos bytes lidos do disco.
    const corpo = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;

    return new NextResponse(corpo, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof ErroPerfil) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao abrir a foto" }, { status: 500 });
  }
}
