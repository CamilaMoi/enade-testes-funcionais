// App shell (fora da turma) · sidebar a esquerda + topbar + area de conteudo com
// scroll proprio. Tela de altura fixa; sidebar e conteudo rolam separados.
// R4: server component assincrono. Ele mesmo resolve o perfil da sessao (nome, foto e tipo)
// para a topbar, entao nenhuma pagina precisou passar foto nem href de perfil; `nomeUsuario`
// continua servindo de fallback antes do perfil carregar.
import type { ReactNode } from "react";
import { Sidebar, type ItemSidebar } from "./Sidebar";
import { Eyebrow } from "./Eyebrow";
import { MenuUsuario } from "./MenuUsuario";
import { perfilDaSessao } from "@/server/services/perfil";

type Props = {
  itens: ItemSidebar[];
  ativo: string;
  eyebrow: string;
  titulo: string;
  nomeUsuario: string;
  children: ReactNode;
};

export async function AppShell({
  itens,
  ativo,
  eyebrow,
  titulo,
  nomeUsuario,
  children,
}: Props) {
  const perfil = await perfilDaSessao();
  const hrefPerfil = perfil?.tipo === "professor" ? "/professor/perfil" : "/aluno/perfil";

  return (
    <div className="h-screen flex overflow-hidden">
      <Sidebar itens={itens} ativo={ativo} />
      <div className="flex-1 flex flex-col bg-uea-bg overflow-hidden">
        <div className="bg-white border-b border-uea-border px-4 md:px-8 py-3.5 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <Eyebrow>{eyebrow}</Eyebrow>
            <h1 className="text-lg md:text-xl font-bold leading-tight truncate">{titulo}</h1>
          </div>
          <div className="flex items-center gap-2 md:gap-3 shrink-0">
            <MenuUsuario
              nome={perfil?.nome ?? nomeUsuario}
              usuarioId={perfil?.id}
              temFoto={perfil?.tem_foto}
              hrefPerfil={hrefPerfil}
            />
          </div>
        </div>
        <main className="px-4 md:px-8 py-6 flex-1 overflow-y-auto w-full">{children}</main>
      </div>
    </div>
  );
}
