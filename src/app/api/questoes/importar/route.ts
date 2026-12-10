// POST /api/questoes/importar (professor) · multipart form-data: assunto_id + arquivo.
// O arquivo pode ser um CSV puro (fluxo original) ou, desde a R6, um .zip com UM .csv mais as
// imagens referenciadas pela coluna `imagem`. O formato e decidido pelos MAGIC BYTES, nao pela
// extensao informada pelo client. CSV de UM assunto (o assunto vem do form, nao do arquivo).
// Saida (contrato): { importadas: n, rejeitadas: [{ linha, motivo }] } (+ aviso opcional).
import { NextResponse } from "next/server";
import { schemaImportarQuestoes } from "@/lib/validacao/questoes";
import {
  ehZipPorMagicBytes,
  importarCSV,
  importarPacoteZip,
  ErroQuestao,
} from "@/server/services/questoes";
import { exigirProfessor, ehNextResponse } from "@/server/auth/helpers";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sessao = await exigirProfessor();
  if (ehNextResponse(sessao)) return sessao;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ erro: "Envie um formulario multipart valido" }, { status: 400 });
  }

  const parsed = schemaImportarQuestoes.safeParse({ assunto_id: form.get("assunto_id") });
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? "Dados invalidos";
    return NextResponse.json({ erro: msg }, { status: 400 });
  }

  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) {
    return NextResponse.json({ erro: "Anexe um arquivo CSV ou ZIP" }, { status: 400 });
  }

  // Bytes crus (nao arquivo.text()): a deteccao de encoding (UTF-8 vs windows-1252
  // do Excel BR) precisa dos bytes originais. Decodificar como UTF-8 as cegas aqui
  // corromperia acentos de arquivos latin-1 antes do parser rodar.
  const bytes = new Uint8Array(await arquivo.arrayBuffer());

  try {
    const resultado = ehZipPorMagicBytes(bytes)
      ? await importarPacoteZip(Number(sessao.sub), parsed.data.assunto_id, bytes)
      : await importarCSV(Number(sessao.sub), parsed.data.assunto_id, bytes);
    return NextResponse.json(resultado, { status: 200 });
  } catch (e) {
    if (e instanceof ErroQuestao) {
      return NextResponse.json({ erro: e.message }, { status: e.status });
    }
    return NextResponse.json({ erro: "Erro ao importar questoes" }, { status: 500 });
  }
}
