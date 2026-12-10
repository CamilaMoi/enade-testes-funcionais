// Dashboard da prova (tela 6) · full-screen sem sidebar (drill-down folha), topbar clara com
// voltar. Server component resolve a sessao e confere que a prova pertence a uma turma do
// professor (403/404 viram notFound); o componente de cliente busca os dados e refaz o fetch ao
// trocar o filtro. So o professor dono chega aqui.
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { dashboardProva, ErroStats } from "@/server/services/stats";
import { PaginaDashboardStats } from "@/components/professor/PaginaDashboardStats";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export default async function DashboardDaProva({
  params,
}: {
  params: { provaId: string };
}) {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");
  if (sessao.tipo !== "professor") notFound();

  const provaId = Number(params.provaId);
  if (!Number.isInteger(provaId) || provaId <= 0) notFound();

  try {
    // valida dono e ja carrega o dashboard inicial (filtro assunto) pro primeiro render.
    const inicial = await dashboardProva(Number(sessao.sub), provaId, "assunto");
    // titulo + materia pra topbar (o service ja garantiu o dono).
    const prova = await prisma.prova.findUnique({
      where: { id: provaId },
      select: { titulo: true, turma: { select: { materia: { select: { nome: true } } } } },
    });
    if (!prova) notFound();

    return (
      <PaginaDashboardStats
        provaId={provaId}
        titulo={prova.titulo}
        materiaNome={prova.turma.materia.nome}
        inicial={inicial}
      />
    );
  } catch (e) {
    if (e instanceof ErroStats && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
}
