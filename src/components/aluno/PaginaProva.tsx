"use client";
// Tela da prova em execucao (aluno) · reproduz a TELA DA PROVA do prototipo (index.html):
// - sidebar colapsavel A ESQUERDA (estilo home) com a LISTA de questoes: check verde = marcada,
//   circulo vazio = em branco, item atual com borda lime.
// - topbar ESCURA (uea.dark): voltar a esquerda; centro com materia+cronometro grande tabular;
//   botao Entregar pill LIME a direita; estado discreto de autosave (salvando.../salvo).
// - corpo claro, 1 questao por pagina: eyebrow "Questao N de M", alternativas em cartoes com
//   radio, Anterior/Proxima.
// - modal sair = destrutivo ("sair finaliza e entrega como esta"); modal entregar mostra quantas
//   respondeu. Cronometro REGRESSIVO a partir de termina_em do servidor (autoridade no servidor;
//   recalcula tempo_restante_s a cada resposta salva; ao zerar chama entregar).
// Autosave: cada marcacao dispara PUT imediato. Nota e gabarito NUNCA aparecem aqui (Etapa 7).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Icone } from "@/components/ui/Icone";
import { Modal } from "@/components/ui/Modal";
import { Botao } from "@/components/ui/Botao";
import { cx } from "@/lib/utils";

type Alternativa = { id: number; ordem: number; texto: string };
type TipoQuestao = "multipla_escolha" | "discursiva";
type Questao = {
  id: number;
  ordem: number;
  enunciado: string;
  tipo: TipoQuestao;
  tem_imagem: boolean;
  alternativas: Alternativa[];
};
type RespostaDada = { questao_id: number; alternativa_id: number | null; texto: string | null };
type Estado = {
  tentativa: { id: number; prova_id: number; status: "em_andamento" | "entregue"; iniciada_em: string; entregue_em: string | null };
  prova: { id: number; titulo: string; total_questoes: number };
  termina_em: string;
  tempo_restante_s: number;
  questoes: Questao[];
  respostas: RespostaDada[];
};

const LETRAS = ["A", "B", "C", "D"];
type StatusSalvamento = "ocioso" | "salvando" | "salvo" | "erro";

// R3 (item 18 · duas abas na mesma prova) · o servidor e a autoridade sobre o fim da tentativa
// e recusa gravacao de resposta com dois codigos diferentes:
//   410 Gone     · o TEMPO acabou (o servidor auto-entregou);
//   409 Conflict · a tentativa JA foi entregue (tipicamente: a outra aba entregou).
// Nos dois casos a prova acabou para esta aba, e o certo e mostrar a tela de entregue em vez
// de "erro ao salvar". Ate a R6 so o 410 era tratado, e a segunda aba ficava presa marcando
// alternativas que o servidor descartava.
function tentativaEncerrada(status: number): boolean {
  return status === 409 || status === 410;
}

// R6 · limite do texto da questao discursiva (o servidor recusa acima disso).
const LIMITE_TEXTO = 5000;
// Espera antes do autosave do texto: evita um PUT por tecla sem perder o que foi digitado
// (o texto pendente tambem e descarregado no blur e antes de entregar).
const ESPERA_AUTOSAVE_MS = 600;

