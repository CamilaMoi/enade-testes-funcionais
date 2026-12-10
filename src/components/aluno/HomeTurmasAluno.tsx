"use client";
// Home real do aluno · grid de turmas (largura cheia), estados com/vazio, FAB "+" que
// abre modal de entrar por codigo, card com menu "..." (cancelar inscricao) e clique
// que leva a pagina da materia. Consome GET/POST/DELETE de /api/turmas (contrato v1).
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Cartao } from "@/components/ui/Cartao";
import { Badge } from "@/components/ui/Badge";
import { Icone } from "@/components/ui/Icone";
import { Botao } from "@/components/ui/Botao";
import { Modal } from "@/components/ui/Modal";
import { Fab } from "@/components/ui/Fab";
import { Label, Input } from "@/components/ui/Campo";
import { MenuOpcoes, ItemMenu } from "@/components/ui/MenuOpcoes";

type Turma = {
  id: number;
  materia: { nome: string; codigo: string };
  periodo: string;
  qtd_provas: number;
};

export function HomeTurmasAluno() {
  const router = useRouter();
  const [turmas, setTurmas] = useState<Turma[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [modalAberto, setModalAberto] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function carregar() {
    setCarregando(true);
    try {
      const res = await fetch("/api/turmas");
      if (res.ok) setTurmas(await res.json());
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    carregar();
  }, []);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const res = await fetch("/api/turmas/entrar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo_convite: codigo }),
      });
      const dados = await res.json();
      if (!res.ok) {
        setErro(dados.erro ?? "Não foi possível entrar na turma");
        return;
      }
      setModalAberto(false);
      setCodigo("");
      await carregar();
      router.refresh();
    } catch {
      setErro("Falha de conexão");
    } finally {
      setEnviando(false);
    }
  }

  async function cancelar(turmaId: number) {
    const res = await fetch(`/api/turmas/${turmaId}/inscricao`, { method: "DELETE" });
    if (res.ok) {
      setTurmas((atual) => atual.filter((t) => t.id !== turmaId));
      router.refresh();
    }
  }

  function abrirModal() {
    setErro(null);
    setCodigo("");
    setModalAberto(true);
  }

  return (
    <div className="w-full">
      {carregando ? (
        <p className="text-uea-muted">Carregando turmas...</p>
      ) : turmas.length === 0 ? (
        <Cartao className="text-center py-20">
          <div className="mb-3 flex justify-center text-uea-muted">
            <Icone nome="inbox" size={46} />
          </div>
          <p className="font-semibold text-lg">Ainda não há nenhuma turma</p>
          <p className="text-uea-muted mt-1 mb-6">
            Use um código de convite pra entrar na sua primeira turma.
          </p>
          <div className="flex justify-center">
            <Botao onClick={abrirModal}>Entrar em turma</Botao>
          </div>
        </Cartao>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {turmas.map((t) => (
            <div
              key={t.id}
              onClick={() => router.push(`/aluno/turmas/${t.id}`)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter") router.push(`/aluno/turmas/${t.id}`);
              }}
              className="relative bg-white border border-uea-border rounded-2xl p-5 hover:shadow-md transition cursor-pointer"
            >
              <div className="absolute top-3 right-3">
                <MenuOpcoes>
                  <ItemMenu destrutivo onClick={() => cancelar(t.id)}>
                    Cancelar inscrição
                  </ItemMenu>
                </MenuOpcoes>
              </div>
              <div className="text-xs font-semibold text-uea-leaf">{t.materia.codigo}</div>
              <div className="font-semibold text-lg mb-2 pr-6">{t.materia.nome}</div>
              <div className="text-sm text-uea-muted">
                {t.qtd_provas} prova(s) · {t.periodo}
              </div>
              <div className="mt-4 flex gap-2">
                <span className="text-xs px-2 py-1 rounded bg-uea-bg border border-uea-border">
                  Provas
                </span>
                <span className="text-xs px-2 py-1 rounded bg-uea-bg border border-uea-border text-uea-muted">
                  Material de estudo <Badge>onda 2</Badge>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      <Fab aria-label="Entrar em turma" title="Entrar em turma" onClick={abrirModal} />

      <Modal
        aberto={modalAberto}
        onFechar={() => setModalAberto(false)}
        titulo="Entrar em uma turma"
        acoes={
          <>
            <Botao variante="outline" onClick={() => setModalAberto(false)}>
              Cancelar
            </Botao>
            <Botao type="submit" form="form-entrar-turma" disabled={enviando}>
              {enviando ? "Entrando..." : "Entrar"}
            </Botao>
          </>
        }
      >
        <form id="form-entrar-turma" onSubmit={entrar}>
          <p className="text-uea-muted mb-4">
            Digite o código de convite que o professor compartilhou. Ele identifica a turma e te
            matricula nela.
          </p>
          <Label htmlFor="codigo-convite">Código de convite</Label>
          <Input
            id="codigo-convite"
            placeholder="ex: 8KQ2ZP"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.toUpperCase())}
            className="uppercase tracking-wider"
            autoFocus
            required
          />
          {erro ? (
            <p role="alert" className="mt-3 text-sm text-red-600">
              {erro}
            </p>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
