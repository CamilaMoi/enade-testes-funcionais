// FAB do core · circulo verde no canto inferior direito com "+", para criar (turma/prova).
// O "+" e um SVG centralizado de verdade (flex + viewBox), sem depender do line-height do texto.
import type { ButtonHTMLAttributes } from "react";
import { cx } from "@/lib/utils";

export function Fab({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cx(
        "fixed bottom-6 right-6 z-30 w-14 h-14 rounded-full bg-uea-leaf text-white shadow-lg hover:opacity-90 flex items-center justify-center",
        className,
      )}
      {...props}
    >
      <svg
        width={26}
        height={26}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.5}
        strokeLinecap="round"
        aria-hidden="true"
      >
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
    </button>
  );
}
