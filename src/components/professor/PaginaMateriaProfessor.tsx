"use client";
// Pagina da materia (professor) · dentro da turma: SEM sidebar, full-screen. Topbar com voltar +
// nome/codigo da materia (+ codigo de convite) + avatar. Tab bar EMBAIXO com 3 abas:
// Provas (card "+" que abre o modal real de criar prova; lista as provas com status e menu "...")
// | Material de estudo (envio e exclusao de PDFs) | Adicionar questoes. Etapa 5: geracao de prova ponta a ponta.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { Botao } from "@/components/ui/Botao";
import { BotaoCopiar } from "@/components/ui/BotaoCopiar";
import { Modal } from "@/components/ui/Modal";
import { TabBar, TopbarTurma, type AbaTab } from "@/components/ui/TabBar";
import { MenuOpcoes, ItemMenu } from "@/components/ui/MenuOpcoes";
import { AbaAdicionarQuestoes } from "@/components/professor/AbaAdicionarQuestoes";
import { AbaAlunosTurma } from "@/components/professor/AbaAlunosTurma";
import { AbaMateriaisProfessor } from "@/components/professor/AbaMateriaisProfessor";
import { ModalCriarProva } from "@/components/professor/ModalCriarProva";
import { ModalAlterarPrazo } from "@/components/professor/ModalAlterarPrazo";

type Prova = {
  id: number;
  titulo: string;
  prazo: string;
  duracao_min: number;
  total_questoes: number;
  status: "rascunho" | "publicada" | "encerrada";
  // R6 · discursivas entregues sem nota do professor (badge + atalho da fila de correcao).
  correcoes_pendentes?: number;
};
type Turma = {
  id: number;
  materia: { nome: string; codigo: string };
  curso_id: number;
  periodo: string;
  codigo_convite?: string;
  provas: Prova[];
};

const ABAS: AbaTab[] = [
  { chave: "provas", rotulo: "Provas" },
  { chave: "alunos", rotulo: "Alunos" },
  { chave: "materiais", rotulo: "Material de estudo" },
  { chave: "questoes", rotulo: "Adicionar questões" },
];

