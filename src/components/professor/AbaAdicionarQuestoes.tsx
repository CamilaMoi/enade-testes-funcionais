"use client";
// Aba "Adicionar questoes" (professor) · pagina inteira do prototipo (index.html, panep-questoes).
// Layout: 2 colunas. Esquerda: select de assunto (/api/assuntos?curso_id=) + dropzone tracejada
// de upload .csv + botao pill "Adicionar ao banco" (desabilitado sem arquivo + assunto).
// Direita: cartao "Formato do arquivo" com lista de colunas + botao "Baixar template".
// Consome o contrato: POST /api/questoes/importar (multipart) e GET /api/assuntos.
// Reusa componentes do core: Cartao, Botao (pill/outline), Campo (Label/Select), Icone, Eyebrow.
import { useEffect, useRef, useState } from "react";
import { Botao } from "@/components/ui/Botao";
import { Cartao } from "@/components/ui/Cartao";
import { Label, Select } from "@/components/ui/Campo";
import { Eyebrow } from "@/components/ui/Eyebrow";

type Assunto = { id: number; nome: string; qtd_questoes: number };
type LinhaRejeitada = { linha: number; motivo: string };
type ResultadoImport = { importadas: number; rejeitadas: LinhaRejeitada[]; aviso?: string };

// colunas do CSV real (o assunto NAO vem no CSV: vem do seletor).
// R6 · tipo e resposta_esperada sao opcionais: arquivo sem elas importa tudo como multipla
// escolha, igual antes. Imagem de questao nao vem por CSV (so pelo banco de questoes).
const COLUNAS_TEMPLATE = [
  "enunciado",
  "alternativa_a, alternativa_b, alternativa_c, alternativa_d (só múltipla escolha)",
  "correta (A, B, C ou D · só múltipla escolha)",
  "justificativa_a, justificativa_b, justificativa_c, justificativa_d (só múltipla escolha)",
  "fonte (opcional)",
  "tipo (opcional: multipla_escolha ou discursiva · vazio = múltipla escolha)",
  "resposta_esperada (obrigatória só na discursiva)",
  "imagem (opcional: nome do arquivo, ex. q12.png · só no envio por .zip)",
];

