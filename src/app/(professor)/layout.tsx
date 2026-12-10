// Guard do grupo (professor): exige sessao de professor, redireciona para /login sem
// sessao e para /aluno se o perfil for aluno. O chrome (app shell com sidebar) fica nas
// paginas de "fora da turma" (home, estatisticas); as paginas dentro da turma sao
// full-screen sem sidebar, entao o shell NAO vive aqui.
import { redirect } from "next/navigation";
import { usuarioAtual } from "@/server/auth/helpers";

export default async function LayoutProfessor({ children }: { children: React.ReactNode }) {
  const sessao = await usuarioAtual();
  if (!sessao) redirect("/login");
  if (sessao.tipo !== "professor") redirect("/aluno");
  return <>{children}</>;
}
