// Foto do perfil (R4, contrato v1.10) · sempre a do usuario da sessao.
// POST   /api/perfil/foto · multipart { arquivo } JPG/PNG/WebP ate 2MB, validado por
//        MAGIC BYTES (mesmo criterio da imagem de questao); substitui a atual.
// DELETE /api/perfil/foto · remove a foto e volta o avatar para a inicial do nome.
import { NextResponse } from "next/server";
import { removerFotoPerfil, salvarFotoPerfil, ErroPerfil } from "@/server/services/perfil";
import { usuarioAtual } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ erro: "Envie um formulario multipart valido" }, { status: 400 });
  }

  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File)) {
    return NextResponse.json({ erro: "Anexe uma imagem" }, { status: 400 });
  }

  const bytes = new Uint8Array(await arquivo.arrayBuffer());

  try {
    return NextResponse.json(await salvarFotoPerfil(Number(sessao.sub), { bytes }));
  } catch (e) {
    if (e instanceof ErroPerfil) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao salvar a foto" }, { status: 500 });
  }
}

export async function DELETE() {
  const sessao = await usuarioAtual();
  if (!sessao) {
    return NextResponse.json({ erro: "Nao autenticado" }, { status: 401 });
  }
  try {
    return NextResponse.json(await removerFotoPerfil(Number(sessao.sub)));
  } catch (e) {
    if (e instanceof ErroPerfil) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao remover a foto" }, { status: 500 });
  }
}
