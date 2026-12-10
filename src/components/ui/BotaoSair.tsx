"use client";
// Botao de logout · chama POST /api/auth/logout e volta para o login.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icone } from "./Icone";

export function BotaoSair() {
  const router = useRouter();
  const [saindo, setSaindo] = useState(false);

  async function sair() {
    setSaindo(true);
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={sair}
      disabled={saindo}
      aria-label="Sair"
      title="Sair"
      className="flex items-center gap-2 text-sm text-uea-muted hover:text-uea-text disabled:opacity-50"
    >
      <Icone nome="logout" size={18} />
      <span className="hidden sm:inline">Sair</span>
    </button>
  );
}
