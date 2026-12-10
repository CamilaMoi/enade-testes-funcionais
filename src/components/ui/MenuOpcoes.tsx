"use client";
// Menu "..." do core · botao de tres pontos que abre um dropdown de acoes.
// Portado do <details> do prototipo (turmaCard). Fecha ao clicar fora ou apertar Esc.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "@/lib/utils";

export function MenuOpcoes({
  children,
  rotuloBotao = "Mais opcoes",
}: {
  children: ReactNode;
  rotuloBotao?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    function onFora(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") setAberto(false);
    }
    document.addEventListener("mousedown", onFora);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onFora);
      document.removeEventListener("keydown", onEsc);
    };
  }, [aberto]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={rotuloBotao}
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setAberto((v) => !v);
        }}
        className="w-8 h-8 rounded-full hover:bg-uea-bg flex items-center justify-center text-uea-muted text-lg leading-none"
      >
        <span aria-hidden="true">&#8943;</span>
      </button>
      {aberto ? (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className={cx(
            "absolute right-0 mt-1 w-48 bg-white border border-uea-border rounded-lg shadow-lg py-1 text-sm z-20",
          )}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function ItemMenu({
  onClick,
  destrutivo,
  children,
}: {
  onClick: () => void;
  destrutivo?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cx(
        "block w-full text-left px-3 py-2 hover:bg-uea-bg",
        destrutivo && "text-red-600",
      )}
    >
      {children}
    </button>
  );
}
