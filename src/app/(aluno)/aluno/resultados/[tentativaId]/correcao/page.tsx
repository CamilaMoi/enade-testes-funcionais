// Correcao e gabarito (aluno) · SO POS-PRAZO. Server component: resolve a sessao, checa dono
// (notFound se nao for) e o prazo (notFound se ainda nao liberou · o caminho normal so chega
// aqui pelo resultado, que ja e pos-prazo). Resolve a correcao via service e entrega ao cliente.
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { cabecalhoResultado, obterCorrecao, ErroTentativa } from "@/server/services/tentativas";
import { PaginaCorrecao } from "@/components/aluno/PaginaCorrecao";

export const dynamic = "force-dynamic";

export default async function CorrecaoPagina({
  params,
}: {
  params: { tentativaId: string };
}) {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");
  if (sessao.tipo !== "aluno") notFound();

  const id = Number(params.tentativaId);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const alunoId = Number(sessao.sub);

  let cabecalho;
  try {
    cabecalho = await cabecalhoResultado(alunoId, id);
  } catch (e) {
    if (e instanceof ErroTentativa && (e.status === 403 || e.status === 404)) notFound();
    throw e;
  }

  // gabarito nao existe antes do prazo: volta ao resultado (que mostra o "aguardando").
  // R6 · com discursiva sem nota do professor, o caminho e o mesmo: a tela de espera.
  if (!cabecalho.liberado || cabecalho.aguardando_correcao) redirect(`/aluno/resultados/${id}`);

  const questoes = await obterCorrecao(alunoId, id);
  return <PaginaCorrecao tentativaId={id} titulo={cabecalho.titulo} questoes={questoes} />;
}
