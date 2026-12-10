"use client";
// Cadastro · 2 colunas (painel de marca + formulario), segmented Aluno|Professor.
// Aluno: matricula + select de curso_oferta (via /api/cursos/ofertas).
// Professor: campo codigo de acesso. Pos-cadastro redireciona por perfil. Fiel ao prototipo (secao 1b).
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PainelMarca } from "@/components/ui/PainelMarca";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Label, Input, Select } from "@/components/ui/Campo";
import { Botao } from "@/components/ui/Botao";
import { Badge } from "@/components/ui/Badge";

type Perfil = "aluno" | "professor";
type Oferta = { id: number; curso_nome: string; turno: string; codigo: string };

export default function Cadastro() {
  const router = useRouter();
  const [perfil, setPerfil] = useState<Perfil>("aluno");
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [matricula, setMatricula] = useState("");
  const [cursoOfertaId, setCursoOfertaId] = useState("");
  const [codigoProfessor, setCodigoProfessor] = useState("");
  const [ofertas, setOfertas] = useState<Oferta[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    fetch("/api/cursos/ofertas")
      .then((r) => r.json())
      .then((dados: Oferta[]) => setOfertas(dados))
      .catch(() => setOfertas([]));
  }, []);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    const corpo =
      perfil === "aluno"
        ? { tipo: perfil, nome, email, senha, matricula, curso_oferta_id: Number(cursoOfertaId) }
        : { tipo: perfil, nome, email, senha, codigo_professor: codigoProfessor };
    try {
      const res = await fetch("/api/auth/cadastro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
      const dados = await res.json();
      if (!res.ok) {
        setErro(dados.erro ?? "Não foi possível cadastrar");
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
        titulo="Crie sua conta e comece a"
        italico="praticar"
        texto="Cadastre-se com seus dados institucionais e entre nas turmas por código de convite."
      />
      <div className="flex items-center justify-center px-4 py-12">
        <form onSubmit={enviar} className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-2.5 mb-8">
            <div className="w-9 h-9 rounded-lg bg-uea-leaf flex items-center justify-center font-bold text-white">
              E
            </div>
            <span className="font-bold text-lg text-uea-dark">ENADE Classroom</span>
          </div>
          <h1 className="text-2xl font-bold mb-1">Cadastro</h1>
          <p className="text-uea-muted mb-5">Preencha seus dados institucionais</p>

          <span className="block text-sm font-medium mb-1">Cadastrar como</span>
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

          <div className="mb-3">
            <Label htmlFor="nome">Nome</Label>
            <Input
              id="nome"
              type="text"
              placeholder="Seu nome"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              required
            />
          </div>

          {perfil === "aluno" ? (
            <>
              <div className="mb-3">
                <Label htmlFor="matricula">Matrícula</Label>
                <Input
                  id="matricula"
                  type="text"
                  placeholder="0000000"
                  value={matricula}
                  onChange={(e) => setMatricula(e.target.value)}
                  required
                />
              </div>
              <div className="mb-3">
                <Label htmlFor="curso">Curso</Label>
                <Select
                  id="curso"
                  value={cursoOfertaId}
                  onChange={(e) => setCursoOfertaId(e.target.value)}
                  required
                >
                  <option value="" disabled>
                    Selecione o curso
                  </option>
                  {ofertas.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.curso_nome} · {o.turno} ({o.codigo})
                    </option>
                  ))}
                </Select>
              </div>
            </>
          ) : (
            <div className="mb-3">
              <Label htmlFor="codigo">
                Código de acesso de professor <Badge>SUPOSIÇÃO · confirmar com a UEA</Badge>
              </Label>
              <Input
                id="codigo"
                type="text"
                placeholder="PROF-XXXXXX"
                value={codigoProfessor}
                onChange={(e) => setCodigoProfessor(e.target.value)}
                required
              />
            </div>
          )}

          <div className="mb-3">
            <Label htmlFor="email">E-mail institucional</Label>
            <Input
              id="email"
              type="email"
              placeholder="nome@instituicao.edu.br"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="mb-5">
            <Label htmlFor="senha-cad">Senha</Label>
            <Input
              id="senha-cad"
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
            {enviando ? "Cadastrando..." : "Cadastrar"}
          </Botao>
          <p className="mt-4 text-sm text-uea-muted">
            Ja tem conta?{" "}
            <Link href="/login" className="text-uea-leaf font-medium">
              Entrar
            </Link>
          </p>
        </form>
      </div>
    </section>
  );
}
