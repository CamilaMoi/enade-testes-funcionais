// Estatisticas por turma (tela 5b) · grid de cards de turma com medias, dentro do app shell
// (sidebar do professor com "Estatisticas" ativo). O guard do grupo ja garantiu a sessao.
import { usuarioAtual } from "@/server/auth/helpers";
import { AppShell } from "@/components/ui/AppShell";
import { ITENS_SIDEBAR_PROFESSOR } from "@/components/professor/navegacao";
import { EstatisticasTurmas } from "@/components/professor/EstatisticasTurmas";

export default async function EstatisticasPorTurma() {
  const sessao = await usuarioAtual();
  return (
    <AppShell
      itens={ITENS_SIDEBAR_PROFESSOR}
      ativo="stats"
      eyebrow="Estatísticas"
      titulo="Desempenho por turma"
      nomeUsuario={sessao?.nome ?? ""}
    >
      <EstatisticasTurmas />
    </AppShell>
  );
}
