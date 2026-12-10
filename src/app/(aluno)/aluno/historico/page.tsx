// Historico do aluno · turmas participadas (grid). Fora da turma: app shell (sidebar + topbar),
// item "Historico" ativo. Server component: resolve a sessao; o componente de cliente busca
// GET /api/historico (contrato). Sem acesso a Prisma na UI.
import { usuarioAtual } from "@/server/auth/helpers";
import { AppShell } from "@/components/ui/AppShell";
import type { ItemSidebar } from "@/components/ui/Sidebar";
import { HistoricoTurmas } from "@/components/aluno/HistoricoTurmas";

export const dynamic = "force-dynamic";

const itensAluno: ItemSidebar[] = [
  { chave: "historico", icone: "clock", rotulo: "Histórico", href: "/aluno/historico" },
  { chave: "turmas", icone: "book", rotulo: "Turmas", href: "/aluno" },
];

export default async function HistoricoAluno() {
  const sessao = await usuarioAtual();
  return (
    <AppShell
      itens={itensAluno}
      ativo="historico"
      eyebrow="Aluna"
      titulo="Histórico"
      nomeUsuario={sessao?.nome ?? ""}
    >
      <HistoricoTurmas />
    </AppShell>
  );
}