function formatarPrazo(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

const ROTULO_STATUS: Record<Prova["status"], string> = {
  rascunho: "Rascunho",
  publicada: "Publicada",
  encerrada: "Encerrada",
};

export function PaginaMateriaProfessor({
  turma,
  nomeUsuario,
  usuarioId,
  temFoto,
  abaInicial = "provas",
}: {
  turma: Turma;
  nomeUsuario: string;
  // R4 · foto do perfil no avatar da topbar (vem resolvida do server component).
  usuarioId?: number;
  temFoto?: boolean;
  // permite entrar direto numa aba (o atalho "Importar CSV" do banco de questoes usa
  // /professor/turmas/:id?aba=questoes para cair na aba de import).
  abaInicial?: string;
}) {
  const router = useRouter();
  const [aba, setAba] = useState(abaInicial);
  const [modalCriar, setModalCriar] = useState(false);

  // R2 item 6 · alterar/reabrir o prazo de uma prova ja publicada (ou encerrada)
  const [prazoDe, setPrazoDe] = useState<Prova | null>(null);

  // exclusao de prova a partir do card (rascunho ou publicada sem tentativas)
  const [aExcluir, setAExcluir] = useState<Prova | null>(null);
  const [erroExcluir, setErroExcluir] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState(false);

  async function excluirProva() {
    if (!aExcluir) return;
    setErroExcluir(null);
    setExcluindo(true);
    try {
      const resp = await fetch(`/api/provas/${aExcluir.id}`, { method: "DELETE" });
      if (!resp.ok) {
        const dados = await resp.json().catch(() => ({}));
        setErroExcluir(dados.erro ?? "Não foi possível excluir a prova");
        return;
      }
      setAExcluir(null);
      router.refresh();
    } catch {
      setErroExcluir("Falha de conexão ao excluir");
    } finally {
      setExcluindo(false);
    }
  }

  return (
    <div className="h-screen flex flex-col bg-uea-bg overflow-hidden">
      <TopbarTurma
        onVoltar={() => router.push("/professor")}
        titulo={turma.materia.nome}
        codigo={turma.materia.codigo}
        direita={
          <div className="flex items-center gap-2 md:gap-4">
            {turma.codigo_convite ? (
              <span className="text-sm text-uea-muted flex items-center gap-1.5 md:gap-2">
                <span className="hidden sm:inline">Convite</span>
                <b className="text-uea-text tracking-wider">{turma.codigo_convite}</b>
                <BotaoCopiar
                  texto={turma.codigo_convite}
                  rotulo="Copiar código de convite"
                />
              </span>
            ) : null}
            <Avatar nome={nomeUsuario} usuarioId={usuarioId} temFoto={temFoto} />
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
        <div className="w-full">
          {aba === "provas" ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setModalCriar(true)}
                aria-label="Criar prova"
                className="w-full bg-white border-2 border-dashed border-uea-border rounded-2xl p-6 flex flex-col items-center justify-center text-center text-uea-muted hover:border-uea-leaf hover:text-uea-leaf transition"
              >
                <svg
                  width={28}
                  height={28}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  aria-hidden="true"
                  className="mb-1"
                >
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
                Criar prova
              </button>
              {turma.provas.map((p) => (
                <div
                  key={p.id}
                  className="bg-white border border-uea-border rounded-2xl p-5 flex items-center justify-between"
                >
                  <button
                    type="button"
                    onClick={() =>
                      router.push(`/professor/turmas/${turma.id}/provas/${p.id}`)
                    }
                    className="text-left flex-1"
                  >
                    <div className="font-semibold text-lg">{p.titulo}</div>
                    <div className="text-sm text-uea-muted">
                      Prazo {formatarPrazo(p.prazo)} · {p.duracao_min} min · {p.total_questoes}{" "}
                      questões
                    </div>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    {/* R6 · badge acionavel: leva direto pra fila de correcao das discursivas */}
                    {(p.correcoes_pendentes ?? 0) > 0 ? (
                      <button
                        type="button"
                        onClick={() => router.push(`/professor/provas/${p.id}/correcoes`)}
                        className="text-xs font-semibold px-2.5 py-1 rounded-full bg-uea-dark text-uea-lime hover:opacity-90"
                      >
                        {p.correcoes_pendentes === 1
                          ? "1 correção pendente"
                          : `${p.correcoes_pendentes} correções pendentes`}
                      </button>
                    ) : null}
                    <span className="text-xs px-2.5 py-1 rounded-full bg-uea-bg border border-uea-border text-uea-muted">
                      {ROTULO_STATUS[p.status]}
                    </span>
                    <MenuOpcoes>
                      <ItemMenu
                        onClick={() =>
                          router.push(`/professor/turmas/${turma.id}/provas/${p.id}`)
                        }
                      >
                        Ver prova
                      </ItemMenu>
                      {p.status !== "rascunho" ? (
                        <ItemMenu
                          onClick={() => router.push(`/professor/provas/${p.id}/correcoes`)}
                        >
                          Corrigir discursivas
                        </ItemMenu>
                      ) : null}
                      {p.status !== "rascunho" ? (
                        <ItemMenu onClick={() => setPrazoDe(p)}>Alterar prazo</ItemMenu>
                      ) : null}
                      <ItemMenu destrutivo onClick={() => setAExcluir(p)}>
                        Excluir prova
                      </ItemMenu>
                    </MenuOpcoes>
                  </div>
                </div>
              ))}
            </div>
          ) : aba === "alunos" ? (
            <AbaAlunosTurma turmaId={turma.id} />
          ) : aba === "materiais" ? (
            <AbaMateriaisProfessor turmaId={turma.id} cursoId={turma.curso_id} />
          ) : (
            <AbaAdicionarQuestoes cursoId={turma.curso_id} />
          )}
        </div>
      </div>

      <TabBar abas={ABAS} ativa={aba} onSelecionar={setAba} />

      <ModalCriarProva
        aberto={modalCriar}
        onFechar={() => setModalCriar(false)}
        turmaId={turma.id}
        cursoId={turma.curso_id}
      />

      {/* R2 item 6 · estender ou reabrir o prazo de uma prova publicada/encerrada */}
      <ModalAlterarPrazo
        aberto={prazoDe !== null}
        onFechar={() => setPrazoDe(null)}
        prova={prazoDe ? { id: prazoDe.id, titulo: prazoDe.titulo, prazo: prazoDe.prazo } : null}
      />

      {/* Modal confirmar exclusao de prova */}
      <Modal
        aberto={aExcluir !== null}
        onFechar={() => {
          setAExcluir(null);
          setErroExcluir(null);
        }}
        titulo="Excluir prova?"
        acoes={
          <>
            <Botao
              variante="outline"
              onClick={() => {
                setAExcluir(null);
                setErroExcluir(null);
              }}
            >
              Cancelar
            </Botao>
            <Botao variante="destrutivo" onClick={excluirProva} disabled={excluindo}>
              {excluindo ? "Excluindo..." : "Excluir prova"}
            </Botao>
          </>
        }
      >
        <p className="text-uea-muted">
          A prova <b className="text-uea-text">{aExcluir?.titulo}</b> será removida. Essa ação não
          pode ser desfeita.
        </p>
        {erroExcluir ? (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erroExcluir}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
