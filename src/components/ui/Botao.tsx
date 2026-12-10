// Botao do core · variantes primario | outline | destrutivo | pill (com seta).
// Classes canonicas de docs/prompt-nextjs.md secao 4.
import type { ButtonHTMLAttributes } from "react";
import { cx } from "@/lib/utils";
import { Icone } from "./Icone";

type Variante = "primario" | "outline" | "destrutivo" | "pill";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: Variante;
  full?: boolean;
};

const base = "font-semibold transition-opacity disabled:opacity-50 disabled:cursor-not-allowed";

const variantes: Record<Variante, string> = {
  primario: "rounded-xl bg-uea-dark text-white px-5 py-3 hover:opacity-90",
  outline: "rounded-xl border border-uea-border text-uea-text px-5 py-3 hover:bg-uea-bg",
  destrutivo: "rounded-xl bg-red-600 text-white px-5 py-3 hover:opacity-90",
  pill: "rounded-full bg-uea-lime text-uea-dark pl-6 pr-2 py-2 hover:opacity-90 inline-flex items-center gap-3",
};

export function Botao({ variante = "primario", full, className, children, ...props }: Props) {
  if (variante === "pill") {
    return (
      <button className={cx(base, variantes.pill, full && "w-full justify-center", className)} {...props}>
        {children}
        <span className="w-8 h-8 rounded-full bg-uea-dark text-uea-lime flex items-center justify-center">
          <Icone nome="right" size={16} />
        </span>
      </button>
    );
  }
  return (
    <button className={cx(base, variantes[variante], full && "w-full", className)} {...props}>
      {children}
    </button>
  );
}
