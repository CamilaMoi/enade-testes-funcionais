// Prova corrigida de UM aluno, na visao do professor (R2 item 10 dos gaps mapeados).
// Server component: resolve a sessao, exige professor, e carrega a correcao pelo service, que
// so devolve se ele for o dono da turma da prova (403/404 viram notFound). Sem restricao de
// prazo: o professor e o autor da prova. Reusa a MESMA tela de correcao do aluno, com o banner
// "Visao do professor · aluno X" e o voltar apontando pro dashboard da prova.
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { obterCorrecaoProfessor, ErroTentativa } from "@/server/services/tentativas";
import { PaginaCorrecao } from "@/components/aluno/PaginaCorrecao";

export const dynamic = "force-dynamic";

export default async function CorrecaoDoAluno({
  params,
}: {
  params: { tentativaId: string };
}) {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");
  if (sessao.tipo !== "professor") notFound();

  const id = Number(params.tentativaId);
  if (!Number.isInteger(id) || id <= 0) notFound();

  try {
    const correcao = await obterCorrecaoProfessor(Number(sessao.sub), id);
    return (
      <PaginaCorrecao
        tentativaId={id}
        titulo={correcao.prova.titulo}
        questoes={correcao.questoes}
        visaoProfessor={{ alunoNome: correcao.aluno.nome }}
        voltarHref={`/professor/estatisticas/provas/${correcao.prova.id}`}
      />
    );
  } catch (e) {
    if (e instanceof ErroTentativa && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
}
