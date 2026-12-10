"use client";
// Modal do core · overlay escuro, card branco rounded-2xl, X no canto sup. direito,
// acoes alinhadas a direita. Ver docs/prompt-nextjs.md secao 4.
import type { ReactNode } from "react";
import { useEffect } from "react";
import { Icone } from "./Icone";

type Props = {
  aberto: boolean;
  onFechar: () => void;
  titulo: string;
  children: ReactNode;
  acoes?: ReactNode;
  // largura maxima do card (classe tailwind max-w-*). Default: modais compactos de confirmacao.
  largura?: string;
};

export function Modal({ aberto, onFechar, titulo, children, acoes, largura = "max-w-sm" }: Props) {
  useEffect(() => {
    if (!aberto) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onFechar();
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [aberto, onFechar]);

  if (!aberto) return null;

  return (
    <div
      className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-40"
      onClick={onFechar}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className={`relative bg-white rounded-2xl w-full ${largura} p-6 max-h-[90vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onFechar}
          aria-label="Fechar"
          className="absolute top-3 right-3 w-7 h-7 rounded-full hover:bg-uea-bg text-uea-muted flex items-center justify-center"
        >
          <Icone nome="x" size={16} />
        </button>
        <h2 className="text-lg font-bold mb-1 pr-6">{titulo}</h2>
        <div className="text-sm">{children}</div>
        {acoes ? <div className="flex gap-2 justify-end mt-5">{acoes}</div> : null}
      </div>
    </div>
  );
}
