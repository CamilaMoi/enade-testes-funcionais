// Banco de questoes (professor) · tela transversal as turmas, dentro do app shell (sidebar com
// "Banco de questoes" ativo). Server component: resolve a sessao, os assuntos dos cursos que o
// professor administra (alimentam o filtro) e o destino do atalho "Importar CSV" (a aba de
// import vive dentro de uma turma). A lista em si e buscada pela API no componente de cliente.
import { redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { AppShell } from "@/components/ui/AppShell";
import { ITENS_SIDEBAR_PROFESSOR } from "@/components/professor/navegacao";
import { BancoQuestoes } from "@/components/professor/BancoQuestoes";
import { listarAssuntosDoProfessor } from "@/server/services/questoes";
import { listarTurmas } from "@/server/services/turmas";

export const dynamic = "force-dynamic";

export default async function PaginaBancoQuestoes() {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");
  const professorId = Number(sessao.sub);

  const [assuntos, turmas] = await Promise.all([
    listarAssuntosDoProfessor(professorId),
    listarTurmas({ id: professorId, tipo: "professor" }),
  ]);

  // o import por CSV mora na aba "Adicionar questoes" de uma turma (precisa do curso da turma).
  // Sem turma nenhuma, o atalho leva para a home, onde o professor cria a primeira.
  const hrefImportar =
    turmas.length > 0 ? `/professor/turmas/${turmas[0].id}?aba=questoes` : "/professor";

  return (
    <AppShell
      itens={ITENS_SIDEBAR_PROFESSOR}
      ativo="questoes"
      eyebrow="Banco de questões"
      titulo="Questões do banco"
      nomeUsuario={sessao.nome}
    >
      <BancoQuestoes assuntos={assuntos} hrefImportar={hrefImportar} />
    </AppShell>
  );
}
