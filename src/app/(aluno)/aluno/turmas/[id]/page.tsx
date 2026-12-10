// Pagina da materia (aluno) · dentro da turma, full-screen sem sidebar. Server component:
// resolve a sessao e o detalhe da turma (via service, camada de negocio) e entrega ao
// componente de cliente que cuida das abas. Sem acesso a Prisma na UI (o service isola isso).
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { detalheTurma, ErroTurma } from "@/server/services/turmas";
import { perfilDaSessao } from "@/server/services/perfil";
import { PaginaMateriaAluno } from "@/components/aluno/PaginaMateriaAluno";

export const dynamic = "force-dynamic";

export default async function TurmaAluno({ params }: { params: { id: string } }) {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  try {
    const turma = await detalheTurma({ id: Number(sessao.sub), tipo: sessao.tipo }, id);
    const perfil = await perfilDaSessao();
    return (
      <PaginaMateriaAluno
        turma={turma}
        nomeUsuario={perfil?.nome ?? sessao.nome}
        usuarioId={perfil?.id}
        temFoto={perfil?.tem_foto}
      />
    );
  } catch (e) {
    if (e instanceof ErroTurma && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
}
