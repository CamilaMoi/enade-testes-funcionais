"use client";
// Tela de perfil (R4) · unica para aluno e professor (as duas rotas montam este componente).
// Tres blocos: foto (anexar/trocar/remover), dados da conta (so o nome e editavel) e troca de
// senha. Tudo passa pelas rotas /api/perfil*; a UI nunca fala com o banco.
// O perfil inicial vem do server component, entao a tela abre preenchida (sem flash de vazio).
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { Botao } from "@/components/ui/Botao";
import { Cartao } from "@/components/ui/Cartao";
import { Input, Label } from "@/components/ui/Campo";

export type Perfil = {
  id: number;
  nome: string;
  email: string;
  tipo: "aluno" | "professor";
  matricula: string | null;
  tem_foto: boolean;
};

const LIMITE_FOTO_MB = 2;

function Faixa({ tipo, children }: { tipo: "erro" | "ok"; children: React.ReactNode }) {
  const classe =
    tipo === "erro"
      ? "border-amber-300 bg-amber-50 text-amber-900"
      : "border-uea-leaf/40 bg-uea-leaf/10 text-uea-text";
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm ${classe}`} role="status">
      {children}
    </div>
  );
}

export function PaginaPerfil({ inicial }: { inicial: Perfil }) {
  const router = useRouter();
  const [perfil, setPerfil] = useState<Perfil>(inicial);

  // --- dados da conta
  const [nome, setNome] = useState(inicial.nome);
  const [salvandoNome, setSalvandoNome] = useState(false);
  const [erroNome, setErroNome] = useState<string | null>(null);
  const [okNome, setOkNome] = useState(false);

  // --- foto. versaoFoto quebra o cache do <img> quando a foto troca ou some.
  const [versaoFoto, setVersaoFoto] = useState(0);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const [erroFoto, setErroFoto] = useState<string | null>(null);
  const inputFoto = useRef<HTMLInputElement>(null);

  // --- senha
  const [senhaAtual, setSenhaAtual] = useState("");
  const [senhaNova, setSenhaNova] = useState("");
  const [senhaRepetida, setSenhaRepetida] = useState("");
  const [trocandoSenha, setTrocandoSenha] = useState(false);
  const [erroSenha, setErroSenha] = useState<string | null>(null);
  const [okSenha, setOkSenha] = useState(false);

  async function salvarNome() {
    setSalvandoNome(true);
    setErroNome(null);
    setOkNome(false);
    try {
      const resp = await fetch("/api/perfil", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome }),
      });
      const dados = await resp.json();
      if (!resp.ok) {
        setErroNome(dados?.erro ?? "Não foi possível salvar o perfil");
        return;
      }
      setPerfil(dados as Perfil);
      setNome((dados as Perfil).nome);
      setOkNome(true);
      // a topbar (server component) mostra o nome da sessao: recarrega para pegar o novo.
      router.refresh();
    } catch {
      setErroNome("Falha de conexão ao salvar o perfil");
    } finally {
      setSalvandoNome(false);
    }
  }

  async function enviarFoto(arquivo: File) {
    setEnviandoFoto(true);
    setErroFoto(null);
    try {
      const corpo = new FormData();
      corpo.append("arquivo", arquivo);
      const resp = await fetch("/api/perfil/foto", { method: "POST", body: corpo });
      const dados = await resp.json();
      if (!resp.ok) {
        setErroFoto(dados?.erro ?? "Não foi possível enviar a foto");
        return;
      }
      setPerfil(dados as Perfil);
      setVersaoFoto((v) => v + 1);
      router.refresh();
    } catch {
      setErroFoto("Falha de conexão ao enviar a foto");
    } finally {
      setEnviandoFoto(false);
      if (inputFoto.current) inputFoto.current.value = "";
    }
  }

  async function removerFoto() {
    setEnviandoFoto(true);
    setErroFoto(null);
    try {
      const resp = await fetch("/api/perfil/foto", { method: "DELETE" });
      const dados = await resp.json();
      if (!resp.ok) {
        setErroFoto(dados?.erro ?? "Não foi possível remover a foto");
        return;
      }
      setPerfil(dados as Perfil);
      setVersaoFoto((v) => v + 1);
      router.refresh();
    } catch {
      setErroFoto("Falha de conexão ao remover a foto");
    } finally {
      setEnviandoFoto(false);
    }
  }

  async function trocarSenha() {
    setErroSenha(null);
    setOkSenha(false);
    if (senhaNova !== senhaRepetida) {
      setErroSenha("A confirmação não confere com a nova senha");
      return;
    }
    setTrocandoSenha(true);
    try {
      const resp = await fetch("/api/perfil/senha", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ senha_atual: senhaAtual, senha_nova: senhaNova }),
      });
      const dados = await resp.json();
      if (!resp.ok) {
        setErroSenha(dados?.erro ?? "Não foi possível trocar a senha");
        return;
      }
      setOkSenha(true);
      setSenhaAtual("");
      setSenhaNova("");
      setSenhaRepetida("");
    } catch {
      setErroSenha("Falha de conexão ao trocar a senha");
    } finally {
      setTrocandoSenha(false);
    }
  }

  const nomeMudou = nome.trim() !== perfil.nome;

  return (
    <div className="w-full space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* ---------- foto ---------- */}
        <Cartao>
          <h2 className="text-lg font-bold mb-1">Foto do perfil</h2>
          <p className="text-sm text-uea-muted mb-4">
            JPG, PNG ou WebP de até {LIMITE_FOTO_MB} MB. Sem foto, o avatar mostra a inicial do
            seu nome.
          </p>

          <div className="flex items-center gap-4 mb-4">
            <Avatar
              nome={perfil.nome}
              usuarioId={perfil.id}
              temFoto={perfil.tem_foto}
              versao={versaoFoto}
              className="w-20 h-20 text-2xl"
            />
            <div className="min-w-0">
              <div className="font-semibold truncate">{perfil.nome}</div>
              <div className="text-sm text-uea-muted truncate">{perfil.email}</div>
            </div>
          </div>

          {erroFoto ? (
            <div className="mb-3">
              <Faixa tipo="erro">{erroFoto}</Faixa>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Botao
              variante="outline"
              className="px-4 py-2 text-sm"
              onClick={() => inputFoto.current?.click()}
              disabled={enviandoFoto}
            >
              {enviandoFoto ? "Enviando..." : perfil.tem_foto ? "Trocar foto" : "Enviar foto"}
            </Botao>
            <input
              ref={inputFoto}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Enviar foto"
              className="hidden"
              onChange={(e) => {
                const arquivo = e.target.files?.[0];
                if (arquivo) void enviarFoto(arquivo);
              }}
            />
            {perfil.tem_foto ? (
              <Botao
                variante="destrutivo"
                className="px-4 py-2 text-sm"
                onClick={() => void removerFoto()}
                disabled={enviandoFoto}
              >
                Remover foto
              </Botao>
            ) : null}
          </div>
        </Cartao>

        {/* ---------- dados da conta ---------- */}
        <Cartao>
          <h2 className="text-lg font-bold mb-1">Dados da conta</h2>
          <p className="text-sm text-uea-muted mb-4">
            O e-mail {perfil.matricula ? "e a matrícula são" : "é"} da identidade institucional e
            não {perfil.matricula ? "mudam" : "muda"} por aqui.
          </p>

          <div className="space-y-4">
            <div>
              <Label htmlFor="perfil-nome">Nome</Label>
              <Input
                id="perfil-nome"
                value={nome}
                onChange={(e) => {
                  setNome(e.target.value);
                  setOkNome(false);
                }}
                maxLength={120}
              />
            </div>
            <div>
              <Label htmlFor="perfil-email">E-mail</Label>
              <Input id="perfil-email" value={perfil.email} readOnly disabled />
            </div>
            {perfil.matricula ? (
              <div>
                <Label htmlFor="perfil-matricula">Matrícula</Label>
                <Input id="perfil-matricula" value={perfil.matricula} readOnly disabled />
              </div>
            ) : null}

            {erroNome ? <Faixa tipo="erro">{erroNome}</Faixa> : null}
            {okNome ? <Faixa tipo="ok">Perfil atualizado.</Faixa> : null}

            <Botao
              className="px-4 py-2 text-sm"
              onClick={() => void salvarNome()}
              disabled={salvandoNome || !nomeMudou || nome.trim().length < 2}
            >
              {salvandoNome ? "Salvando..." : "Salvar alterações"}
            </Botao>
          </div>
        </Cartao>
      </div>

      {/* ---------- senha ---------- */}
      <Cartao>
        <h2 className="text-lg font-bold mb-1">Trocar senha</h2>
        <p className="text-sm text-uea-muted mb-4">
          Confirme a senha atual e escolha uma nova com pelo menos 8 caracteres.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <Label htmlFor="senha-atual">Senha atual</Label>
            <Input
              id="senha-atual"
              type="password"
              autoComplete="current-password"
              value={senhaAtual}
              onChange={(e) => setSenhaAtual(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="senha-nova">Nova senha</Label>
            <Input
              id="senha-nova"
              type="password"
              autoComplete="new-password"
              value={senhaNova}
              onChange={(e) => setSenhaNova(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="senha-repetida">Repetir nova senha</Label>
            <Input
              id="senha-repetida"
              type="password"
              autoComplete="new-password"
              value={senhaRepetida}
              onChange={(e) => setSenhaRepetida(e.target.value)}
            />
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {erroSenha ? <Faixa tipo="erro">{erroSenha}</Faixa> : null}
          {okSenha ? <Faixa tipo="ok">Senha alterada.</Faixa> : null}
          <Botao
            className="px-4 py-2 text-sm"
            onClick={() => void trocarSenha()}
            disabled={
              trocandoSenha ||
              senhaAtual.length === 0 ||
              senhaNova.length < 8 ||
              senhaRepetida.length === 0
            }
          >
            {trocandoSenha ? "Trocando..." : "Trocar senha"}
          </Botao>
        </div>
      </Cartao>
    </div>
  );
}
