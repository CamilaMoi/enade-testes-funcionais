"use client";
// Fila de correcao das questoes discursivas de uma prova (professor dono) · R6, contrato v1.8.
// Uma pendencia por aluno x questao discursiva das tentativas entregues. Cada item mostra o
// enunciado, a resposta esperada (guia de correcao), a resposta escrita do aluno e os campos
// de nota (0 a 100) e comentario. Salvar chama PUT /api/tentativas/:id/correcoes/:questaoId;
// a NOTA DA TENTATIVA e recalculada no servidor (o client nunca manda nota de tentativa) e
// volta na resposta, junto com quantas pendencias restam.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { TopbarTurma } from "@/components/ui/TabBar";
import { Botao } from "@/components/ui/Botao";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { Label, TextArea } from "@/components/ui/Campo";

type ItemCorrecao = {
  tentativa_id: number;
  aluno_id: number;
  aluno_nome: string;
  questao_id: number;
  questao_ordem: number;
  enunciado: string;
  resposta_esperada: string | null;
  texto: string | null;
  nota_manual: number | null;
  comentario_professor: string | null;
  corrigida_em: string | null;
};

type Fila = {
  prova: { id: number; titulo: string; turma_id: number };
  correcoes: ItemCorrecao[];
  pendentes: number;
};

type Rascunho = { nota: string; comentario: string };

function chaveDe(item: ItemCorrecao): string {
  return `${item.tentativa_id}:${item.questao_id}`;
}

