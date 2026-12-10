"use client";
// Tela de CORRECAO e gabarito (aluno, pos-prazo) · reproduz o prototipo (index.html #explicacao):
// - sidebar colapsavel A ESQUERDA com a LISTA de questoes: check verde = acertou, X vermelho =
//   errou, item atual com borda lime.
// - topbar clara com voltar (ao resultado) + eyebrow "Correcao e gabarito" + titulo.
// - corpo: eyebrow "Questao N de M · Assunto", enunciado, chip "Resposta correta: B", e TODAS as
//   alternativas em cartoes com texto completo + "Por que:" (justificativa). A correta com borda/
//   fundo verde e tag "Correta"; a marcada errada do aluno com borda/fundo vermelho e tag "Sua
//   resposta"; as demais neutras. Navegacao Anterior/Proxima.
// Dados vem resolvidos do server (obterCorrecao); a UI so apresenta.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { Icone } from "@/components/ui/Icone";
import { cx } from "@/lib/utils";

type AlternativaCorrecao = {
  ordem: number;
  texto: string;
  correta: boolean;
  justificativa: string;
};
type QuestaoCorrecao = {
  questao_id: number;
  enunciado: string;
  assunto: string;
  // R6 · discursiva vem sem alternativas: o que aparece e a resposta escrita do aluno, a
  // resposta esperada e a correcao do professor (nota + comentário).
  tipo: "multipla_escolha" | "discursiva";
  tem_imagem: boolean;
  alternativas: AlternativaCorrecao[];
  resposta_aluno: number | null; // ordem da marcada, ou null
  acertou: boolean;
  resposta_esperada: string | null;
  texto_aluno: string | null;
  nota_manual: number | null;
  comentario_professor: string | null;
};

const LETRAS = ["A", "B", "C", "D", "E"];

