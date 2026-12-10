"use client";
// Pagina da materia (aluno) · dentro da turma: SEM sidebar, full-screen. Topbar com voltar +
// nome/codigo da materia + avatar. Tab bar EMBAIXO (Provas ativa verde | Material de estudo com a lista real de PDFs
// da turma). Aba Provas lista provas visiveis (empty state quando nao ha nenhuma).
// Cada prova mostra o botao certo pelo estado da tentativa do aluno:
//   nenhuma -> "Iniciar prova" (abre modal de confirmacao > POST tentativas > vai pra prova);
//   em_andamento -> "Continuar prova" (vai direto pra prova, retomada);
//   entregue -> badge "Entregue" (sem botao; resultado libera pos-prazo, Etapa 7).
// Prova com prazo vencido e sem tentativa vira "Encerrada" (nao da pra iniciar).
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { Icone } from "@/components/ui/Icone";
import { Botao } from "@/components/ui/Botao";
import { Modal } from "@/components/ui/Modal";
import { TabBar, TopbarTurma, type AbaTab } from "@/components/ui/TabBar";
import { AbaMateriaisAluno } from "@/components/aluno/AbaMateriaisAluno";

type Prova = {
  id: number;
  titulo: string;
  prazo: string;
  duracao_min: number;
  total_questoes: number;
  status: "rascunho" | "publicada" | "encerrada";
  minha_tentativa?: "nenhuma" | "em_andamento" | "entregue";
  tentativa_id?: number;
};
type Turma = {
  id: number;
  materia: { nome: string; codigo: string };
  periodo: string;
  provas: Prova[];
};

const ABAS: AbaTab[] = [
  { chave: "provas", rotulo: "Provas" },
  { chave: "materiais", rotulo: "Material de estudo" },
];

function formatarPrazo(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function PaginaMateriaAluno({
  turma,
  nomeUsuario,
  usuarioId,
  temFoto,
}: {
  turma: Turma;
  nomeUsuario: string;
  // R4 · foto do perfil no avatar da topbar (vem resolvida do server component).
  usuarioId?: number;
  temFoto?: boolean;
}) {
  const router = useRouter();
  const [aba, setAba] = useState("provas");
  // prova selecionada para confirmar o inicio (null = modal fechado)
  const [provaIniciar, setProvaIniciar] = useState<Prova | null>(null);
  const [iniciando, setIniciando] = useState(false);
  const [erroInicio, setErroInicio] = useState<string | null>(null);

  async function confirmarInicio() {
    if (!provaIniciar) return;
    setIniciando(true);
    setErroInicio(null);
    try {
      const resp = await fetch(`/api/provas/${provaIniciar.id}/tentativas`, { method: "POST" });
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErroInicio(dados.erro ?? "Não foi possível iniciar a prova");
        setIniciando(false);
        return;
      }
      // navega para a prova em execucao (rota pela tentativa)
      router.push(`/aluno/provas/${dados.tentativa.id}`);
    } catch {
      setErroInicio("Falha de conexão ao iniciar a prova");
      setIniciando(false);
    }
  }

  return (
    <div className="h-screen flex flex-col bg-uea-bg overflow-hidden">
      <TopbarTurma
        onVoltar={() => router.push("/aluno")}
        titulo={turma.materia.nome}
        codigo={turma.materia.codigo}
        direita={<Avatar nome={nomeUsuario} usuarioId={usuarioId} temFoto={temFoto} />}
      />

      <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6">
        <div className="w-full">
          {aba === "provas" ? (
            turma.provas.length === 0 ? (
              <div className="text-center py-20">
                <div className="mb-3 flex justify-center text-uea-muted">
                  <Icone nome="doc" size={46} />
                </div>
                <p className="font-semibold text-lg">Nenhuma prova ainda</p>
                <p className="text-uea-muted mt-1">
                  Quando o professor publicar uma prova, ela aparece aqui.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {turma.provas.map((p) => {
                  const tentativa = p.minha_tentativa ?? "nenhuma";
                  // encerrada = prazo passou (ou marcada encerrada). Sem tentativa e encerrada:
                  // nao da mais pra iniciar. Com tentativa entregue: mostra "Entregue".
                  const prazoVencido =
                    p.status === "encerrada" || new Date(p.prazo).getTime() < Date.now();

                  return (
                    <div
                      key={p.id}
                      className="bg-white border border-uea-border rounded-2xl p-5 flex items-center justify-between"
                    >
                      <div>
                        <div className="font-semibold text-lg">{p.titulo}</div>
                        <div className="text-sm text-uea-muted">
                          Prazo {formatarPrazo(p.prazo)} · {p.duracao_min} min · {p.total_questoes}{" "}
                          questões
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {tentativa === "entregue" ? (
                          <>
                            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-uea-dark bg-uea-leaf/15 border border-uea-leaf/40 rounded-full px-3.5 py-1.5">
                              <Icone nome="check" size={15} />
                              Entregue
                            </span>
                            {/* prazo vencido: resultado ja libera · botao leva ao mesmo resultado do historico */}
                            {prazoVencido && p.tentativa_id ? (
                              <button
                                type="button"
                                onClick={() => router.push(`/aluno/resultados/${p.tentativa_id}`)}
                                className="text-sm font-semibold rounded-xl border border-uea-border text-uea-text px-4 py-2 hover:bg-uea-bg"
                              >
                                Ver resultado
                              </button>
                            ) : null}
                          </>
                        ) : tentativa === "em_andamento" ? (
                          <button
                            type="button"
                            onClick={() => router.push(`/aluno/provas/${p.tentativa_id}`)}
                            className="text-sm font-semibold rounded-xl bg-uea-dark text-white px-4 py-2 hover:opacity-90"
                          >
                            Continuar prova
                          </button>
                        ) : prazoVencido ? (
                          <span className="text-xs px-2.5 py-1 rounded-full bg-uea-bg border border-uea-border text-uea-muted">
                            Encerrada
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setProvaIniciar(p)}
                            className="text-sm font-semibold rounded-xl bg-uea-dark text-white px-4 py-2 hover:opacity-90"
                          >
                            Iniciar prova
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <AbaMateriaisAluno turmaId={turma.id} />
          )}
        </div>
      </div>

      <TabBar abas={ABAS} ativa={aba} onSelecionar={setAba} />

      {/* Confirmacao de iniciar prova (cronometro sem pausa, uma tentativa, entrega automatica) */}
      <Modal
        aberto={provaIniciar !== null}
        onFechar={() => {
          if (!iniciando) {
            setProvaIniciar(null);
            setErroInicio(null);
          }
        }}
        titulo="Iniciar prova?"
        acoes={
          <>
            <Botao
              variante="outline"
              className="text-sm px-4 py-2"
              onClick={() => {
                setProvaIniciar(null);
                setErroInicio(null);
              }}
              disabled={iniciando}
            >
              Cancelar
            </Botao>
            <Botao className="text-sm px-4 py-2" onClick={confirmarInicio} disabled={iniciando}>
              {iniciando ? "Iniciando..." : "Iniciar"}
            </Botao>
          </>
        }
      >
        <p className="text-uea-muted">
          Ao iniciar, o cronômetro começa e <b>não pode ser pausado</b>. Você tem uma única
          tentativa e a entrega é automática quando o tempo zera.
          {provaIniciar
            ? ` Duração: ${provaIniciar.duracao_min} min · ${provaIniciar.total_questoes} questões.`
            : ""}
        </p>
        {erroInicio ? (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erroInicio}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