export function FilaCorrecoes({ fila }: { fila: Fila }) {
  const router = useRouter();
  const [itens, setItens] = useState<ItemCorrecao[]>(fila.correcoes);
  const [pendentes, setPendentes] = useState(fila.pendentes);
  const [rascunhos, setRascunhos] = useState<Record<string, Rascunho>>(() => {
    const inicial: Record<string, Rascunho> = {};
    for (const c of fila.correcoes) {
      inicial[chaveDe(c)] = {
        nota: c.nota_manual != null ? String(c.nota_manual) : "",
        comentario: c.comentario_professor ?? "",
      };
    }
    return inicial;
  });
  const [salvando, setSalvando] = useState<string | null>(null);
  const [erro, setErro] = useState<Record<string, string>>({});

  function alterar(chave: string, campo: keyof Rascunho, valor: string) {
    setRascunhos((prev) => ({
      ...prev,
      [chave]: { ...(prev[chave] ?? { nota: "", comentario: "" }), [campo]: valor },
    }));
  }

  async function salvar(item: ItemCorrecao) {
    const chave = chaveDe(item);
    const rascunho = rascunhos[chave] ?? { nota: "", comentario: "" };
    const nota = Number(rascunho.nota);
    if (rascunho.nota.trim() === "" || Number.isNaN(nota) || nota < 0 || nota > 100) {
      setErro((prev) => ({ ...prev, [chave]: "Informe uma nota de 0 a 100" }));
      return;
    }

    setSalvando(chave);
    setErro((prev) => ({ ...prev, [chave]: "" }));
    try {
      const resp = await fetch(
        `/api/tentativas/${item.tentativa_id}/correcoes/${item.questao_id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nota_manual: nota, comentario: rascunho.comentario }),
        },
      );
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErro((prev) => ({
          ...prev,
          [chave]: dados?.erro ?? "Não foi possível salvar a correção",
        }));
        return;
      }
      setItens((prev) =>
        prev.map((c) =>
          chaveDe(c) === chave
            ? {
                ...c,
                nota_manual: dados.nota_manual as number,
                comentario_professor: (dados.comentario_professor as string | null) ?? null,
                corrigida_em: dados.corrigida_em as string,
              }
            : c,
        ),
      );
      setPendentes(dados.pendentes as number);
      // o dashboard e o card da prova leem a contagem do servidor: mantem tudo em sincronia.
      router.refresh();
    } catch {
      setErro((prev) => ({ ...prev, [chave]: "Falha de conexão ao salvar a correção" }));
    } finally {
      setSalvando(null);
    }
  }

  return (
    <div className="h-screen flex flex-col bg-uea-bg overflow-hidden">
      <TopbarTurma
        onVoltar={() => router.push(`/professor/turmas/${fila.prova.turma_id}`)}
        titulo={fila.prova.titulo}
        codigo="Correção de discursivas"
        direita={
          <span
            className="text-sm px-3 py-1.5 rounded-full bg-uea-dark text-uea-lime font-semibold"
            data-teste="pendentes-correcao"
          >
            {pendentes === 0
              ? "Tudo corrigido"
              : pendentes === 1
                ? "1 correção pendente"
                : `${pendentes} correções pendentes`}
          </span>
        }
      />

      <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
        <div className="w-full">
          {itens.length === 0 ? (
            <div className="bg-white border border-uea-border rounded-2xl p-10 text-center">
              <p className="font-semibold text-lg">Nada para corrigir</p>
              <p className="text-uea-muted mt-1">
                Esta prova não tem questão discursiva entregue por nenhum aluno.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {itens.map((item) => {
                const chave = chaveDe(item);
                const rascunho = rascunhos[chave] ?? { nota: "", comentario: "" };
                const corrigida = item.nota_manual != null;
                return (
                  <div
                    key={chave}
                    data-teste={`correcao-${item.tentativa_id}-${item.questao_id}`}
                    className="bg-white border border-uea-border rounded-2xl p-6 w-full"
                  >
                    <div className="flex items-start justify-between gap-4 flex-wrap mb-3">
                      <div>
                        <Eyebrow>
                          Questão {item.questao_ordem} · {item.aluno_nome}
                        </Eyebrow>
                        <p className="mt-1 font-medium text-uea-text">{item.enunciado}</p>
                      </div>
                      <span
                        className={
                          corrigida
                            ? "text-xs px-2.5 py-1 rounded-full bg-uea-leaf/15 border border-uea-leaf/30 text-uea-dark font-semibold whitespace-nowrap"
                            : "text-xs px-2.5 py-1 rounded-full bg-[#FEF3C7] border border-[#FCD34D] text-[#92400E] font-semibold whitespace-nowrap"
                        }
                      >
                        {corrigida ? `Nota ${item.nota_manual}` : "Aguardando correção"}
                      </span>
                    </div>

                    <div className="grid lg:grid-cols-2 gap-4 mb-4">
                      <div className="rounded-xl border border-uea-border px-4 py-3">
                        <div className="text-sm font-semibold text-uea-text mb-1">
                          Resposta do aluno
                        </div>
                        <p className="text-sm text-uea-text whitespace-pre-wrap">
                          {item.texto ?? "O aluno entregou esta questão em branco."}
                        </p>
                      </div>
                      <div className="rounded-xl border border-uea-leaf bg-uea-leaf/10 px-4 py-3">
                        <div className="text-sm font-semibold text-uea-leaf mb-1">
                          Resposta esperada
                        </div>
                        <p className="text-sm text-uea-text whitespace-pre-wrap">
                          {item.resposta_esperada ?? "Sem guia de correção cadastrado."}
                        </p>
                      </div>
                    </div>

                    <div className="grid lg:grid-cols-[10rem_1fr_auto] gap-4 items-end">
                      <div>
                        <Label htmlFor={`nota-${chave}`}>Nota (0 a 100)</Label>
                        <input
                          id={`nota-${chave}`}
                          type="number"
                          min={0}
                          max={100}
                          step={1}
                          aria-label={`Nota da questão ${item.questao_ordem} de ${item.aluno_nome}`}
                          value={rascunho.nota}
                          onChange={(e) => alterar(chave, "nota", e.target.value)}
                          className="w-full px-4 py-3 rounded-lg border border-uea-border bg-white tabular-nums focus:outline-none focus:border-uea-leaf"
                        />
                      </div>
                      <div>
                        <Label htmlFor={`comentario-${chave}`}>Comentário (opcional)</Label>
                        <TextArea
                          id={`comentario-${chave}`}
                          rows={2}
                          aria-label={`Comentário da questão ${item.questao_ordem} de ${item.aluno_nome}`}
                          placeholder="O que o aluno acertou e o que faltou"
                          value={rascunho.comentario}
                          onChange={(e) => alterar(chave, "comentario", e.target.value)}
                        />
                      </div>
                      <Botao
                        className="text-sm px-4 py-3"
                        onClick={() => void salvar(item)}
                        disabled={salvando === chave}
                      >
                        {salvando === chave ? "Salvando..." : "Salvar correção"}
                      </Botao>
                    </div>

                    {erro[chave] ? (
                      <p role="alert" className="mt-3 text-sm text-red-600">
                        {erro[chave]}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
