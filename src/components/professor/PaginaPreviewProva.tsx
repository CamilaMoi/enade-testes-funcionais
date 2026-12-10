"use client";
// Pagina "Prova gerada" (preview do professor) · reproduz a tela do prototipo (index.html):
// full-screen sem sidebar; topbar com voltar + Editar + Descartar + Publicar; corpo com as
// questoes numeradas, cada uma com suas alternativas e a CORRETA marcada (check verde + rotulo,
// sem depender so de cor). Publicar (POST /publicar) volta para a materia; Descartar (DELETE)
// apaga o rascunho e volta; Editar (PUT, R2 item 5) abre o modal de titulo/prazo/tempo e so
// existe enquanto a prova e rascunho. Reusa o core: TopbarTurma, Botao, Icone.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { TopbarTurma } from "@/components/ui/TabBar";
import { Botao } from "@/components/ui/Botao";
import { Icone } from "@/components/ui/Icone";
import { ModalEditarProva } from "@/components/professor/ModalEditarProva";
import { formatarDataHora } from "@/lib/utils";

type Alternativa = {
  id: number;
  ordem: number;
  texto: string;
  correta: boolean;
  justificativa: string;
};
type Questao = {
  id: number;
  ordem: number;
  enunciado: string;
  assunto: string;
  fonte: string | null;
  // R6 · discursiva vem sem alternativas e com a resposta esperada (guia de correcao).
  tipo: "multipla_escolha" | "discursiva";
  tem_imagem: boolean;
  resposta_esperada: string | null;
  alternativas: Alternativa[];
};
type Prova = {
  id: number;
  turma_id: number;
  titulo: string;
  prazo: string;
  duracao_min: number;
  total_questoes: number;
  status: "rascunho" | "publicada" | "encerrada";
  questoes: Questao[];
};

const LETRAS = ["A", "B", "C", "D"];

const ROTULO_STATUS: Record<Prova["status"], string> = {
  rascunho: "Rascunho",
  publicada: "Publicada",
  encerrada: "Encerrada",
};

