// Badge SUPOSICAO · pill amarelo. Marca todo elemento assumido/nao confirmado
// (e "onda 2"). Ver docs/prompt-nextjs.md secao 4.
import type { ReactNode } from "react";

export function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-block bg-[#FEF3C7] text-[#92400E] text-[10px] font-semibold px-1.5 py-px rounded-full whitespace-nowrap align-middle">
      {children}
    </span>
  );
}
