"use client";
// Modal "Criar prova" (professor) · reproduz o modal do prototipo (index.html):
// titulo, prazo (data+hora), tempo (duracao em min), dropdown "Adicionar assunto..." que forma
// uma NUVEM de chips removiveis (um chip por assunto, com quantidade editavel), total de
// questoes = soma das quantidades. Ao gerar, chama POST /api/provas e navega para o preview.
// Reusa o core: Modal, Botao, Campo (Label/Input/Select), Icone. Zero emoji, sem travessao.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { Botao } from "@/components/ui/Botao";
import { Label, Input, Select } from "@/components/ui/Campo";
import { Icone } from "@/components/ui/Icone";

type Assunto = { id: number; nome: string; qtd_questoes: number };
type ChipAssunto = { assunto_id: number; nome: string; quantidade: number };

// disponivel_por_assunto no erro 422 vem indexado pelo id do assunto.
type ErroDisponibilidade = { erro: string; disponivel_por_assunto?: Record<string, number> };

export function ModalCriarProva({
  aberto,
  onFechar,
  turmaId,
  cursoId,
}: {
  aberto: boolean;
  onFechar: () => void;
  turmaId: number;
  cursoId: number;
}) {
  const router = useRouter();

  const [assuntosDisponiveis, setAssuntosDisponiveis] = useState<Assunto[]>([]);
  const [titulo, setTitulo] = useState("");
  const [prazo, setPrazo] = useState(""); // datetime-local (data + hora)
  const [duracao, setDuracao] = useState("");
  const [chips, setChips] = useState<ChipAssunto[]>([]);
  const [selecionado, setSelecionado] = useState("");
  // R6 · com o toggle desligado o sorteio considera SO multipla escolha (default ligado).
  const [incluirDiscursivas, setIncluirDiscursivas] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // carrega os assuntos do curso da turma quando o modal abre
  useEffect(() => {
    if (!aberto) return;
    // reseta o formulario a cada abertura
    setTitulo("");
    setPrazo("");
    setDuracao("");
    setChips([]);
    setSelecionado("");
    setIncluirDiscursivas(true);
    setErro(null);
    let ativo = true;
    (async () => {
      const resp = await fetch(`/api/assuntos?curso_id=${cursoId}`, { cache: "no-store" });
      if (resp.ok && ativo) {
        setAssuntosDisponiveis((await resp.json()) as Assunto[]);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [aberto, cursoId]);

  // assuntos ainda nao adicionados como chip (o dropdown so oferece o que falta)
  const idsNaNuvem = new Set(chips.map((c) => c.assunto_id));
  const opcoesRestantes = assuntosDisponiveis.filter((a) => !idsNaNuvem.has(a.id));

  const totalQuestoes = chips.reduce((acc, c) => acc + (c.quantidade || 0), 0);

  function adicionarChip(assuntoIdStr: string) {
    const assuntoId = Number(assuntoIdStr);
    const assunto = assuntosDisponiveis.find((a) => a.id === assuntoId);
    if (!assunto || idsNaNuvem.has(assuntoId)) return;
    setChips((atual) => [...atual, { assunto_id: assunto.id, nome: assunto.nome, quantidade: 1 }]);
    setSelecionado("");
    setErro(null);
  }

  function removerChip(assuntoId: number) {
    setChips((atual) => atual.filter((c) => c.assunto_id !== assuntoId));
    setErro(null);
  }

  function alterarQuantidade(assuntoId: number, valor: string) {
    const n = Number(valor);
    setChips((atual) =>
      atual.map((c) =>
        c.assunto_id === assuntoId ? { ...c, quantidade: Number.isNaN(n) ? 0 : n } : c,
      ),
    );
    setErro(null);
  }

  const podeGerar =
    Boolean(titulo.trim()) &&
    Boolean(prazo) &&
    Number(duracao) > 0 &&
    chips.length > 0 &&
    chips.every((c) => c.quantidade > 0) &&
    !enviando;

  async function gerar(e: React.FormEvent) {
    e.preventDefault();
    if (!podeGerar) return;
    setEnviando(true);
    setErro(null);
    try {
      const resp = await fetch("/api/provas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          turma_id: turmaId,
          titulo: titulo.trim(),
          // datetime-local nao tem timezone; converte para ISO com o fuso local
          prazo: new Date(prazo).toISOString(),
          duracao_min: Number(duracao),
          total_questoes: totalQuestoes,
          permitir_repetidas: false,
          incluir_discursivas: incluirDiscursivas,
          assuntos: chips.map((c) => ({ assunto_id: c.assunto_id, quantidade: c.quantidade })),
        }),
      });
      const dados = (await resp.json()) as ErroDisponibilidade & { id?: number };
      if (!resp.ok) {
        // 422 traz disponivel_por_assunto: mostra o que falta por assunto
        if (dados.disponivel_por_assunto) {
          const detalhe = chips
            .map((c) => {
              const disp = dados.disponivel_por_assunto?.[String(c.assunto_id)];
              return disp !== undefined ? `${c.nome}: ${disp} disponível(is)` : null;
            })
            .filter(Boolean)
            .join(" · ");
          setErro(detalhe ? `${dados.erro} (${detalhe})` : dados.erro);
        } else {
          setErro(dados.erro ?? "Não foi possível gerar a prova");
        }
        return;
      }
      // sucesso: navega para o preview da prova gerada
      onFechar();
      router.push(`/professor/turmas/${turmaId}/provas/${dados.id}`);
    } catch {
      setErro("Falha de conexão ao gerar a prova");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      aberto={aberto}
      onFechar={onFechar}
      titulo="Criar prova"
      largura="max-w-3xl"
      acoes={
        <>
          <Botao variante="outline" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-criar-prova" disabled={!podeGerar}>
            {enviando ? "Gerando..." : "Gerar prova"}
          </Botao>
        </>
      }
    >
      <form id="form-criar-prova" onSubmit={gerar}>
        <p className="text-uea-muted mb-6">
          Defina título, prazo e tempo, e monte a nuvem de assuntos. O sistema sorteia as questões
          do banco.
        </p>

        <div className="mb-5">
          <Label htmlFor="prova-titulo">Título</Label>
          <Input
            id="prova-titulo"
            placeholder="ex: Prova 1 - Estruturas e POO"
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-5 mb-5">
          <div>
            <Label htmlFor="prova-prazo">Prazo (data e hora)</Label>
            <Input
              id="prova-prazo"
              type="datetime-local"
              value={prazo}
              onChange={(e) => setPrazo(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="prova-duracao">Tempo (min)</Label>
            <Input
              id="prova-duracao"
              type="number"
              min={1}
              placeholder="ex: 60"
              value={duracao}
              onChange={(e) => setDuracao(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="mb-3">
          <Label htmlFor="prova-add-assunto">Assuntos</Label>
          <Select
            id="prova-add-assunto"
            aria-label="Adicionar assunto"
            value={selecionado}
            onChange={(e) => adicionarChip(e.target.value)}
            disabled={opcoesRestantes.length === 0}
          >
            <option value="">
              {opcoesRestantes.length === 0
                ? "Todos os assuntos adicionados"
                : "Adicionar assunto..."}
            </option>
            {opcoesRestantes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome} ({a.qtd_questoes})
              </option>
            ))}
          </Select>
        </div>

        {/* nuvem de chips removiveis, um por assunto, com quantidade editavel */}
        {chips.length === 0 ? (
          <p className="text-sm text-uea-muted mb-3">
            Nenhum assunto ainda. Use o seletor acima para montar a nuvem.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2 mb-3" aria-label="Nuvem de assuntos">
            {chips.map((c) => (
              <div
                key={c.assunto_id}
                className="inline-flex items-center gap-2 bg-uea-bg border border-uea-border rounded-full pl-3 pr-1.5 py-1"
              >
                <span className="text-sm text-uea-text">{c.nome}</span>
                <input
                  type="number"
                  min={1}
                  aria-label={`Quantidade de ${c.nome}`}
                  value={c.quantidade}
                  onChange={(e) => alterarQuantidade(c.assunto_id, e.target.value)}
                  className="w-12 px-1.5 py-0.5 text-sm text-center rounded border border-uea-border bg-white focus:outline-none focus:border-uea-leaf"
                />
                <button
                  type="button"
                  aria-label={`Remover ${c.nome}`}
                  onClick={() => removerChip(c.assunto_id)}
                  className="w-5 h-5 rounded-full text-uea-muted hover:bg-uea-border/40 flex items-center justify-center"
                >
                  <Icone nome="x" size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* R6 · tipos de questao no sorteio. Desligado = prova so de múltipla escolha. */}
        <label className="flex items-start gap-2.5 text-sm border-t border-uea-border pt-4 mt-2 cursor-pointer">
          <input
            type="checkbox"
            className="mt-0.5 accent-uea-leaf"
            aria-label="Incluir questões discursivas"
            checked={incluirDiscursivas}
            onChange={(e) => setIncluirDiscursivas(e.target.checked)}
          />
          <span>
            <span className="font-medium text-uea-text">Incluir questões discursivas</span>
            <span className="block text-uea-muted">
              Desligado, o sorteio usa só questões de múltipla escolha. Discursivas exigem
              correção manual depois da entrega.
            </span>
          </span>
        </label>

        <div className="flex items-center justify-between text-sm border-t border-uea-border pt-4 mt-4">
          <span className="text-uea-muted">Total de questões</span>
          <span className="font-semibold text-uea-text tabular-nums" aria-label="Total de questões">
            {totalQuestoes}
          </span>
        </div>

        {erro ? (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erro}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
