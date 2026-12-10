// Guard do grupo (aluno): exige sessao de aluno, redireciona para /login sem sessao
// e para /professor se o perfil for professor. O chrome (app shell com sidebar) fica
// nas paginas de "fora da turma" (home, historico); as paginas dentro da turma sao
// full-screen sem sidebar, entao o shell NAO vive aqui.
import { redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";

export default async function LayoutAluno({ children }: { children: React.ReactNode }) {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");
  if (sessao.tipo !== "aluno") redirect("/professor");
  return <>{children}</>;
}
