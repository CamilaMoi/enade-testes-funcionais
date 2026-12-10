// Bottom tab bar do core (dentro da turma) · barra branca no rodape com um TRILHO segmentado:
// abas viram pills de cantos arredondados dentro de um trilho com padding (segmented grande).
// Aba ativa = verde suave (bg-uea-leaf/10, texto e borda leaf) com preenchimento verde
// reconhecivel; transicoes suaves. Fica embaixo, largura cheia.
"use client";
import type { ReactNode } from "react";
import { cx } from "@/lib/utils";
import { Badge } from "./Badge";

export type AbaTab = {
  chave: string;
  rotulo: string;
  badge?: string; // rotulo de badge (ex: "onda 2")
};

export function TabBar({
  abas,
  ativa,
  onSelecionar,
}: {
  abas: AbaTab[];
  ativa: string;
  onSelecionar: (chave: string) => void;
}) {
  return (
    <div className="border-t border-uea-border bg-white shrink-0 px-3 py-2.5">
      <div className="flex gap-2 bg-uea-bg rounded-2xl p-1.5">
        {abas.map((aba) => {
          const on = aba.chave === ativa;
          return (
            <button
              key={aba.chave}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => onSelecionar(aba.chave)}
              className={cx(
                "flex-1 py-2.5 rounded-xl font-semibold flex items-center justify-center gap-2 transition-all duration-200",
                on
                  ? "bg-uea-leaf/10 text-uea-leaf border border-uea-leaf shadow-sm"
                  : "text-uea-muted border border-transparent hover:bg-white hover:text-uea-text",
              )}
            >
              {aba.rotulo}
              {aba.badge ? <Badge>{aba.badge}</Badge> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Topbar interna da turma (sem sidebar): voltar + titulo/codigo + slot a direita.
export function TopbarTurma({
  onVoltar,
  titulo,
  codigo,
  direita,
}: {
  onVoltar: () => void;
  titulo: ReactNode;
  codigo?: string;
  direita?: ReactNode;
}) {
  return (
    <div className="bg-white border-b border-uea-border px-4 md:px-8 py-3.5 flex items-center justify-between gap-2 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onVoltar}
          aria-label="Voltar"
          className="w-9 h-9 rounded-full border border-uea-border text-uea-muted hover:bg-uea-bg flex items-center justify-center"
        >
          <span aria-hidden="true">&#8592;</span>
        </button>
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="text-lg md:text-xl font-bold leading-tight truncate">{titulo}</h1>
          {codigo ? <span className="hidden sm:inline text-xs text-uea-muted">{codigo}</span> : null}
        </div>
      </div>
      <div className="shrink-0">{direita}</div>
    </div>
  );
}
