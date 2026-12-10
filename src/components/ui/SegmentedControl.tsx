"use client";
// Segmented control · 2 opcoes num trilho, opcao ativa em verde (bg-uea-leaf).
// Usado para Aluno | Professor. Ver docs/prompt-nextjs.md e index.html (applyPerfil).
import { cx } from "@/lib/utils";

type Opcao<T extends string> = { valor: T; rotulo: string };

type Props<T extends string> = {
  opcoes: [Opcao<T>, Opcao<T>];
  valor: T;
  onChange: (valor: T) => void;
  name?: string;
};

export function SegmentedControl<T extends string>({ opcoes, valor, onChange, name }: Props<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={name}
      className="grid grid-cols-2 gap-1 p-1 bg-uea-bg border border-uea-border rounded-xl text-sm"
    >
      {opcoes.map((op) => {
        const ativo = op.valor === valor;
        return (
          <button
            key={op.valor}
            type="button"
            role="radio"
            aria-checked={ativo}
            data-valor={op.valor}
            onClick={() => onChange(op.valor)}
            className={cx(
              "py-2 rounded-lg transition-colors",
              ativo
                ? "bg-uea-leaf text-white font-semibold shadow-sm"
                : "font-medium text-uea-muted hover:text-uea-text",
            )}
          >
            {op.rotulo}
          </button>
        );
      })}
    </div>
  );
}