export function PaginaCorrecao({
  tentativaId,
  titulo,
  questoes,
  // R2 item 10 · a MESMA tela serve a visao do professor dono da turma. Quando vem
  // visaoProfessor, o topo ganha o banner "Visao do professor · aluno X" e o voltar leva de
  // volta ao dashboard da prova em vez do resultado do aluno.
  visaoProfessor,
  voltarHref,
}: {
  tentativaId: number;
  titulo: string;
  questoes: QuestaoCorrecao[];
  visaoProfessor?: { alunoNome: string };
  voltarHref?: string;
}) {
  const router = useRouter();
  const [indice, setIndice] = useState(0);
  const [colapsada, setColapsada] = useState(false);
  const destinoVoltar = voltarHref ?? `/aluno/resultados/${tentativaId}`;

  const total = questoes.length;
  const q = questoes[indice];
  const letraCorreta = (() => {
    const c = q.alternativas.find((a) => a.correta);
    return c ? LETRAS[c.ordem - 1] : "";
  })();

  return (
    <div className="h-screen flex overflow-hidden">
      {/* Sidebar colapsavel com a lista de questoes (check/X), a DIREITA como na prova */}
      <aside
        className={cx(
          "order-2 bg-uea-dark text-white flex flex-col shrink-0 overflow-hidden transition-all border-l border-white/10",
          colapsada ? "w-16" : "w-56",
        )}
      >
        <div className="flex items-center justify-between px-3 py-3.5 border-b border-white/10 shrink-0">
          {!colapsada ? <span className="font-bold text-sm tracking-wide">QUESTÕES</span> : null}
          <button
            type="button"
            aria-label={colapsada ? "Expandir lista" : "Colapsar lista"}
            onClick={() => setColapsada((v) => !v)}
            className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center"
          >
            <Icone nome="menu" size={18} />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto py-2">
          {questoes.map((qi, i) => {
            const atual = i === indice;
            // discursiva sem nota do professor ainda nao e acerto nem erro.
            const semCorrecao = qi.tipo === "discursiva" && qi.nota_manual === null;
            return (
              <button
                key={i}
                type="button"
                onClick={() => setIndice(i)}
                aria-current={atual ? "true" : undefined}
                aria-label={`Questão ${i + 1}, ${
                  semCorrecao ? "aguardando correção" : qi.acertou ? "acertou" : "errou"
                }`}
                className={cx(
                  "w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left",
                  atual
                    ? "bg-white/10 border-l-2 border-uea-lime"
                    : "border-l-2 border-transparent hover:bg-white/5",
                )}
              >
                <span
                  className={cx(
                    "w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-white",
                    semCorrecao ? "bg-white/25" : qi.acertou ? "bg-uea-leaf" : "bg-red-500",
                  )}
                >
                  <Icone nome={semCorrecao ? "clock" : qi.acertou ? "check" : "x"} size={12} />
                </span>
                {!colapsada ? (
                  <span className={cx("tabular-nums", atual ? "font-semibold" : "text-white/80")}>
                    Questão {i + 1}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Coluna principal: topbar clara + corpo (order-1 = fica a ESQUERDA da sidebar) */}
      <div className="order-1 flex-1 flex flex-col bg-uea-bg overflow-hidden">
        <div className="bg-white border-b border-uea-border px-4 md:px-8 py-3.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.push(destinoVoltar)}
              aria-label="Voltar"
              className="w-9 h-9 rounded-full border border-uea-border text-uea-muted hover:bg-uea-bg flex items-center justify-center"
            >
              <span aria-hidden="true">&#8592;</span>
            </button>
            <div>
              <Eyebrow>Correção e gabarito</Eyebrow>
              <h1 className="text-xl font-bold leading-tight">{titulo}</h1>
            </div>
          </div>
        </div>

        {/* Banner da visao do professor: deixa explicito de quem e a prova aberta. */}
        {visaoProfessor ? (
          <div
            role="status"
            className="bg-uea-dark text-white px-4 md:px-8 py-2.5 text-sm shrink-0 flex items-center gap-2"
          >
            <span className="text-[11px] font-semibold text-uea-lime uppercase tracking-wide">
              Visão do professor
            </span>
            <span className="text-white/80">· aluno {visaoProfessor.alunoNome}</span>
          </div>
        ) : null}

        <main className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
          <Eyebrow className="mb-2">
            Questão {indice + 1} de {total} · {q.assunto}
          </Eyebrow>
          <p className="text-lg mb-3 max-w-4xl">{q.enunciado}</p>

          {q.tem_imagem ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/questoes/${q.questao_id}/imagem`}
              alt="Imagem da questão"
              className="mb-4 w-auto max-w-full max-h-96 object-contain rounded-xl border border-uea-border bg-white"
            />
          ) : null}

          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-uea-dark bg-uea-leaf/15 border border-uea-leaf/30 rounded-full px-3 py-1 mb-4">
            {q.tipo === "discursiva"
              ? q.nota_manual != null
                ? `Nota do professor: ${q.nota_manual}`
                : "Aguardando correção do professor"
              : `Resposta correta: ${letraCorreta}`}
          </span>

          {q.tipo === "discursiva" ? (
            <div className="space-y-3 max-w-4xl">
              <div className="rounded-xl border border-uea-border bg-white px-4 py-3">
                <div className="text-sm font-semibold text-uea-text mb-1">Sua resposta</div>
                <p className="text-uea-text whitespace-pre-wrap">
                  {q.texto_aluno ?? "Você não respondeu esta questão."}
                </p>
              </div>
              <div className="rounded-xl border-2 border-uea-leaf bg-uea-leaf/10 px-4 py-3">
                <div className="text-sm font-semibold text-uea-leaf mb-1">Resposta esperada</div>
                <p className="text-uea-text whitespace-pre-wrap">
                  {q.resposta_esperada ?? "Sem guia de correção cadastrado."}
                </p>
              </div>
              {q.comentario_professor ? (
                <div className="rounded-xl border border-uea-border bg-white px-4 py-3">
                  <div className="text-sm font-semibold text-uea-text mb-1">
                    Comentário do professor
                  </div>
                  <p className="text-uea-text whitespace-pre-wrap">{q.comentario_professor}</p>
                </div>
              ) : null}
            </div>
          ) : (
          <div className="space-y-3 max-w-4xl">
            {q.alternativas.map((a) => {
              const marcadaErrada = !a.correta && q.resposta_aluno === a.ordem;
              const classe = a.correta
                ? "border-2 border-uea-leaf bg-uea-leaf/10"
                : marcadaErrada
                  ? "border-2 border-red-400 bg-red-50"
                  : "border border-uea-border bg-white";
              const tag = a.correta ? (
                <span className="text-xs font-semibold text-uea-leaf whitespace-nowrap">
                  Correta
                </span>
              ) : marcadaErrada ? (
                <span className="text-xs font-semibold text-red-600 whitespace-nowrap">
                  Sua resposta
                </span>
              ) : null;
              return (
                <div key={a.ordem} className={cx("rounded-xl px-4 py-3", classe)}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <b>{LETRAS[a.ordem - 1]})</b> {a.texto}
                    </div>
                    {tag}
                  </div>
                  <div className="text-sm text-uea-muted mt-1.5">
                    <b>Por que:</b> {a.justificativa}
                  </div>
                </div>
              );
            })}
          </div>
          )}

          <div className="flex justify-between mt-8 max-w-4xl">
            <button
              type="button"
              onClick={() => setIndice((i) => Math.max(0, i - 1))}
              disabled={indice === 0}
              className="px-4 py-2 rounded-full border border-uea-border text-uea-muted disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white"
            >
              &#8592; Anterior
            </button>
            <button
              type="button"
              onClick={() => setIndice((i) => Math.min(total - 1, i + 1))}
              disabled={indice === total - 1}
              className="px-5 py-2 rounded-full bg-uea-dark text-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed hover:opacity-90"
            >
              Próxima &#8594;
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
