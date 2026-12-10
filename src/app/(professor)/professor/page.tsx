// Home do professor · "Minhas turmas" real (grid, estados com/vazio, FAB criar turma).
// Fora da turma: app shell (sidebar + topbar). O guard do grupo ja garantiu a sessao.
import { usuarioAtual } from "@/server/auth/helpers";
import { AppShell } from "@/components/ui/AppShell";
import { ITENS_SIDEBAR_PROFESSOR } from "@/components/professor/navegacao";
import { HomeTurmasProfessor } from "@/components/professor/HomeTurmasProfessor";

export default async function HomeProfessor() {
  const sessao = await usuarioAtual();
  return (
    <AppShell
      itens={ITENS_SIDEBAR_PROFESSOR}
      ativo="turmas"
      eyebrow="Painel"
      titulo="Minhas turmas"
      nomeUsuario={sessao?.nome ?? ""}
    >
      <HomeTurmasProfessor />
    </AppShell>
  );
}
