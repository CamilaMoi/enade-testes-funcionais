// Resultados da turma (tela 5c) · cards das provas da turma (fizeram/total, media), dentro do
// app shell (sidebar do professor com "Estatisticas" ativo). Server component resolve a sessao;
// o componente de cliente busca as provas e trata dono/erro. Voltar leva a /professor/estatisticas.
import { notFound } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { AppShell } from "@/components/ui/AppShell";
import { ITENS_SIDEBAR_PROFESSOR } from "@/components/professor/navegacao";
import { EstatisticasProvasTurma } from "@/components/professor/EstatisticasProvasTurma";

export default async function ResultadosDaTurma({
  params,
}: {
  params: { turmaId: string };
}) {
  const sessao = await usuarioAtual();
  const turmaId = Number(params.turmaId);
  if (!Number.isInteger(turmaId) || turmaId <= 0) notFound();

  return (
    <AppShell
      itens={ITENS_SIDEBAR_PROFESSOR}
      ativo="stats"
      eyebrow="Estatísticas"
      titulo="Resultados da turma"
      nomeUsuario={sessao?.nome ?? ""}
    >
      <EstatisticasProvasTurma turmaId={turmaId} />
    </AppShell>
  );
}
