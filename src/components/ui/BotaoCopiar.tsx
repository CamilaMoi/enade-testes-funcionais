"use client";
// Botao de copiar do core · icone SVG (zero emoji) que escreve um texto na area de
// transferencia e mostra o retorno "Copiado" por 2s. Usado no codigo de convite da turma
// (card da home do professor e topbar da pagina da materia).
import { useEffect, useRef, useState } from "react";
import { cx } from "@/lib/utils";
import { Icone } from "./Icone";

export function BotaoCopiar({
  texto,
  rotulo = "Copiar código",
  className,
}: {
  texto: string;
  rotulo?: string;
  className?: string;
}) {
  const [copiado, setCopiado] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function copiar(e: React.MouseEvent) {
    // o card da turma inteiro e clicavel: copiar nao pode navegar para a turma.
    e.stopPropagation();
    e.preventDefault();
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      // navegador sem permissao de clipboard: seleciona via textarea temporaria.
      const area = document.createElement("textarea");
      area.value = texto;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
      } catch {
        // sem clipboard disponivel: nada a fazer alem de nao quebrar a tela.
      }
      document.body.removeChild(area);
    }
    setCopiado(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopiado(false), 2000);
  }

  return (
    <span className="inline-flex items-center gap-1.5 align-middle">
      <button
        type="button"
        onClick={copiar}
        aria-label={rotulo}
        title={rotulo}
        className={cx(
          "w-7 h-7 rounded-lg border border-uea-border text-uea-muted hover:text-uea-leaf hover:border-uea-leaf flex items-center justify-center transition",
          className,
        )}
      >
        <Icone nome="copy" size={14} />
      </button>
      {copiado ? (
        <span role="status" className="text-xs font-semibold text-uea-leaf">
          Copiado
        </span>
      ) : null}
    </span>
  );
}
