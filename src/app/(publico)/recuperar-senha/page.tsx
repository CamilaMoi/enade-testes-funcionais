"use client";
// Recuperar senha · 2 colunas (painel de marca + formulario). Campo email + enviar. Apos enviar,
// mostra sempre a MESMA mensagem neutra (anti-enumeracao): nao revela se a conta existe.
import { useState } from "react";
import Link from "next/link";
import { PainelMarca } from "@/components/ui/PainelMarca";
import { Label, Input } from "@/components/ui/Campo";
import { Botao } from "@/components/ui/Botao";

export default function RecuperarSenha() {
  const [email, setEmail] = useState("");
  const [enviado, setEnviado] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    try {
      await fetch("/api/auth/recuperar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
    } catch {
      // Mesmo em falha de rede mostramos a mensagem neutra; nada a revelar aqui.
    } finally {
      setEnviando(false);
      setEnviado(true);
    }
  }

  return (
    <section className="min-h-screen grid lg:grid-cols-2">
      <PainelMarca
        titulo="Recupere seu"
        italico="acesso"
        texto="Enviamos um link de redefinicao para o e-mail cadastrado. O link expira em 60 minutos."
      />
      <div className="flex items-center justify-center px-4 py-16">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-2.5 mb-8">
            <div className="w-9 h-9 rounded-lg bg-uea-leaf flex items-center justify-center font-bold text-white">
              E
            </div>
            <span className="font-bold text-lg text-uea-dark">ENADE Classroom</span>
          </div>
          <h1 className="text-2xl font-bold mb-1">Recuperar senha</h1>
          <p className="text-uea-muted mb-5">
            Informe seu e-mail institucional e enviaremos um link para criar uma nova senha.
          </p>

          {enviado ? (
            <div role="status" className="space-y-4">
              <p className="text-sm text-uea-text rounded-lg border border-uea-border bg-uea-bg px-4 py-3">
                Se existir uma conta com esse e-mail, enviamos um link para redefinir a senha.
                Verifique a caixa de entrada e o spam.
              </p>
              <Link href="/login" className="block text-uea-leaf font-medium text-sm">
                Voltar para o login
              </Link>
            </div>
          ) : (
            <form onSubmit={enviar}>
              <div className="mb-5">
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

              <Botao type="submit" full disabled={enviando}>
                {enviando ? "Enviando..." : "Enviar link de recuperacao"}
              </Botao>

              <p className="mt-4 text-sm text-uea-muted">
                Lembrou a senha?{" "}
                <Link href="/login" className="text-uea-leaf font-medium">
                  Voltar para o login
                </Link>
              </p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
