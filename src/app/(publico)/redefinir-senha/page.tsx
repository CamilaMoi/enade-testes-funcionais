"use client";
// Redefinir senha · le o token da query (?token=...). Campos nova senha + confirmar. Sucesso:
// mostra aviso e redireciona para o login. Token invalido/expirado: mensagem clara + link para
// pedir de novo. useSearchParams exige Suspense (regra do App Router).
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PainelMarca } from "@/components/ui/PainelMarca";
import { Label, Input } from "@/components/ui/Campo";
import { Botao } from "@/components/ui/Botao";

function Formulario() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") ?? "";

  const [senha, setSenha] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [ok, setOk] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);

    if (!token) {
      setErro("Link invalido. Peca a recuperacao de novo.");
      return;
    }
    if (senha.length < 8) {
      setErro("A nova senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (senha !== confirmar) {
      setErro("As senhas nao coincidem.");
      return;
    }

    setEnviando(true);
    try {
      const res = await fetch("/api/auth/redefinir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, senha_nova: senha }),
      });
      if (!res.ok) {
        const dados = await res.json().catch(() => ({}));
        setErro(dados.erro ?? "Nao foi possivel redefinir a senha.");
        return;
      }
      setOk(true);
      setTimeout(() => {
        router.replace("/login");
        router.refresh();
      }, 1600);
    } catch {
      setErro("Falha de conexao.");
    } finally {
      setEnviando(false);
    }
  }

  if (ok) {
    return (
      <div role="status" className="space-y-4">
        <p className="text-sm text-uea-text rounded-lg border border-uea-border bg-uea-bg px-4 py-3">
          Senha redefinida com sucesso. Redirecionando para o login...
        </p>
        <Link href="/login" className="block text-uea-leaf font-medium text-sm">
          Ir para o login agora
        </Link>
      </div>
    );
  }

  if (!token) {
    return (
      <div role="alert" className="space-y-4">
        <p className="text-sm text-red-600 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
          Link invalido ou incompleto. Peca a recuperacao de senha de novo.
        </p>
        <Link href="/recuperar-senha" className="block text-uea-leaf font-medium text-sm">
          Pedir novo link de recuperacao
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={enviar}>
      <div className="mb-4">
        <Label htmlFor="senha">Nova senha</Label>
        <Input
          id="senha"
          type="password"
          placeholder="pelo menos 8 caracteres"
          value={senha}
          onChange={(e) => setSenha(e.target.value)}
          required
        />
      </div>
      <div className="mb-5">
        <Label htmlFor="confirmar">Confirmar nova senha</Label>
        <Input
          id="confirmar"
          type="password"
          placeholder="repita a nova senha"
          value={confirmar}
          onChange={(e) => setConfirmar(e.target.value)}
          required
        />
      </div>

      {erro ? (
        <div role="alert" className="mb-4 space-y-2">
          <p className="text-sm text-red-600">{erro}</p>
          <Link href="/recuperar-senha" className="block text-uea-leaf font-medium text-sm">
            Pedir novo link de recuperacao
          </Link>
        </div>
      ) : null}

      <Botao type="submit" full disabled={enviando}>
        {enviando ? "Salvando..." : "Redefinir senha"}
      </Botao>

      <p className="mt-4 text-sm text-uea-muted">
        Lembrou a senha?{" "}
        <Link href="/login" className="text-uea-leaf font-medium">
          Voltar para o login
        </Link>
      </p>
    </form>
  );
}

export default function RedefinirSenha() {
  return (
    <section className="min-h-screen grid lg:grid-cols-2">
      <PainelMarca
        titulo="Crie sua nova"
        italico="senha"
        texto="Escolha uma senha forte. Por seguranca, o link so pode ser usado uma vez."
      />
      <div className="flex items-center justify-center px-4 py-16">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-2.5 mb-8">
            <div className="w-9 h-9 rounded-lg bg-uea-leaf flex items-center justify-center font-bold text-white">
              E
            </div>
            <span className="font-bold text-lg text-uea-dark">ENADE Classroom</span>
          </div>
          <h1 className="text-2xl font-bold mb-1">Redefinir senha</h1>
          <p className="text-uea-muted mb-5">Defina a nova senha da sua conta.</p>
          <Suspense fallback={<p className="text-sm text-uea-muted">Carregando...</p>}>
            <Formulario />
          </Suspense>
        </div>
      </div>
    </section>
  );
}
