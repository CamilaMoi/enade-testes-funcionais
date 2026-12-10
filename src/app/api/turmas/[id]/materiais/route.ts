// GET  /api/turmas/:id/materiais · lista os materiais da turma (aluno inscrito ou professor dono).
// POST /api/turmas/:id/materiais · envia material (professor dono) · multipart { titulo,
// assunto_id?, arquivo PDF <= 20MB }. Autoridade e validacao do arquivo ficam no service.
import { NextResponse } from "next/server";
import { schemaEnviarMaterial } from "@/lib/validacao/materiais";
import { listarMateriais, enviarMaterial, ErroMaterial } from "@/server/services/materiais";
import { exigirProfessor, usuarioAtual, ehNextResponse } from "@/server/auth/helpers";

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
    const materiais = await listarMateriais(
      { id: Number(sessao.sub), tipo: sessao.tipo },
      id,
    );
    return NextResponse.json(materiais);
  } catch (e) {
    if (e instanceof ErroMaterial) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao listar materiais" }, { status: 500 });
  }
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

  const parsed = schemaEnviarMaterial.safeParse({
    titulo: form.get("titulo"),
    assunto_id: form.get("assunto_id"),
  });
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File)) {
    return NextResponse.json({ erro: "Anexe um arquivo PDF" }, { status: 400 });
  }

  const bytes = new Uint8Array(await arquivo.arrayBuffer());

  try {
    const material = await enviarMaterial(
      Number(sessao.sub),
      id,
      { titulo: parsed.data.titulo, assunto_id: parsed.data.assunto_id },
      { bytes, tipo: arquivo.type },
    );
    return NextResponse.json(material, { status: 201 });
  } catch (e) {
    if (e instanceof ErroMaterial) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao enviar material" }, { status: 500 });
  }
}