export function PaginaPreviewProva({ prova }: { prova: Prova }) {
  const router = useRouter();
  const [publicando, setPublicando] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const [editando, setEditando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const rascunho = prova.status === "rascunho";

  const urlMateria = `/professor/turmas/${prova.turma_id}`;

  async function publicar() {
    setPublicando(true);
    setErro(null);
    try {
      const resp = await fetch(`/api/provas/${prova.id}/publicar`, { method: "POST" });
      if (!resp.ok) {
        const dados = await resp.json().catch(() => ({}));
        setErro(dados.erro ?? "Não foi possível publicar a prova");
        return;
      }
      router.push(urlMateria);
      router.refresh();
    } catch {
      setErro("Falha de conexão ao publicar");
    } finally {
      setPublicando(false);
    }
  }

  async function descartar() {
    setDescartando(true);
    setErro(null);
    try {
      const resp = await fetch(`/api/provas/${prova.id}`, { method: "DELETE" });
      if (!resp.ok) {
        const dados = await resp.json().catch(() => ({}));
        setErro(dados.erro ?? "Não foi possível descartar a prova");
        return;
      }
      router.push(urlMateria);
      router.refresh();
    } catch {
      setErro("Falha de conexão ao descartar");
    } finally {
      setDescartando(false);
    }
  }

  return (
    <div className="h-screen flex flex-col bg-uea-bg overflow-hidden">
      <TopbarTurma
        onVoltar={() => router.push(urlMateria)}
        titulo={prova.titulo}
        codigo={
          rascunho
            ? `Rascunho · ${prova.total_questoes} questões`
            : `${ROTULO_STATUS[prova.status]} · ${prova.total_questoes} questões`
        }
        direita={
          <div className="flex items-center gap-2">
            {rascunho ? (
              <Botao
                variante="outline"
                className="text-sm px-4 py-2"
                onClick={() => setEditando(true)}
                disabled={descartando || publicando}
              >
                Editar
              </Botao>
            ) : null}
            <Botao
              variante="destrutivo"
              className="text-sm px-4 py-2"
              onClick={descartar}
              disabled={descartando || publicando}
            >
              {descartando ? "Descartando..." : "Descartar"}
            </Botao>
            {rascunho ? (
              <Botao
                className="text-sm px-4 py-2"
                onClick={publicar}
                disabled={publicando || descartando}
              >
                {publicando ? "Publicando..." : "Publicar"}
              </Botao>
            ) : null}
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
        <div className="w-full">
          <div className="mb-6 text-sm text-uea-muted" data-teste="resumo-prova">
            Prazo {formatarDataHora(prova.prazo)} · {prova.duracao_min} min · preview com gabarito
            (visível só para você)
          </div>

          {erro ? (
            <p role="alert" className="mb-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
              {erro}
            </p>
          ) : null}

          <div className="space-y-4">
            {prova.questoes.map((q) => (
              <div key={q.id} className="bg-white border border-uea-border rounded-2xl p-6 w-full">
                <div className="flex items-baseline gap-3 mb-4">
                  <span className="font-bold text-uea-dark tabular-nums">{q.ordem}.</span>
                  <div className="flex-1">
                    <p className="font-medium text-uea-text">{q.enunciado}</p>
                    <div className="mt-1 text-xs text-uea-muted flex flex-wrap items-center gap-2">
                      <span>
                        {q.assunto}
                        {q.fonte ? ` · ${q.fonte}` : ""}
                      </span>
                      {q.tipo === "discursiva" ? (
                        <span className="inline-block bg-uea-bg border border-uea-border text-uea-text px-2 py-0.5 rounded-full">
                          Discursiva
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                {q.tem_imagem ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/questoes/${q.id}/imagem`}
                    alt="Imagem da questão"
                    className="mb-4 w-auto max-w-full max-h-96 object-contain rounded-xl border border-uea-border"
                  />
                ) : null}

                {q.tipo === "discursiva" ? (
                  <div className="rounded-lg border border-uea-leaf bg-uea-leaf/10 px-3 py-2">
                    <div className="text-xs font-semibold text-uea-leaf mb-1">
                      Resposta esperada
                    </div>
                    <p className="text-sm text-uea-text whitespace-pre-wrap">
                      {q.resposta_esperada ?? "Sem guia de correção cadastrado."}
                    </p>
                  </div>
                ) : (
                /* alternativas em grade responsiva: ocupam a largura toda (2 colunas em telas largas) */
                <ul className="grid gap-2 md:grid-cols-2">
                  {q.alternativas.map((alt) => (
                    <li
                      key={alt.id}
                      className={
                        alt.correta
                          ? "flex items-start gap-2 rounded-lg border border-uea-leaf bg-uea-leaf/10 px-3 py-2"
                          : "flex items-start gap-2 rounded-lg border border-uea-border px-3 py-2"
                      }
                    >
                      <span className="font-semibold text-uea-muted w-5 shrink-0">
                        {LETRAS[alt.ordem - 1]}
                      </span>
                      <span className="flex-1 text-sm text-uea-text">{alt.texto}</span>
                      {alt.correta ? (
                        <span
                          className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-uea-leaf text-white shrink-0"
                          aria-label="Alternativa correta"
                          title="Alternativa correta"
                        >
                          <Icone nome="check" size={14} />
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* R2 item 5 · editar o rascunho (titulo, prazo, tempo). Nao mexe nas questoes. */}
      <ModalEditarProva
        aberto={editando}
        onFechar={() => setEditando(false)}
        prova={{
          id: prova.id,
          titulo: prova.titulo,
          prazo: prova.prazo,
          duracao_min: prova.duracao_min,
        }}
      />
    </div>
  );
}
