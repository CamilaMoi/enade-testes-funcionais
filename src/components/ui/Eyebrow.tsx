// Eyebrow · rotulo curto verde em maiuscula acima de titulos de secao.
import type { ReactNode } from "react";
import { cx } from "@/lib/utils";

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("eyebrow text-[11px] font-semibold text-uea-leaf uppercase", className)}>
      {children}
    </div>
  );
}
