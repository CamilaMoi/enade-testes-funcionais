// Home do aluno · "Minhas turmas" real (grid, estados com/vazio, FAB entrar por codigo).
// Fora da turma: app shell (sidebar + topbar). O guard do grupo ja garantiu a sessao.
import { usuarioAtual } from "@/server/auth/helpers";
import { AppShell } from "@/components/ui/AppShell";
import type { ItemSidebar } from "@/components/ui/Sidebar";
import { HomeTurmasAluno } from "@/components/aluno/HomeTurmasAluno";

const itensAluno: ItemSidebar[] = [
  { chave: "historico", icone: "clock", rotulo: "Histórico", href: "/aluno/historico" },
  { chave: "turmas", icone: "book", rotulo: "Turmas", href: "/aluno" },
];

export default async function HomeAluno() {
  const sessao = await usuarioAtual();
  return (
    <AppShell
      itens={itensAluno}
      ativo="turmas"
      eyebrow="Painel"
      titulo="Minhas turmas"
      nomeUsuario={sessao?.nome ?? ""}
    >
      <HomeTurmasAluno />
    </AppShell>
  );
}
