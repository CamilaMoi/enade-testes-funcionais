// Resultado da prova (aluno) · SO POS-PRAZO. Server component: resolve a sessao, checa dono
// (notFound se nao for) e o prazo. Antes do prazo, mostra o estado "aguardando resultado".
// Depois do prazo, resolve o resultado via service e entrega ao componente de cliente.
// Sem acesso a Prisma na UI (o service isola isso).
import { notFound, redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";
import { cabecalhoResultado, obterResultado, ErroTentativa } from "@/server/services/tentativas";
import { PaginaResultado } from "@/components/aluno/PaginaResultado";
import { ResultadoAguardando } from "@/components/aluno/ResultadoAguardando";

export const dynamic = "force-dynamic";

export default async function ResultadoPagina({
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

  // antes do prazo: nao libera nota nem gabarito. Mostra o estado de espera.
  if (!cabecalho.liberado) {
    return <ResultadoAguardando titulo={cabecalho.titulo} prazo={cabecalho.prazo} />;
  }

  // R6 · prazo vencido, mas a prova tem discursiva sem nota do professor: nao ha nota a
  // mostrar ainda (a nota da tentativa e null ate a ultima correcao).
  if (cabecalho.aguardando_correcao) {
    return (
      <ResultadoAguardando titulo={cabecalho.titulo} prazo={cabecalho.prazo} modo="correcao" />
    );
  }

  const resultado = await obterResultado(alunoId, id);
  return <PaginaResultado tentativaId={id} titulo={cabecalho.titulo} resultado={resultado} />;
}