export function AbaAdicionarQuestoes({ cursoId }: { cursoId: number }) {
  const [assuntos, setAssuntos] = useState<Assunto[]>([]);
  const [carregandoAssuntos, setCarregandoAssuntos] = useState(true);
  const [assuntoId, setAssuntoId] = useState<string>("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoImport | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // carrega os assuntos do curso da turma
  async function carregarAssuntos() {
    setCarregandoAssuntos(true);
    try {
      const resp = await fetch(`/api/assuntos?curso_id=${cursoId}`, { cache: "no-store" });
      if (resp.ok) {
        setAssuntos((await resp.json()) as Assunto[]);
      }
    } finally {
      setCarregandoAssuntos(false);
    }
  }

  useEffect(() => {
    void carregarAssuntos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursoId]);

  function aoSelecionarArquivo(f: File | null) {
    setArquivo(f);
    setResultado(null);
    setErro(null);
  }

  async function baixarTemplate() {
    // baixa via link para preservar o header Content-Disposition attachment
    const a = document.createElement("a");
    a.href = "/api/questoes/template";
    a.download = "template-questoes.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function importar() {
    if (!arquivo || !assuntoId) return;
    setEnviando(true);
    setErro(null);
    setResultado(null);
    try {
      const form = new FormData();
      form.append("assunto_id", assuntoId);
      form.append("arquivo", arquivo);
      const resp = await fetch("/api/questoes/importar", { method: "POST", body: form });
      const dados = await resp.json();
      if (!resp.ok) {
        setErro(dados?.erro ?? "Falha ao importar");
        return;
      }
      setResultado(dados as ResultadoImport);
      setArquivo(null);
      if (inputRef.current) inputRef.current.value = "";
      // atualiza contagem de questoes por assunto
      void carregarAssuntos();
    } catch {
      setErro("Falha de rede ao importar");
    } finally {
      setEnviando(false);
    }
  }

  const podeEnviar = Boolean(arquivo && assuntoId) && !enviando;

  return (
    <div className="w-full">
      <Eyebrow>Banco de questões</Eyebrow>
      <h3 className="font-bold text-xl mb-1">Adicionar questões ao banco</h3>
      <p className="text-sm text-uea-muted mb-6">
        Importe questões por planilha CSV para padronizar a adição. Cada CSV é de{" "}
        <b>um único assunto</b> (ao gerar provas o professor combina vários numa nuvem).
      </p>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* coluna esquerda: upload */}
        <Cartao>
          <Label htmlFor="assunto-import">Assunto</Label>
          <Select
            id="assunto-import"
            aria-label="Assunto"
            className="mb-4"
            value={assuntoId}
            onChange={(e) => {
              setAssuntoId(e.target.value);
              setResultado(null);
              setErro(null);
            }}
            disabled={carregandoAssuntos}
          >
            <option value="">
              {carregandoAssuntos ? "Carregando assuntos..." : "Selecione um assunto"}
            </option>
            {assuntos.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome} ({a.qtd_questoes})
              </option>
            ))}
          </Select>

          <Label>Carregar arquivo (CSV ou ZIP)</Label>
          <label
            className="flex flex-col items-center justify-center gap-2 border-2 border-dashed border-uea-border rounded-xl py-12 text-uea-muted cursor-pointer hover:border-uea-leaf hover:bg-uea-bg mb-5"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0] ?? null;
              if (f) aoSelecionarArquivo(f);
            }}
          >
            <svg
              width={28}
              height={28}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            {arquivo ? (
              <span className="text-uea-text font-medium">{arquivo.name}</span>
            ) : (
              <span>
                Arraste o .csv ou o .zip aqui ou{" "}
                <span className="text-uea-leaf font-semibold">selecione</span>
              </span>
            )}
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv,.zip,application/zip"
              className="hidden"
              aria-label="Carregar arquivo CSV"
              onChange={(e) => aoSelecionarArquivo(e.target.files?.[0] ?? null)}
            />
          </label>

          <Botao
            variante="pill"
            onClick={importar}
            disabled={!podeEnviar}
            aria-label="Adicionar ao banco"
          >
            {enviando ? "Importando..." : "Adicionar ao banco"}
          </Botao>

          {/* erro de arquivo/servidor */}
          {erro ? (
            <div
              role="alert"
              className="mt-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-3"
            >
              {erro}
            </div>
          ) : null}

          {/* resultado do import */}
          {resultado ? (
            <div className="mt-4 space-y-3">
              <div
                role="status"
                className="text-sm font-semibold text-uea-dark bg-uea-bg border border-uea-border rounded-lg px-4 py-3 flex items-center gap-2"
              >
                <span className="w-5 h-5 rounded-full bg-uea-leaf text-white flex items-center justify-center shrink-0">
                  <svg
                    width={13}
                    height={13}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </span>
                {resultado.importadas}{" "}
                {resultado.importadas === 1 ? "questão adicionada" : "questões adicionadas"}
              </div>

              {resultado.aviso ? (
                <div className="text-sm text-[#92400E] bg-[#FEF3C7] border border-[#FCD34D] rounded-lg px-4 py-3">
                  {resultado.aviso}
                </div>
              ) : null}

              {resultado.rejeitadas.length > 0 ? (
                <div className="border border-uea-border rounded-lg overflow-hidden">
                  <div className="bg-uea-bg px-4 py-2 text-sm font-semibold text-uea-text border-b border-uea-border">
                    {resultado.rejeitadas.length}{" "}
                    {resultado.rejeitadas.length === 1
                      ? "linha rejeitada"
                      : "linhas rejeitadas"}
                  </div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-uea-muted border-b border-uea-border">
                        <th className="px-4 py-2 font-medium w-20">Linha</th>
                        <th className="px-4 py-2 font-medium">Motivo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {resultado.rejeitadas.map((r) => (
                        <tr key={r.linha} className="border-b border-uea-border last:border-0">
                          <td className="px-4 py-2 tabular-nums text-uea-text">{r.linha}</td>
                          <td className="px-4 py-2 text-uea-text">{r.motivo}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          ) : null}
        </Cartao>

        {/* coluna direita: formato do arquivo */}
        <Cartao>
          <Eyebrow className="mb-2">Formato do arquivo</Eyebrow>
          <p className="text-sm text-uea-muted mb-4">
            O CSV deve ter uma questão por linha, com as colunas:
          </p>
          <ul className="text-sm space-y-1.5 mb-5">
            {COLUNAS_TEMPLATE.map((col) => (
              <li key={col} className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-uea-leaf shrink-0" />
                {col}
              </li>
            ))}
          </ul>
          <p className="text-sm text-uea-muted mb-5">
            O assunto não vai no arquivo: é o que você escolhe no seletor ao lado. Separador
            vírgula ou ponto-e-vírgula; primeira linha é o cabeçalho. Na linha discursiva,
            deixe alternativas, justificativas e correta em branco.
          </p>
          <p className="text-sm text-uea-muted mb-5">
            Para importar com imagens, envie um <b>.zip</b> com o .csv e as imagens dentro (JPG,
            PNG ou WebP de até 2 MB cada). A coluna <b>imagem</b> guarda só o nome do arquivo,
            e o casamento ignora a pasta. Num .csv puro essa coluna precisa ficar vazia.
          </p>
          <Botao variante="outline" className="text-sm px-5 py-2.5" onClick={baixarTemplate}>
            Baixar template
          </Botao>
        </Cartao>
      </div>
    </div>
  );
}
