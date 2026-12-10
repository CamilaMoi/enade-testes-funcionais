// Pagina "Prova gerada" (professor) · preview com gabarito, full-screen sem sidebar.
// Server component: resolve a sessao e carrega a prova via service (so o professor dono ve o
// gabarito). Confere que a prova pertence a turma da URL. Entrega ao componente de cliente.
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { detalharProva, ErroProva, type ProvaComPreview } from "@/server/services/provas";
import { PaginaPreviewProva } from "@/components/professor/PaginaPreviewProva";

export const dynamic = "force-dynamic";

export default async function ProvaGerada({
  params,
}: {
  params: { id: string; provaId: string };
}) {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");
  if (sessao.tipo !== "professor") notFound();

  const turmaId = Number(params.id);
  const provaId = Number(params.provaId);
  if (!Number.isInteger(provaId) || provaId <= 0) notFound();

  try {
    const prova = (await detalharProva(
      { id: Number(sessao.sub), tipo: "professor" },
      provaId,
    )) as ProvaComPreview;
    // confere que a prova pertence a turma da URL (evita URL montada a mao)
    if (prova.turma_id !== turmaId) notFound();
    return <PaginaPreviewProva prova={prova} />;
  } catch (e) {
    if (e instanceof ErroProva && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }
}
