// Cartao do core · bg branco, borda UEA, rounded-2xl.
import type { HTMLAttributes } from "react";
import { cx } from "@/lib/utils";

export function Cartao({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx("bg-white border border-uea-border rounded-2xl p-6", className)} {...props}>
      {children}
    </div>
  );
}
