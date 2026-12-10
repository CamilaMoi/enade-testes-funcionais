// Historico · provas feitas numa turma (aluno). Fora da turma: app shell (sidebar + topbar),
// item "Historico" ativo, com botao de voltar embutido no conteudo. Server component: resolve a
// sessao e o historico da turma via service; notFound se o aluno nao fez nenhuma prova nela.
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { obterHistoricoTurma } from "@/server/services/historico";
import { AppShell } from "@/components/ui/AppShell";
import type { ItemSidebar } from "@/components/ui/Sidebar";
import { HistoricoProvasTurma } from "@/components/aluno/HistoricoProvasTurma";

export const dynamic = "force-dynamic";

const itensAluno: ItemSidebar[] = [
  { chave: "historico", icone: "clock", rotulo: "Histórico", href: "/aluno/historico" },
  { chave: "turmas", icone: "book", rotulo: "Turmas", href: "/aluno" },
];

export default async function HistoricoProvasTurmaPagina({
  params,
}: {
  params: { turmaId: string };
}) {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");
  if (sessao.tipo !== "aluno") notFound();

  const turmaId = Number(params.turmaId);
  if (!Number.isInteger(turmaId) || turmaId <= 0) notFound();

  const grupo = await obterHistoricoTurma(Number(sessao.sub), turmaId);
  if (!grupo) notFound();

  return (
    <AppShell
      itens={itensAluno}
      ativo="historico"
      eyebrow="Histórico"
      titulo={grupo.turma.materia_nome}
      nomeUsuario={sessao.nome}
    >
      <HistoricoProvasTurma grupo={grupo} />
    </AppShell>
  );
}
