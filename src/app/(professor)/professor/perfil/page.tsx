// Perfil do professor (R4) · fora da turma, entao usa o app shell (sidebar + topbar).
// O guard do grupo (professor) ja garantiu a sessao; o perfil vem do service, sem Prisma na UI.
import { redirect } from "next/navigation";
import { AppShell } from "@/components/ui/AppShell";
import { ITENS_SIDEBAR_PROFESSOR } from "@/components/professor/navegacao";
import { PaginaPerfil } from "@/components/perfil/PaginaPerfil";
import { perfilDaSessao } from "@/server/services/perfil";

export const dynamic = "force-dynamic";

export default async function PerfilProfessor() {
  const perfil = await perfilDaSessao();
  if (!perfil) redirect("/login");

  return (
    <AppShell
      itens={ITENS_SIDEBAR_PROFESSOR}
      ativo="perfil"
      eyebrow="Conta"
      titulo="Meu perfil"
      nomeUsuario={perfil.nome}
    >
      <PaginaPerfil inicial={perfil} />
    </AppShell>
  );
}
