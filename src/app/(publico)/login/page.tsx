"use client";
// Login · 2 colunas (painel de marca escuro + formulario), segmented Aluno|Professor,
// login por matricula OU email. Pos-login redireciona por perfil. Fiel ao prototipo (secao 1).
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PainelMarca } from "@/components/ui/PainelMarca";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Label, Input } from "@/components/ui/Campo";
import { Botao } from "@/components/ui/Botao";

type Perfil = "aluno" | "professor";

export default function Login() {
  const router = useRouter();
  const [perfil, setPerfil] = useState<Perfil>("aluno");
  const [identificador, setIdentificador] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identificador, senha }),
      });
      const dados = await res.json();
      if (!res.ok) {
        setErro(dados.erro ?? "Não foi possível entrar");
        return;
      }
      const tipo = dados.usuario.tipo as Perfil;
      router.replace(tipo === "professor" ? "/professor" : "/aluno");
      router.refresh();
    } catch {
      setErro("Falha de conexão");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <section className="min-h-screen grid lg:grid-cols-2">
      <PainelMarca
        titulo="Do banco de questões ao"
        italico="insight"
        texto="Professores montam provas, alunos praticam cronometrado, e o desempenho vira dado acionável."
      />
      <div className="flex items-center justify-center px-4 py-16">
        <form onSubmit={enviar} className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-2.5 mb-8">
            <div className="w-9 h-9 rounded-lg bg-uea-leaf flex items-center justify-center font-bold text-white">
              E
            </div>
            <span className="font-bold text-lg text-uea-dark">ENADE Classroom</span>
          </div>
          <h1 className="text-2xl font-bold mb-1">Entrar</h1>
          <p className="text-uea-muted mb-5">Acesse com matrícula ou e-mail institucional</p>

          <span className="block text-sm font-medium mb-1">Entrar como</span>
          <div className="mb-4">
            <SegmentedControl
              name="perfil"
              valor={perfil}
              onChange={setPerfil}
              opcoes={[
                { valor: "aluno", rotulo: "Aluno" },
                { valor: "professor", rotulo: "Professor" },
              ]}
            />
          </div>

          <div className="mb-4">
            <Label htmlFor="identificador">Matrícula ou e-mail institucional</Label>
            <Input
              id="identificador"
              type="text"
              placeholder="matrícula ou nome@instituicao.edu.br"
              value={identificador}
              onChange={(e) => setIdentificador(e.target.value)}
              required
            />
          </div>
          <div className="mb-5">
            <Label htmlFor="senha">Senha</Label>
            <Input
              id="senha"
              type="password"
              placeholder="********"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              required
            />
          </div>

          {erro ? (
            <p role="alert" className="mb-4 text-sm text-red-600">
              {erro}
            </p>
          ) : null}

          <Botao type="submit" full disabled={enviando}>
            {enviando ? "Entrando..." : "Entrar"}
          </Botao>

          <div className="mt-4 space-y-1.5 text-sm">
            <p className="text-uea-muted">
              Esqueceu a senha?{" "}
              <Link href="/recuperar-senha" className="text-uea-leaf font-medium">
                Recuperar acesso
              </Link>
            </p>
            <p className="text-uea-muted">
              Não tem conta?{" "}
              <Link href="/cadastro" className="text-uea-leaf font-medium">
                Cadastre-se
              </Link>
            </p>
          </div>
        </form>
      </div>
    </section>
  );
}
