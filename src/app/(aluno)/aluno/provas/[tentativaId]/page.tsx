// Pagina da prova em execucao (aluno) · full-screen sem sidebar. Server component:
// resolve a sessao e o estado inicial da tentativa via service (obterEstado, que ja aplica
// auto-entrega se o tempo esgotou). Entrega ao componente de cliente que cuida do cronometro,
// autosave e navegacao. Sem acesso a Prisma na UI (o service isola isso).
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { obterEstado, ErroTentativa } from "@/server/services/tentativas";
import { PaginaProva } from "@/components/aluno/PaginaProva";

export const dynamic = "force-dynamic";

export default async function ProvaEmExecucao({
  params,
}: {
  params: { tentativaId: string };
}) {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");
  if (sessao.tipo !== "aluno") notFound();

  const id = Number(params.tentativaId);
  if (!Number.isInteger(id) || id <= 0) notFound();

  try {
    const estado = await obterEstado(Number(sessao.sub), id);
    return <PaginaProva estadoInicial={estado} />;
  } catch (e) {
    if (e instanceof ErroTentativa && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
}
