// GET /api/materiais/:id/arquivo · serve o PDF inline (aluno inscrito ou professor dono).
// Content-Disposition inline com o titulo sanitizado (o nome original nunca e guardado).
import { NextResponse } from "next/server";
import { lerArquivoMaterial, ErroMaterial } from "@/server/services/materiais";
import { usuarioAtual } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const { bytes, nome_arquivo } = await lerArquivoMaterial(
      { id: Number(sessao.sub), tipo: sessao.tipo },
      id,
    );
    // ArrayBuffer proprio (BodyInit): fatia exata dos bytes lidos do disco.
    const corpo = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;

    return new NextResponse(corpo, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${nome_arquivo}"`,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof ErroMaterial) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao abrir o material" }, { status: 500 });
  }
}