// mm:ss a partir de segundos (>=0). Acima de 1h vira h:mm:ss.
function formatarTempo(segTotais: number): string {
  const s = Math.max(0, segTotais);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const seg = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(seg)}` : `${pad(m)}:${pad(seg)}`;
}

export function PaginaProva({ estadoInicial }: { estadoInicial: Estado }) {
  const router = useRouter();
  const { prova, questoes } = estadoInicial;

  // se ja entregou (auto-entrega no servidor ao carregar), mostra direto a tela de entregue.
  const [entregue, setEntregue] = useState(estadoInicial.tentativa.status === "entregue");
  const tentativaId = estadoInicial.tentativa.id;

  // mapa questao_id -> alternativa_id marcada (null = em branco)
  const [marcadas, setMarcadas] = useState<Record<number, number | null>>(() => {
    const m: Record<number, number | null> = {};
    for (const r of estadoInicial.respostas) m[r.questao_id] = r.alternativa_id;
    return m;
  });

  // R6 · texto das discursivas (questao_id -> texto digitado), com autosave por debounce.
  const [textos, setTextos] = useState<Record<number, string>>(() => {
    const m: Record<number, string> = {};
    for (const r of estadoInicial.respostas) if (r.texto != null) m[r.questao_id] = r.texto;
    return m;
  });
  // textos ainda nao enviados ao servidor + o timer do debounce.
  const pendentes = useRef(new Map<number, string>());
  const timerTexto = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [indice, setIndice] = useState(0); // questao atual (0-based)
  const [colapsada, setColapsada] = useState(false);
  // R3 (item 19 · celular) · abaixo de md a lista de questoes vira gaveta sobreposta.
  // No desktop nada muda: ela continua fixa a direita, colapsavel pelo botao de menu.
  const [gavetaAberta, setGavetaAberta] = useState(false);
  const [modalSair, setModalSair] = useState(false);
  const [modalEntregar, setModalEntregar] = useState(false);
  const [entregando, setEntregando] = useState(false);
  const [statusSalvar, setStatusSalvar] = useState<StatusSalvamento>("ocioso");

  // termina_em vem do servidor (autoridade). tempo_restante inicia com o valor do servidor e
  // decrementa localmente; a cada resposta salva o servidor devolve o valor corrigido (drift).
  const terminaEmRef = useRef<number>(new Date(estadoInicial.termina_em).getTime());
  const [restante, setRestante] = useState(estadoInicial.tempo_restante_s);

  const questaoAtual = questoes[indice];
  // "respondida" depende do tipo: objetiva = alternativa marcada; discursiva = texto nao vazio.
  const respondida = useCallback(
    (q: Questao) =>
      q.tipo === "discursiva"
        ? (textos[q.id] ?? "").trim() !== ""
        : marcadas[q.id] != null,
    [marcadas, textos],
  );
  const respondidas = useMemo(
    () => questoes.filter((q) => respondida(q)).length,
    [questoes, respondida],
  );
  // item 7: Entregar so na ULTIMA questao e so habilita quando TODAS estao respondidas.
  const naUltimaQuestao = indice === questoes.length - 1;
  const todasRespondidas = respondidas === questoes.length;

  // ---------------------------------------------------------------------------
  // Entregar (manual, automatico e "sair e finalizar" usam o mesmo caminho).
  // Idempotente no servidor; apos entregar, mostra a tela de entregue.
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Autosave do texto das discursivas: grava o que esta pendente AGORA (debounce vencido,
  // blur do campo, troca de questao ou entrega). Sempre pelo PUT de respostas do contrato.
  // ---------------------------------------------------------------------------
  const descarregarTextos = useCallback(async () => {
    if (timerTexto.current) {
      clearTimeout(timerTexto.current);
      timerTexto.current = null;
    }
    const itens = Array.from(pendentes.current.entries());
    pendentes.current.clear();
    if (itens.length === 0) return;

    setStatusSalvar("salvando");
    try {
      for (const [questaoId, texto] of itens) {
        const resp = await fetch(`/api/tentativas/${tentativaId}/respostas`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ questao_id: questaoId, texto }),
        });
        if (tentativaEncerrada(resp.status)) {
          setEntregue(true);
          return;
        }
        if (!resp.ok) {
          setStatusSalvar("erro");
          return;
        }
      }
      setStatusSalvar("salvo");
    } catch {
      setStatusSalvar("erro");
    }
  }, [tentativaId]);

  const entregar = useCallback(async () => {
    if (entregando) return;
    setEntregando(true);
    try {
      // nada de perder o ultimo paragrafo digitado por causa do debounce.
      await descarregarTextos();
      await fetch(`/api/tentativas/${tentativaId}/entregar`, { method: "POST" });
    } catch {
      // mesmo com falha de rede, o servidor auto-entrega ao expirar; segue para a tela final.
    } finally {
      setEntregando(false);
      setEntregue(true);
      setModalEntregar(false);
      setModalSair(false);
    }
  }, [entregando, tentativaId, descarregarTextos]);

  // ---------------------------------------------------------------------------
  // Cronometro regressivo (client), corrigido pelo servidor. Ao zerar: auto-entrega.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (entregue) return;
    const tick = () => {
      const seg = Math.max(0, Math.ceil((terminaEmRef.current - Date.now()) / 1000));
      setRestante(seg);
      if (seg <= 0) {
        void entregar();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [entregue, entregar]);

  // aviso do navegador ao tentar fechar/atualizar durante a prova (integridade do tempo).
  useEffect(() => {
    if (entregue) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [entregue]);

  // ---------------------------------------------------------------------------
  // Autosave: marca (ou desmarca) uma alternativa e dispara PUT imediato.
  // Atualiza o estado otimista na hora; se o servidor recusar por tempo (410), entrega.
  // ---------------------------------------------------------------------------
  async function marcar(questaoId: number, alternativaId: number | null) {
    if (entregue || entregando) return;
    setMarcadas((prev) => ({ ...prev, [questaoId]: alternativaId }));
    setStatusSalvar("salvando");
    try {
      const resp = await fetch(`/api/tentativas/${tentativaId}/respostas`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questao_id: questaoId, alternativa_id: alternativaId }),
      });
      if (tentativaEncerrada(resp.status)) {
        // 410 tempo esgotado (auto-entrega) ou 409 ja entregue (a outra aba entregou):
        // a prova acabou, vai para a tela de entregue em vez de piscar "erro ao salvar".
        setEntregue(true);
        return;
      }
      if (!resp.ok) {
        setStatusSalvar("erro");
        return;
      }
      setStatusSalvar("salvo");
    } catch {
      setStatusSalvar("erro");
    }
  }

  // Digitacao na discursiva: atualiza a tela na hora e agenda o autosave (debounce).
  function escrever(questaoId: number, valor: string) {
    if (entregue || entregando) return;
    const texto = valor.slice(0, LIMITE_TEXTO);
    setTextos((prev) => ({ ...prev, [questaoId]: texto }));
    pendentes.current.set(questaoId, texto);
    setStatusSalvar("salvando");
    if (timerTexto.current) clearTimeout(timerTexto.current);
    timerTexto.current = setTimeout(() => {
      void descarregarTextos();
    }, ESPERA_AUTOSAVE_MS);
  }

  // Navegar entre questoes nunca deve deixar texto pendente para tras.
  // No celular, escolher uma questao tambem fecha a gaveta (senao ela cobre o enunciado).
  function irPara(novo: number) {
    void descarregarTextos();
    setIndice(novo);
    setGavetaAberta(false);
  }

  // ---------------------------------------------------------------------------
  // Tela de ENTREGUE (sem nota nem gabarito · resultado libera pos-prazo, Etapa 7).
  // ---------------------------------------------------------------------------
  if (entregue) {
    return (
      <div className="h-screen flex flex-col items-center justify-center bg-uea-bg px-8 text-center">
        <div className="mb-4 flex justify-center">
          <span className="w-16 h-16 rounded-full bg-uea-leaf/15 text-uea-leaf flex items-center justify-center">
            <Icone nome="check" size={32} />
          </span>
        </div>
        <h1 className="text-2xl font-bold mb-2">Prova entregue</h1>
        <p className="text-uea-muted max-w-md mb-6">
          Sua prova foi entregue. O resultado e o gabarito ficam disponíveis após o prazo da prova.
        </p>
        <Botao
          onClick={() => {
            router.push("/aluno");
            router.refresh();
          }}
        >
          Voltar
        </Botao>
      </div>
    );
  }

  // tempo baixo (<= 60s): destaca o cronometro em ambar.
  const tempoBaixo = restante <= 60;

  return (
    <div className="h-screen flex overflow-hidden">
      {/* celular · fundo escurecido que fecha a gaveta de questoes ao toque */}
      {gavetaAberta ? (
        <button
          type="button"
          aria-label="Fechar lista de questões"
          onClick={() => setGavetaAberta(false)}
          className="md:hidden fixed inset-0 z-30 bg-black/50"
        />
      ) : null}

      {/* Sidebar colapsavel A DIREITA com a lista de questoes (item 6: movida da esquerda).
          Celular (< md): mesma lista, mas como GAVETA sobreposta, fora do fluxo, para o
          enunciado e as alternativas ficarem com a largura toda da tela. */}
      <aside
        className={cx(
          "order-2 bg-uea-dark text-white flex flex-col shrink-0 overflow-hidden border-l border-white/10",
          "fixed inset-y-0 right-0 z-40 w-64 transition-transform md:static md:z-auto md:transition-all",
          gavetaAberta ? "translate-x-0" : "translate-x-full md:translate-x-0",
          colapsada ? "md:w-16" : "md:w-56",
        )}
      >
        <div className="flex items-center justify-between px-3 py-3.5 border-b border-white/10 shrink-0">
          {!colapsada ? <span className="font-bold text-sm tracking-wide">QUESTÕES</span> : null}
          <button
            type="button"
            aria-label="Fechar lista de questões"
            onClick={() => setGavetaAberta(false)}
            className="md:hidden w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-xl leading-none"
          >
            <span aria-hidden="true">&times;</span>
          </button>
          <button
            type="button"
            aria-label={colapsada ? "Expandir lista" : "Colapsar lista"}
            onClick={() => setColapsada((v) => !v)}
            className="hidden md:flex w-8 h-8 rounded-lg hover:bg-white/10 items-center justify-center"
          >
            <Icone nome="menu" size={18} />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto py-2">
          {questoes.map((q, i) => {
            const marcada = respondida(q);
            const atual = i === indice;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => irPara(i)}
                aria-current={atual ? "true" : undefined}
                className={cx(
                  "w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left",
                  atual ? "bg-white/10 border-l-2 border-uea-lime" : "border-l-2 border-transparent hover:bg-white/5",
                )}
              >
                <span
                  className={cx(
                    "w-5 h-5 rounded-full flex items-center justify-center shrink-0",
                    marcada ? "bg-uea-leaf text-white" : "border border-white/40 text-transparent",
                  )}
                >
                  {marcada ? <Icone nome="check" size={12} /> : null}
                </span>
                {!colapsada ? (
                  <span className={cx("tabular-nums", atual ? "font-semibold" : "text-white/80")}>
                    Questão {q.ordem}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Coluna principal: topbar escura + corpo claro (order-1 = fica a ESQUERDA da sidebar) */}
      <div className="order-1 flex-1 flex flex-col overflow-hidden bg-uea-bg">
        <div className="bg-uea-dark text-white shrink-0">
          <div className="w-full px-3 md:px-8 py-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setModalSair(true)}
              aria-label="Voltar"
              className="w-9 h-9 shrink-0 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
            >
              <span aria-hidden="true">&#8592;</span>
            </button>
            <div className="text-center min-w-0">
              <div className="text-sm text-white/80 flex items-center justify-center gap-2 min-w-0">
                <span className="truncate">{prova.titulo}</span>
                <EstadoSalvamento status={statusSalvar} />
              </div>
              <div
                className={cx(
                  "text-2xl md:text-3xl font-bold tabular-nums leading-tight",
                  tempoBaixo ? "text-amber-300" : "text-white",
                )}
                aria-live="polite"
                aria-label="Tempo restante"
              >
                {formatarTempo(restante)}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {naUltimaQuestao ? (
                <button
                  type="button"
                  onClick={() => setModalEntregar(true)}
                  disabled={!todasRespondidas}
                  title={todasRespondidas ? undefined : "responda todas as questões"}
                  aria-label="Entregar"
                  className="rounded-full bg-uea-lime text-uea-dark font-semibold px-4 md:px-5 py-2 hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Entregar
                </button>
              ) : (
                // fora da ultima questao, o botao Entregar nao aparece. No desktop fica um
                // espaco reservado (largura ~ do botao) para nao deslocar o cronometro central.
                <div className="hidden md:block w-[7.5rem]" aria-hidden="true" />
              )}
              {/* celular · abre a gaveta com a lista de questoes */}
              <button
                type="button"
                onClick={() => setGavetaAberta(true)}
                aria-label="Abrir lista de questões"
                aria-expanded={gavetaAberta}
                className="md:hidden w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center"
              >
                <Icone nome="menu" size={18} />
              </button>
            </div>
          </div>
        </div>

        <main className="flex-1 overflow-y-auto px-4 md:px-8 py-6 md:py-8">
          <div className="text-[11px] font-semibold text-uea-leaf uppercase tracking-wide mb-2">
            Questão {questaoAtual.ordem} de {prova.total_questoes}
          </div>
          <p className="text-lg mb-5 max-w-3xl">{questaoAtual.enunciado}</p>

          {/* R6 · imagem do enunciado (servida com autorizacao pela API, nunca por URL publica) */}
          {questaoAtual.tem_imagem ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/questoes/${questaoAtual.id}/imagem`}
              alt="Imagem da questão"
              className="mb-5 w-auto max-w-full max-h-96 object-contain rounded-xl border border-uea-border bg-white"
            />
          ) : null}

          {questaoAtual.tipo === "discursiva" ? (
            <div className="max-w-3xl">
              <label
                htmlFor={`resposta-${questaoAtual.id}`}
                className="block text-sm font-medium mb-1"
              >
                Sua resposta
              </label>
              <textarea
                id={`resposta-${questaoAtual.id}`}
                aria-label="Sua resposta"
                rows={10}
                maxLength={LIMITE_TEXTO}
                placeholder="Escreva sua resposta"
                value={textos[questaoAtual.id] ?? ""}
                onChange={(e) => escrever(questaoAtual.id, e.target.value)}
                onBlur={() => void descarregarTextos()}
                className="w-full px-4 py-3 rounded-lg border border-uea-border bg-white resize-y focus:outline-none focus:border-uea-leaf"
              />
              <div className="mt-1 text-xs text-uea-muted tabular-nums" aria-live="polite">
                {(textos[questaoAtual.id] ?? "").length} de {LIMITE_TEXTO} caracteres
              </div>
            </div>
          ) : (
          <div className="space-y-3 max-w-3xl">
            {questaoAtual.alternativas.map((alt) => {
              const marcada = marcadas[questaoAtual.id] === alt.id;
              return (
                <label
                  key={alt.id}
                  className={cx(
                    "flex items-start gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors",
                    marcada
                      ? "border-uea-leaf bg-uea-leaf/10"
                      : "border-uea-border bg-white hover:border-uea-leaf/50",
                  )}
                >
                  <input
                    type="radio"
                    name={`questao-${questaoAtual.id}`}
                    className="mt-1 accent-uea-leaf"
                    checked={marcada}
                    onChange={() => marcar(questaoAtual.id, alt.id)}
                  />
                  <span className="font-semibold text-uea-muted w-5 shrink-0">
                    {LETRAS[alt.ordem - 1]}
                  </span>
                  <span className="flex-1 text-uea-text">{alt.texto}</span>
                </label>
              );
            })}
          </div>
          )}

          <div className="flex items-center justify-between gap-3 flex-wrap mt-8 max-w-3xl">
            <button
              type="button"
              onClick={() => irPara(Math.max(0, indice - 1))}
              disabled={indice === 0}
              className="rounded-full border border-uea-border text-uea-muted px-4 py-2 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white"
            >
              &#8592; Anterior
            </button>
            {questaoAtual.tipo !== "discursiva" && marcadas[questaoAtual.id] != null ? (
              <button
                type="button"
                onClick={() => marcar(questaoAtual.id, null)}
                // celular: os tres controles nao cabem numa linha de 390px (na ultima questao
                // sao Anterior + Limpar + Entregar). Este vai para a linha de baixo; no
                // desktop segue no meio, entre Anterior e Proxima/Entregar.
                className="text-sm text-uea-muted hover:text-uea-text underline basis-full order-3 md:basis-auto md:order-none"
              >
                Limpar resposta
              </button>
            ) : null}
            {naUltimaQuestao ? (
              <button
                type="button"
                onClick={() => setModalEntregar(true)}
                disabled={!todasRespondidas}
                title={todasRespondidas ? undefined : "responda todas as questões"}
                className="rounded-full bg-uea-lime text-uea-dark font-semibold px-5 py-2 disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90"
              >
                Entregar
              </button>
            ) : (
              <button
                type="button"
                onClick={() => irPara(Math.min(questoes.length - 1, indice + 1))}
                className="rounded-full bg-uea-dark text-white font-semibold px-5 py-2 hover:opacity-90"
              >
                Próxima &#8594;
              </button>
            )}
          </div>
          {/* dica quando na ultima questao mas ainda falta responder alguma */}
          {naUltimaQuestao && !todasRespondidas ? (
            <p className="mt-3 text-sm text-uea-muted max-w-3xl" role="status">
              Responda todas as questões para liberar a entrega ({respondidas} de{" "}
              {questoes.length} respondidas).
            </p>
          ) : null}
        </main>
      </div>

      {/* Modal sair = destrutivo: sair finaliza e entrega como esta */}
      <Modal
        aberto={modalSair}
        onFechar={() => setModalSair(false)}
        titulo="Sair da prova?"
        acoes={
          <>
            <Botao variante="outline" className="text-sm px-4 py-2" onClick={() => setModalSair(false)} disabled={entregando}>
              Continuar na prova
            </Botao>
            <Botao variante="destrutivo" className="text-sm px-4 py-2" onClick={entregar} disabled={entregando}>
              {entregando ? "Entregando..." : "Sair e finalizar"}
            </Botao>
          </>
        }
      >
        <p className="text-uea-muted">
          Se você sair agora, a prova será <b>finalizada e entregue como está</b>. Essa ação não
          pode ser desfeita.
        </p>
      </Modal>

      {/* Modal entregar: mostra quantas respondeu */}
      <Modal
        aberto={modalEntregar}
        onFechar={() => setModalEntregar(false)}
        titulo="Entregar prova?"
        acoes={
          <>
            <Botao variante="outline" className="text-sm px-4 py-2" onClick={() => setModalEntregar(false)} disabled={entregando}>
              Revisar
            </Botao>
            <Botao className="text-sm px-4 py-2" onClick={entregar} disabled={entregando}>
              {entregando ? "Entregando..." : "Entregar"}
            </Botao>
          </>
        }
      >
        <p className="text-uea-muted">
          Você respondeu <b>{respondidas}</b> de {prova.total_questoes} questões. Depois de entregar
          não dá pra voltar. O resultado e o gabarito liberam após o prazo.
        </p>
      </Modal>
    </div>
  );
}

// Estado discreto de autosave na topbar (salvando.../salvo/erro).
function EstadoSalvamento({ status }: { status: StatusSalvamento }) {
  if (status === "ocioso") return null;
  const texto =
    status === "salvando" ? "salvando..." : status === "salvo" ? "salvo" : "erro ao salvar";
  const cor = status === "erro" ? "text-amber-300" : "text-white/60";
  return (
    <span className={cx("text-xs", cor)} aria-live="polite">
      · {texto}
    </span>
  );
}
