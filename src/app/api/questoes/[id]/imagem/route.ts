// Imagem da questao (R6, contrato v1.8).
// POST   /api/questoes/:id/imagem · professor de turma do curso da questao · multipart
//        { arquivo } JPG/PNG/WebP validado por MAGIC BYTES, ate 2MB; substitui a atual.
// DELETE /api/questoes/:id/imagem · professor de turma do curso da questao · remove.
// GET    /api/questoes/:id/imagem · serve o arquivo. Autorizacao: professor de turma do curso
//        da questao OU aluno com tentativa cuja prova contem a questao (qualquer outro: 403).
// Storage local em uploads/questoes (mesmo esquema dos materiais); o banco guarda so o caminho.
import { NextResponse } from "next/server";
import {
  lerImagemQuestao,
  removerImagemQuestao,
  salvarImagemQuestao,
  ErroQuestao,
} from "@/server/services/questoes";
import { exigirProfessor, usuarioAtual, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

function parseId(param: string): number | null {
  const n = Number(param);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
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
    const questao = await salvarImagemQuestao(Number(sessao.sub), id, { bytes });
    return NextResponse.json(questao);
  } catch (e) {
    if (e instanceof ErroQuestao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao salvar a imagem" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  const id = parseId(params.id);
  if (id === null) {
    return NextResponse.json({ erro: "Id invalido" }, { status: 400 });
  }

  try {
    const questao = await removerImagemQuestao(Number(sessao.sub), id);
    return NextResponse.json(questao);
  } catch (e) {
    if (e instanceof ErroQuestao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao remover a imagem" }, { status: 500 });
  }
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
    const { bytes, mime } = await lerImagemQuestao(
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
        "Content-Type": mime,
        "Content-Length": String(bytes.byteLength),
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof ErroQuestao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao abrir a imagem" }, { status: 500 });
  }
}
