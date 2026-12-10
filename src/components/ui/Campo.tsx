// Input, Select e Label do core · classes canonicas de docs/prompt-nextjs.md.
import type {
  InputHTMLAttributes,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  ReactNode,
} from "react";
import { cx } from "@/lib/utils";

const controle =
  "w-full px-4 py-3 rounded-lg border border-uea-border bg-white focus:outline-none focus:border-uea-leaf";

export function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-sm font-medium mb-1">
      {children}
    </label>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(controle, className)} {...props} />;
}

// Mesmo controle do Input, em varias linhas (enunciado e justificativas do banco de questoes).
export function TextArea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(controle, "resize-y", className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(controle, className)} {...props}>
      {children}
    </select>
  );
}
