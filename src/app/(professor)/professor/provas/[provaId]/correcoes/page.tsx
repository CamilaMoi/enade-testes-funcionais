// Fila de correcao das discursivas de uma prova (professor dono) · R6.
// Server component: resolve a sessao, exige professor e carrega a fila pelo service, que so
// devolve se ele for o dono da turma da prova (403/404 viram notFound). Full-screen, sem
// sidebar, no mesmo padrao do preview da prova.
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { listarCorrecoes, ErroTentativa } from "@/server/services/tentativas";
import { FilaCorrecoes } from "@/components/professor/FilaCorrecoes";

export const dynamic = "force-dynamic";

export default async function CorrecoesDaProva({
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
    const fila = await listarCorrecoes(Number(sessao.sub), provaId);
    return <FilaCorrecoes fila={fila} />;
  } catch (e) {
    if (e instanceof ErroTentativa && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
}
