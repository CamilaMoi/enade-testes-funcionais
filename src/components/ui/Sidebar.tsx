"use client";
// Sidebar do app shell · bg-uea-dark, colapsavel pelo botao de menu (vira so icones),
// scroll interno proprio, item ativo lime com borda esquerda, rodape fixo (Config/Ajuda).
// Portado da sidebar do prototipo (index.html: sbHeader/sbItem/alunoSidebarInner).
import { useState } from "react";
import Link from "next/link";
import { cx } from "@/lib/utils";
import { Icone, type NomeIcone } from "./Icone";

export type ItemSidebar = {
  chave: string;
  icone: NomeIcone;
  rotulo: string;
  href?: string;
};

type Props = {
  itens: ItemSidebar[];
  ativo: string;
};

function LinhaItem({
  item,
  ativo,
  colapsada,
}: {
  item: ItemSidebar;
  ativo: boolean;
  colapsada: boolean;
}) {
  const classe = cx(
    "sb-item flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer",
    // celular: sempre so icone, centralizado (a sidebar inteira e estreita abaixo de md).
    colapsada ? "justify-center" : "justify-center md:justify-start",
    ativo
      ? "bg-white/5 text-uea-lime border-l-2 border-uea-lime font-medium"
      : "text-white/70 hover:bg-white/10",
  );
  const conteudo = (
    <>
      <span className="shrink-0">
        <Icone nome={item.icone} />
      </span>
      {!colapsada ? <span className="sb-label hidden md:inline">{item.rotulo}</span> : null}
    </>
  );
  if (item.href) {
    return (
      <Link href={item.href} className={classe} title={item.rotulo}>
        {conteudo}
      </Link>
    );
  }
  return (
    <span className={classe} title={item.rotulo}>
      {conteudo}
    </span>
  );
}

export function Sidebar({ itens, ativo }: Props) {
  const [colapsada, setColapsada] = useState(false);
  const rodape: ItemSidebar[] = [
    { chave: "config", icone: "settings", rotulo: "Configurações" },
    { chave: "ajuda", icone: "help", rotulo: "Ajuda" },
  ];

  return (
    <aside
      className={cx(
        // R3 (item 19 · celular) · abaixo de md a sidebar fica SEMPRE estreita (so icones):
        // com 390px de tela, 224px de menu nao sobravam para o conteudo, que ficava cortado.
        // No desktop nada muda: 224px, colapsavel para 64px pelo botao de menu.
        "bg-uea-dark text-white flex flex-col shrink-0 overflow-y-auto h-full transition-[width] duration-150",
        colapsada ? "w-16" : "w-16 md:w-56",
      )}
    >
      <div className="p-3 md:p-4 flex items-center justify-center md:justify-start gap-3 border-b border-white/10 shrink-0">
        <button
          type="button"
          onClick={() => setColapsada((c) => !c)}
          aria-label="Recolher menu"
          className="hidden md:flex w-9 h-9 rounded-lg hover:bg-white/10 items-center justify-center shrink-0"
        >
          <Icone nome="menu" size={20} />
        </button>
        {!colapsada ? (
          <div className="flex items-center gap-2">
            <span className="md:hidden w-8 h-8 rounded-lg bg-uea-lime text-uea-dark flex items-center justify-center font-extrabold">
              E
            </span>
          </div>
        ) : null}
        {!colapsada ? (
          <div className="hidden md:flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-uea-lime text-uea-dark flex items-center justify-center font-extrabold">
              E
            </div>
            <span className="font-bold">ENADE</span>
          </div>
        ) : null}
      </div>

      <nav className="flex-1 p-3 space-y-1 text-sm">
        {itens.map((item) => (
          <LinhaItem key={item.chave} item={item} ativo={item.chave === ativo} colapsada={colapsada} />
        ))}
      </nav>

      <div className="p-3 border-t border-white/10 space-y-1 text-sm shrink-0">
        {rodape.map((item) => (
          <LinhaItem key={item.chave} item={item} ativo={false} colapsada={colapsada} />
        ))}
      </div>
    </aside>
  );
}
