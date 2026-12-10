// Perfil do aluno (R4) · fora da turma, entao usa o app shell (sidebar + topbar).
// O guard do grupo (aluno) ja garantiu a sessao; o perfil vem do service, sem Prisma na UI.
import { redirect } from "next/navigation";
import { AppShell } from "@/components/ui/AppShell";
import type { ItemSidebar } from "@/components/ui/Sidebar";
import { PaginaPerfil } from "@/components/perfil/PaginaPerfil";
import { perfilDaSessao } from "@/server/services/perfil";

export const dynamic = "force-dynamic";

const itensAluno: ItemSidebar[] = [
  { chave: "historico", icone: "clock", rotulo: "Histórico", href: "/aluno/historico" },
  { chave: "turmas", icone: "book", rotulo: "Turmas", href: "/aluno" },
];

export default async function PerfilAluno() {
  const perfil = await perfilDaSessao();
  if (!perfil) redirect("/login");

  return (
    <AppShell
      itens={itensAluno}
      ativo="perfil"
      eyebrow="Conta"
      titulo="Meu perfil"
      nomeUsuario={perfil.nome}
    >
      <PaginaPerfil inicial={perfil} />
    </AppShell>
  );
}
