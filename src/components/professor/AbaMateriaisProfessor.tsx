"use client";
// Aba "Material de estudo" (professor) · onda 2, feature 2.
// Esquerda: formulario de envio (titulo, assunto opcional, dropzone de PDF ate 20MB).
// Direita: lista dos materiais da turma (titulo, assunto, data, tamanho) com "Ler" e "Excluir"
// (modal destrutivo). Consome o contrato: GET/POST /api/turmas/:id/materiais,
// DELETE /api/materiais/:id, GET /api/materiais/:id/arquivo. Nada de Prisma na UI.
import { useCallback, useEffect, useRef, useState } from "react";
import { Botao } from "@/components/ui/Botao";
import { Cartao } from "@/components/ui/Cartao";
import { Input, Label, Select } from "@/components/ui/Campo";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { Icone } from "@/components/ui/Icone";
import { Modal } from "@/components/ui/Modal";
import { formatarData, formatarTamanho } from "@/lib/utils";

type Assunto = { id: number; nome: string; qtd_questoes: number };
type Material = {
  id: number;
  titulo: string;
  assunto: string | null;
  enviado_em: string;
  tamanho_bytes: number;
};

const LIMITE_MB = 20;

export function AbaMateriaisProfessor({
  turmaId,
  cursoId,
}: {
  turmaId: number;
  cursoId: number;
}) {
  const [materiais, setMateriais] = useState<Material[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [assuntos, setAssuntos] = useState<Assunto[]>([]);

  const [titulo, setTitulo] = useState("");
  const [assuntoId, setAssuntoId] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [aExcluir, setAExcluir] = useState<Material | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [erroExcluir, setErroExcluir] = useState<string | null>(null);

  const carregarMateriais = useCallback(async () => {
    setCarregando(true);
    try {
      const resp = await fetch(`/api/turmas/${turmaId}/materiais`, { cache: "no-store" });
      if (resp.ok) setMateriais((await resp.json()) as Material[]);
    } finally {
      setCarregando(false);
    }
  }, [turmaId]);

  useEffect(() => {
    void carregarMateriais();
  }, [carregarMateriais]);

  useEffect(() => {
    let ativo = true;
    void (async () => {
      const resp = await fetch(`/api/assuntos?curso_id=${cursoId}`, { cache: "no-store" });
      if (resp.ok && ativo) setAssuntos((await resp.json()) as Assunto[]);
    })();
    return () => {
      ativo = false;
    };
  }, [cursoId]);

  function aoSelecionarArquivo(f: File | null) {
    setArquivo(f);
    setErro(null);
    setSucesso(null);
  }

  async function enviar() {
    if (!arquivo || titulo.trim().length === 0) return;
    setEnviando(true);
    setErro(null);
    setSucesso(null);
    try {
      const form = new FormData();
      form.append("titulo", titulo.trim());
      form.append("assunto_id", assuntoId);
      form.append("arquivo", arquivo);
      const resp = await fetch(`/api/turmas/${turmaId}/materiais`, {
        method: "POST",
        body: form,
      });
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErro(dados?.erro ?? "Não foi possível enviar o material");
        return;
      }
      setSucesso(`Material "${dados.titulo}" enviado`);
      setTitulo("");
      setAssuntoId("");
      setArquivo(null);
      if (inputRef.current) inputRef.current.value = "";
      await carregarMateriais();
    } catch {
      setErro("Falha de conexão ao enviar o material");
    } finally {
      setEnviando(false);
    }
  }

  async function excluir() {
    if (!aExcluir) return;
    setExcluindo(true);
    setErroExcluir(null);
    try {
      const resp = await fetch(`/api/materiais/${aExcluir.id}`, { method: "DELETE" });
      if (!resp.ok) {
        const dados = await resp.json().catch(() => ({}));
        setErroExcluir(dados?.erro ?? "Não foi possível excluir o material");
        return;
      }
      setAExcluir(null);
      await carregarMateriais();
    } catch {
      setErroExcluir("Falha de conexão ao excluir");
    } finally {
      setExcluindo(false);
    }
  }

  const podeEnviar = Boolean(arquivo) && titulo.trim().length > 0 && !enviando;

  return (
    <div className="w-full">
      <Eyebrow>Material de estudo</Eyebrow>
      <h3 className="font-bold text-xl mb-1">Materiais da turma</h3>
      <p className="text-sm text-uea-muted mb-6">
        Envie arquivos PDF de até {LIMITE_MB} MB. Os alunos inscritos veem e leem os materiais
        na aba Material de estudo da turma.
      </p>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* coluna esquerda: envio */}
        <Cartao>
          <Label htmlFor="titulo-material">Título</Label>
          <Input
            id="titulo-material"
            aria-label="Título"
            className="mb-4"
            value={titulo}
            maxLength={200}
            placeholder="Ex: Apostila de estruturas de dados"
            onChange={(e) => {
              setTitulo(e.target.value);
              setErro(null);
              setSucesso(null);
            }}
          />

          <Label htmlFor="assunto-material">Assunto (opcional)</Label>
          <Select
            id="assunto-material"
            aria-label="Assunto"
            className="mb-4"
            value={assuntoId}
            onChange={(e) => setAssuntoId(e.target.value)}
          >
            <option value="">Sem assunto específico</option>
            {assuntos.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}
              </option>
            ))}
          </Select>

          <Label>Arquivo (PDF)</Label>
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
                Arraste o .pdf aqui ou{" "}
                <span className="text-uea-leaf font-semibold">selecione</span>
              </span>
            )}
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              aria-label="Carregar arquivo PDF"
              onChange={(e) => aoSelecionarArquivo(e.target.files?.[0] ?? null)}
            />
          </label>

          <Botao
            variante="pill"
            onClick={enviar}
            disabled={!podeEnviar}
            aria-label="Enviar material"
          >
            {enviando ? "Enviando..." : "Enviar material"}
          </Botao>

          {erro ? (
            <div
              role="alert"
              className="mt-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-3"
            >
              {erro}
            </div>
          ) : null}

          {sucesso ? (
            <div
              role="status"
              className="mt-4 text-sm font-semibold text-uea-dark bg-uea-bg border border-uea-border rounded-lg px-4 py-3"
            >
              {sucesso}
            </div>
          ) : null}
        </Cartao>

        {/* coluna direita: lista */}
        <Cartao>
          <Eyebrow className="mb-3">Enviados</Eyebrow>
          {carregando ? (
            <p className="text-sm text-uea-muted">Carregando materiais...</p>
          ) : materiais.length === 0 ? (
            <div className="text-center py-12">
              <div className="mb-3 flex justify-center text-uea-muted">
                <Icone nome="doc" size={40} />
              </div>
              <p className="font-semibold">Nenhum material ainda</p>
              <p className="text-uea-muted text-sm mt-1">
                Os arquivos que você enviar aparecem aqui.
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {materiais.map((m) => (
                <li
                  key={m.id}
                  className="border border-uea-border rounded-xl px-4 py-3 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{m.titulo}</div>
                    <div className="text-sm text-uea-muted">
                      {m.assunto ?? "Sem assunto"} · {formatarData(m.enviado_em)} ·{" "}
                      {formatarTamanho(m.tamanho_bytes)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={`/api/materiais/${m.id}/arquivo`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-semibold rounded-xl border border-uea-border text-uea-text px-4 py-2 hover:bg-uea-bg"
                    >
                      Ler
                    </a>
                    <button
                      type="button"
                      onClick={() => setAExcluir(m)}
                      aria-label={`Excluir material ${m.titulo}`}
                      className="text-sm font-semibold rounded-xl border border-uea-border text-red-600 px-4 py-2 hover:bg-red-50"
                    >
                      Excluir
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      </div>

      <Modal
        aberto={aExcluir !== null}
        onFechar={() => {
          if (!excluindo) {
            setAExcluir(null);
            setErroExcluir(null);
          }
        }}
        titulo="Excluir material?"
        acoes={
          <>
            <Botao
              variante="outline"
              className="text-sm px-4 py-2"
              disabled={excluindo}
              onClick={() => {
                setAExcluir(null);
                setErroExcluir(null);
              }}
            >
              Cancelar
            </Botao>
            <Botao
              variante="destrutivo"
              className="text-sm px-4 py-2"
              onClick={excluir}
              disabled={excluindo}
            >
              {excluindo ? "Excluindo..." : "Excluir material"}
            </Botao>
          </>
        }
      >
        <p className="text-uea-muted">
          O material <b className="text-uea-text">{aExcluir?.titulo}</b> e o arquivo enviado
          serão removidos. Essa ação não pode ser desfeita.
        </p>
        {erroExcluir ? (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erroExcluir}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
