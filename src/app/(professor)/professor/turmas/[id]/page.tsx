// Pagina da materia (professor) · dentro da turma, full-screen sem sidebar. Server component:
// resolve a sessao e o detalhe da turma (via service) e entrega ao componente de cliente das
// abas. So o professor dono acessa (o service devolve 403/404 quando nao e).
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { detalheTurma, ErroTurma } from "@/server/services/turmas";
import { perfilDaSessao } from "@/server/services/perfil";
import { PaginaMateriaProfessor } from "@/components/professor/PaginaMateriaProfessor";

export const dynamic = "force-dynamic";

// abas validas para o parametro ?aba= (atalho de outras telas para entrar direto numa aba).
const ABAS_VALIDAS = ["provas", "alunos", "materiais", "questoes"];

export default async function TurmaProfessor({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { aba?: string };
}) {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const abaInicial =
    searchParams?.aba && ABAS_VALIDAS.includes(searchParams.aba) ? searchParams.aba : "provas";

  try {
    const turma = await detalheTurma({ id: Number(sessao.sub), tipo: sessao.tipo }, id);
    const perfil = await perfilDaSessao();
    return (
      <PaginaMateriaProfessor
        turma={turma}
        nomeUsuario={perfil?.nome ?? sessao.nome}
        usuarioId={perfil?.id}
        temFoto={perfil?.tem_foto}
        abaInicial={abaInicial}
      />
    );
  } catch (e) {
    if (e instanceof ErroTurma && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
}
