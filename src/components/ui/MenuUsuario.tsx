"use client";
// Menu da conta na topbar (R4) · o avatar vira botao e abre um dropdown com "Perfil" e "Sair".
// Antes o botao de sair ficava solto ao lado do avatar; agora as duas acoes da conta moram no
// mesmo lugar, que e onde o usuario procura. Fecha ao clicar fora ou apertar Esc.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar } from "./Avatar";
import { Icone } from "./Icone";

type Props = {
  nome: string;
  usuarioId?: number;
  temFoto?: boolean;
  hrefPerfil: string;
};

export function MenuUsuario({ nome, usuarioId, temFoto, hrefPerfil }: Props) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [saindo, setSaindo] = useState(false);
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

  async function sair() {
    setSaindo(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Conta"
        aria-haspopup="menu"
        aria-expanded={aberto}
        onClick={() => setAberto((v) => !v)}
        className="rounded-full focus:outline-none focus:ring-2 focus:ring-uea-leaf"
      >
        <Avatar nome={nome} usuarioId={usuarioId} temFoto={temFoto} />
      </button>
      {aberto ? (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-52 bg-white border border-uea-border rounded-lg shadow-lg py-1 text-sm z-30"
        >
          <div className="px-3 py-2 border-b border-uea-border">
            <div className="font-semibold truncate">{nome}</div>
          </div>
          <Link
            href={hrefPerfil}
            role="menuitem"
            onClick={() => setAberto(false)}
            className="flex items-center gap-2 px-3 py-2 hover:bg-uea-bg"
          >
            <Icone nome="user" size={16} />
            Perfil
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => void sair()}
            disabled={saindo}
            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-uea-bg disabled:opacity-50"
          >
            <Icone nome="logout" size={16} />
            Sair
          </button>
        </div>
      ) : null}
    </div>
  );
}
