"use client";
// Banco de questoes (professor) · tela transversal as turmas, fora da turma (app shell com
// sidebar). Consome o CRUD do contrato v1.4 mais o que a v1.8 (R6) acrescentou:
// POST /api/questoes (criar manualmente, multipla escolha OU discursiva) e
// POST/DELETE /api/questoes/:id/imagem (anexar, trocar e remover a imagem do enunciado).
// Fluxo: lista > clicar num item abre o detalhe (alternativas, correta com check verde e
// justificativas; na discursiva, a resposta esperada) > Editar abre o formulario completo no
// mesmo modal > Excluir abre o modal destrutivo. Questao ja usada em prova tem os dois botoes
// desabilitados, com o aviso do porque (o historico das provas aplicadas nao pode mudar); o
// servidor devolve 409 de todo jeito, e o erro do servidor aparece na mesma faixa de aviso.
// O import por CSV segue criando SO multipla escolha: discursiva nasce por este formulario.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Botao } from "@/components/ui/Botao";
import { Cartao } from "@/components/ui/Cartao";
import { Input, Label, Select, TextArea } from "@/components/ui/Campo";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { Icone } from "@/components/ui/Icone";
import { Modal } from "@/components/ui/Modal";
import { cx } from "@/lib/utils";

type Assunto = { id: number; nome: string; qtd_questoes: number };
type TipoQuestao = "multipla_escolha" | "discursiva";

type QuestaoLista = {
  id: number;
  enunciado: string;
  assunto: string;
  fonte: string | null;
  usada_em_provas: number;
  tipo: TipoQuestao;
  tem_imagem: boolean;
};

type ListaQuestoes = {
  questoes: QuestaoLista[];
  total: number;
  pagina: number;
  paginas: number;
  por_pagina: number;
};

type AlternativaDetalhe = {
  id: number;
  ordem: number;
  texto: string;
  correta: boolean;
  justificativa: string;
};

type QuestaoDetalhe = {
  id: number;
  enunciado: string;
  assunto_id: number;
  assunto: string;
  fonte: string | null;
  usada_em_provas: number;
  tipo: TipoQuestao;
  tem_imagem: boolean;
  resposta_esperada: string | null;
  alternativas: AlternativaDetalhe[];
};

const LETRAS = ["A", "B", "C", "D"];
const LIMITE_IMAGEM_MB = 2;

const ROTULO_TIPO: Record<TipoQuestao, string> = {
  multipla_escolha: "Múltipla escolha",
  discursiva: "Discursiva",
};

type Rascunho = {
  tipo: TipoQuestao;
  assunto_id: string;
  enunciado: string;
  fonte: string;
  resposta_esperada: string;
  correta: number;
  alternativas: { ordem: number; texto: string; justificativa: string }[];
};

const ALTERNATIVAS_VAZIAS = [1, 2, 3, 4].map((ordem) => ({
  ordem,
  texto: "",
  justificativa: "",
}));

function rascunhoNovo(assuntoIdPadrao: string): Rascunho {
  return {
    tipo: "multipla_escolha",
    assunto_id: assuntoIdPadrao,
    enunciado: "",
    fonte: "",
    resposta_esperada: "",
    correta: 1,
    alternativas: ALTERNATIVAS_VAZIAS.map((a) => ({ ...a })),
  };
}

function rascunhoDe(q: QuestaoDetalhe): Rascunho {
  // garante sempre 4 linhas de alternativa (ordens 1-4), mesmo que o banco tenha menos
  const porOrdem = new Map(q.alternativas.map((a) => [a.ordem, a]));
  return {
    tipo: q.tipo,
    assunto_id: String(q.assunto_id),
    enunciado: q.enunciado,
    fonte: q.fonte ?? "",
    resposta_esperada: q.resposta_esperada ?? "",
    correta: q.alternativas.find((a) => a.correta)?.ordem ?? 1,
    alternativas: [1, 2, 3, 4].map((ordem) => ({
      ordem,
      texto: porOrdem.get(ordem)?.texto ?? "",
      justificativa: porOrdem.get(ordem)?.justificativa ?? "",
    })),
  };
}

// Corpo JSON de criar/editar, montado a partir do rascunho conforme o tipo.
function corpoDaQuestao(r: Rascunho, comTipo: boolean): Record<string, unknown> {
  const base = {
    ...(comTipo ? { tipo: r.tipo } : {}),
    assunto_id: Number(r.assunto_id),
    enunciado: r.enunciado,
    fonte: r.fonte,
  };
  if (r.tipo === "discursiva") {
    return { ...base, resposta_esperada: r.resposta_esperada };
  }
  return { ...base, correta: r.correta, alternativas: r.alternativas };
}

function rotuloUso(n: number): string {
  return n === 1 ? "usada em 1 prova" : `usada em ${n} provas`;
}

// Faixa amarela de aviso (questao travada por uso em prova, ou erro 409 do servidor).
function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="text-sm text-[#92400E] bg-[#FEF3C7] border border-[#FCD34D] rounded-lg px-4 py-3"
    >
      {children}
    </div>
  );
}

export function BancoQuestoes({
  assuntos,
  hrefImportar,
}: {
  assuntos: Assunto[];
  hrefImportar: string;
}) {
  const [assuntoId, setAssuntoId] = useState("");
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [pagina, setPagina] = useState(1);

  const [lista, setLista] = useState<ListaQuestoes | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erroLista, setErroLista] = useState<string | null>(null);

  const [detalhe, setDetalhe] = useState<QuestaoDetalhe | null>(null);
  const [carregandoDetalhe, setCarregandoDetalhe] = useState(false);
  const [modo, setModo] = useState<"ver" | "editar">("ver");
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  // R5 · clone da questao travada por uso em prova ("Criar nova versao").
  const [versionando, setVersionando] = useState(false);

  // R6 · criacao manual de questao (o modal proprio, separado do detalhe).
  const [criando, setCriando] = useState(false);
  const [rascunhoCriar, setRascunhoCriar] = useState<Rascunho | null>(null);
  const [erroCriar, setErroCriar] = useState<string | null>(null);

  // R6 · imagem do enunciado. versaoImagem quebra o cache do <img> quando a imagem troca.
  const [versaoImagem, setVersaoImagem] = useState(0);
  const [enviandoImagem, setEnviandoImagem] = useState(false);
  const inputImagem = useRef<HTMLInputElement>(null);

  // debounce da busca: so aplica depois de 350ms sem digitacao (evita 1 request por tecla)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setBuscaAplicada(busca.trim());
      setPagina(1);
    }, 350);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [busca]);

  const carregarLista = useCallback(async () => {
    setCarregando(true);
    setErroLista(null);
    try {
      const params = new URLSearchParams();
      if (assuntoId) params.set("assunto_id", assuntoId);
      if (buscaAplicada) params.set("busca", buscaAplicada);
      params.set("pagina", String(pagina));
      const resp = await fetch(`/api/questoes?${params.toString()}`, { cache: "no-store" });
      const dados = await resp.json();
      if (!resp.ok) {
        setErroLista(dados?.erro ?? "Não foi possível carregar as questões");
        setLista(null);
        return;
      }
      setLista(dados as ListaQuestoes);
    } catch {
      setErroLista("Falha de conexão ao carregar as questões");
      setLista(null);
    } finally {
      setCarregando(false);
    }
  }, [assuntoId, buscaAplicada, pagina]);

  useEffect(() => {
    void carregarLista();
  }, [carregarLista]);

  async function abrirDetalhe(id: number) {
    setCarregandoDetalhe(true);
    setModo("ver");
    setErroAcao(null);
    setDetalhe(null);
    try {
      const resp = await fetch(`/api/questoes/${id}`, { cache: "no-store" });
      const dados = await resp.json();
      if (!resp.ok) {
        setErroLista(dados?.erro ?? "Não foi possível abrir a questão");
        return;
      }
      setDetalhe(dados as QuestaoDetalhe);
    } catch {
      setErroLista("Falha de conexão ao abrir a questão");
    } finally {
      setCarregandoDetalhe(false);
    }
  }

  function fecharDetalhe() {
    setDetalhe(null);
    setModo("ver");
    setRascunho(null);
    setErroAcao(null);
    setConfirmarExclusao(false);
  }

  function iniciarEdicao() {
    if (!detalhe) return;
    setRascunho(rascunhoDe(detalhe));
    setErroAcao(null);
    setModo("editar");
  }

  function abrirCriacao() {
    setRascunhoCriar(rascunhoNovo(assuntoId || String(assuntos[0]?.id ?? "")));
    setErroCriar(null);
    setCriando(true);
  }

  async function criar() {
    if (!rascunhoCriar) return;
    setSalvando(true);
    setErroCriar(null);
    try {
      const resp = await fetch("/api/questoes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpoDaQuestao(rascunhoCriar, true)),
      });
      const dados = await resp.json();
      if (!resp.ok) {
        setErroCriar(dados?.erro ?? "Não foi possível criar a questão");
        return;
      }
      setCriando(false);
      setRascunhoCriar(null);
      await carregarLista();
      // abre o detalhe da questao recem-criada (caminho natural para anexar a imagem).
      setDetalhe(dados as QuestaoDetalhe);
      setModo("ver");
    } catch {
      setErroCriar("Falha de conexão ao criar a questão");
    } finally {
      setSalvando(false);
    }
  }

  async function salvarEdicao() {
    if (!detalhe || !rascunho) return;
    setSalvando(true);
    setErroAcao(null);
    try {
      const resp = await fetch(`/api/questoes/${detalhe.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpoDaQuestao(rascunho, false)),
      });
      const dados = await resp.json();
      if (!resp.ok) {
        setErroAcao(dados?.erro ?? "Não foi possível salvar a questão");
        return;
      }
      setDetalhe(dados as QuestaoDetalhe);
      setModo("ver");
      setRascunho(null);
      await carregarLista();
    } catch {
      setErroAcao("Falha de conexão ao salvar a questão");
    } finally {
      setSalvando(false);
    }
  }

  // R5 · "Criar nova versao": clona a questao travada numa questao nova e ja abre em edicao.
  // O detalhe passa a ser o da COPIA (id novo, zero usos), entao o formulario de edicao abre
  // destravado e a original continua intacta no historico das provas.
  async function criarVersao() {
    if (!detalhe) return;
    setVersionando(true);
    setErroAcao(null);
    try {
      const resp = await fetch(`/api/questoes/${detalhe.id}/versao`, { method: "POST" });
      const dados = await resp.json();
      if (!resp.ok) {
        setErroAcao(dados?.erro ?? "Não foi possível criar a nova versão");
        return;
      }
      const nova = dados as QuestaoDetalhe;
      await carregarLista();
      setDetalhe(nova);
      setRascunho(rascunhoDe(nova));
      setModo("editar");
    } catch {
      setErroAcao("Falha de conexão ao criar a nova versão");
    } finally {
      setVersionando(false);
    }
  }

  async function excluir() {
    if (!detalhe) return;
    setExcluindo(true);
    setErroAcao(null);
    try {
      const resp = await fetch(`/api/questoes/${detalhe.id}`, { method: "DELETE" });
      if (!resp.ok) {
        const dados = await resp.json().catch(() => ({}));
        setErroAcao(dados?.erro ?? "Não foi possível excluir a questão");
        setConfirmarExclusao(false);
        return;
      }
      setConfirmarExclusao(false);
      fecharDetalhe();
      await carregarLista();
    } catch {
      setErroAcao("Falha de conexão ao excluir a questão");
      setConfirmarExclusao(false);
    } finally {
      setExcluindo(false);
    }
  }

  // R6 · anexar ou trocar a imagem do enunciado (multipart; o servidor valida magic bytes).
  async function enviarImagem(arquivo: File | null) {
    if (!detalhe || !arquivo) return;
    setEnviandoImagem(true);
    setErroAcao(null);
    try {
      const form = new FormData();
      form.append("arquivo", arquivo);
      const resp = await fetch(`/api/questoes/${detalhe.id}/imagem`, {
        method: "POST",
        body: form,
      });
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErroAcao(dados?.erro ?? "Não foi possível enviar a imagem");
        return;
      }
      setDetalhe(dados as QuestaoDetalhe);
      setVersaoImagem((v) => v + 1);
      await carregarLista();
    } catch {
      setErroAcao("Falha de conexão ao enviar a imagem");
    } finally {
      setEnviandoImagem(false);
      if (inputImagem.current) inputImagem.current.value = "";
    }
  }

  async function removerImagem() {
    if (!detalhe) return;
    setEnviandoImagem(true);
    setErroAcao(null);
    try {
      const resp = await fetch(`/api/questoes/${detalhe.id}/imagem`, { method: "DELETE" });
      const dados = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setErroAcao(dados?.erro ?? "Não foi possível remover a imagem");
        return;
      }
      setDetalhe(dados as QuestaoDetalhe);
      setVersaoImagem((v) => v + 1);
      await carregarLista();
    } catch {
      setErroAcao("Falha de conexão ao remover a imagem");
    } finally {
      setEnviandoImagem(false);
    }
  }

  const travada = (detalhe?.usada_em_provas ?? 0) > 0;
  const podeCriar =
    rascunhoCriar !== null &&
    rascunhoCriar.assunto_id !== "" &&
    rascunhoCriar.enunciado.trim() !== "" &&
    (rascunhoCriar.tipo === "discursiva"
      ? rascunhoCriar.resposta_esperada.trim() !== ""
      : rascunhoCriar.alternativas.every(
          (a) => a.texto.trim() !== "" && a.justificativa.trim() !== "",
        ));

  return (
    <div className="w-full">
      {/* filtros + atalhos de criacao e importacao */}
      <div className="flex flex-wrap items-end gap-3 mb-5">
        <div className="w-full sm:w-64">
          <Label htmlFor="filtro-assunto">Assunto</Label>
          <Select
            id="filtro-assunto"
            aria-label="Filtrar por assunto"
            value={assuntoId}
            onChange={(e) => {
              setAssuntoId(e.target.value);
              setPagina(1);
            }}
          >
            <option value="">Todos os assuntos</option>
            {assuntos.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome} ({a.qtd_questoes})
              </option>
            ))}
          </Select>
        </div>

        <div className="flex-1 min-w-[220px]">
          <Label htmlFor="filtro-busca">Buscar</Label>
          <Input
            id="filtro-busca"
            aria-label="Buscar no enunciado"
            placeholder="Buscar no enunciado"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>

        <Botao
          className="inline-flex items-center gap-2"
          onClick={abrirCriacao}
          disabled={assuntos.length === 0}
          title={
            assuntos.length === 0
              ? "Crie uma turma para ter assuntos disponíveis"
              : undefined
          }
        >
          Nova questão
        </Botao>

        <Link
          href={hrefImportar}
          className="rounded-xl border border-uea-border text-uea-text px-5 py-3 font-semibold hover:bg-uea-bg inline-flex items-center gap-2"
        >
          <Icone nome="upload" size={16} />
          Importar CSV
        </Link>
      </div>

      {erroLista ? (
        <div
          role="alert"
          className="mb-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-3"
        >
          {erroLista}
        </div>
      ) : null}

      {carregando ? (
        <p className="text-uea-muted">Carregando questões...</p>
      ) : !lista || lista.total === 0 ? (
        <Cartao className="text-center py-20">
          <div className="mb-3 flex justify-center text-uea-muted">
            <Icone nome="database" size={46} />
          </div>
          <p className="font-semibold text-lg">Nenhuma questão encontrada</p>
          <p className="text-uea-muted mt-1">
            Ajuste o filtro, crie uma questão nova ou importe questões por planilha CSV.
          </p>
        </Cartao>
      ) : (
        <>
          <p className="text-sm text-uea-muted mb-3" role="status">
            {lista.total === 1 ? "1 questão" : `${lista.total} questões`}
          </p>

          <ul className="w-full space-y-3">
            {lista.questoes.map((q) => (
              <li key={q.id}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-label={`Abrir questão ${q.id}`}
                  onClick={() => void abrirDetalhe(q.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      void abrirDetalhe(q.id);
                    }
                  }}
                  className="w-full bg-white border border-uea-border rounded-2xl p-5 hover:shadow-md transition cursor-pointer"
                >
                  <p className="font-medium text-uea-text">{q.enunciado}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-block bg-uea-bg border border-uea-border text-uea-text px-2 py-0.5 rounded-full">
                      {q.assunto}
                    </span>
                    <span className="inline-block bg-uea-bg border border-uea-border text-uea-muted px-2 py-0.5 rounded-full">
                      {ROTULO_TIPO[q.tipo]}
                    </span>
                    {q.tem_imagem ? (
                      <span className="inline-block bg-uea-bg border border-uea-border text-uea-muted px-2 py-0.5 rounded-full">
                        Com imagem
                      </span>
                    ) : null}
                    <span className="text-uea-muted">
                      {q.fonte ? `Fonte: ${q.fonte}` : "Sem fonte"}
                    </span>
                    {q.usada_em_provas > 0 ? (
                      <span className="inline-block bg-[#FEF3C7] text-[#92400E] font-semibold px-2 py-0.5 rounded-full">
                        {rotuloUso(q.usada_em_provas)}
                      </span>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>

          {lista.paginas > 1 ? (
            <div className="mt-6 flex items-center justify-center gap-4">
              <Botao
                variante="outline"
                className="px-4 py-2 text-sm inline-flex items-center gap-1"
                disabled={lista.pagina <= 1}
                onClick={() => setPagina((p) => Math.max(1, p - 1))}
              >
                <Icone nome="chevron-left" size={16} />
                Anterior
              </Botao>
              <span className="text-sm text-uea-muted tabular-nums">
                Página {lista.pagina} de {lista.paginas}
              </span>
              <Botao
                variante="outline"
                className="px-4 py-2 text-sm inline-flex items-center gap-1"
                disabled={lista.pagina >= lista.paginas}
                onClick={() => setPagina((p) => p + 1)}
              >
                Próxima
                <Icone nome="chevron-right" size={16} />
              </Botao>
            </div>
          ) : null}
        </>
      )}

      {carregandoDetalhe ? <p className="mt-4 text-uea-muted">Abrindo questão...</p> : null}

      {/* R6 · criacao manual: mesmo formulario da edicao, com o seletor de tipo no topo */}
      <Modal
        aberto={criando}
        onFechar={() => {
          setCriando(false);
          setRascunhoCriar(null);
        }}
        largura="max-w-3xl"
        titulo="Nova questão"
        acoes={
          <>
            <Botao
              variante="outline"
              className="px-4 py-2 text-sm"
              onClick={() => {
                setCriando(false);
                setRascunhoCriar(null);
              }}
              disabled={salvando}
            >
              Cancelar
            </Botao>
            <Botao
              className="px-4 py-2 text-sm"
              onClick={() => void criar()}
              disabled={salvando || !podeCriar}
            >
              {salvando ? "Salvando..." : "Criar questão"}
            </Botao>
          </>
        }
      >
        {rascunhoCriar === null ? null : (
          <div className="space-y-4">
            {erroCriar ? <Aviso>{erroCriar}</Aviso> : null}

            <div>
              <Label htmlFor="novo-tipo">Tipo de questão</Label>
              <Select
                id="novo-tipo"
                aria-label="Tipo de questão"
                value={rascunhoCriar.tipo}
                onChange={(e) =>
                  setRascunhoCriar({
                    ...rascunhoCriar,
                    tipo: e.target.value as TipoQuestao,
                  })
                }
              >
                <option value="multipla_escolha">Múltipla escolha</option>
                <option value="discursiva">Discursiva</option>
              </Select>
              <p className="mt-1 text-xs text-uea-muted">
                Discursiva é corrigida manualmente por você depois da entrega. A imagem do
                enunciado é anexada no detalhe da questão, depois de criada.
              </p>
            </div>

            <FormularioQuestao
              idPrefixo="novo"
              rascunho={rascunhoCriar}
              aoMudar={setRascunhoCriar}
              assuntos={assuntos}
            />
          </div>
        )}
      </Modal>

      {/* detalhe e edicao no mesmo modal (largura confortavel para o enunciado) */}
      <Modal
        aberto={detalhe !== null}
        onFechar={fecharDetalhe}
        largura="max-w-3xl"
        titulo={modo === "editar" ? "Editar questão" : "Detalhe da questão"}
        acoes={
          detalhe === null ? null : modo === "editar" ? (
            <>
              <Botao
                variante="outline"
                className="px-4 py-2 text-sm"
                onClick={() => {
                  setModo("ver");
                  setRascunho(null);
                  setErroAcao(null);
                }}
                disabled={salvando}
              >
                Cancelar
              </Botao>
              <Botao
                className="px-4 py-2 text-sm"
                onClick={() => void salvarEdicao()}
                disabled={salvando}
              >
                {salvando ? "Salvando..." : "Salvar alterações"}
              </Botao>
            </>
          ) : (
            <>
              <Botao
                variante="destrutivo"
                className="px-4 py-2 text-sm"
                onClick={() => setConfirmarExclusao(true)}
                disabled={travada}
                title={travada ? "Questão usada em prova não pode ser excluída" : undefined}
              >
                Excluir
              </Botao>
              {/* R5 · a questao travada ganha a saida concreta: clonar em versao editavel */}
              {travada ? (
                <Botao
                  variante="outline"
                  className="px-4 py-2 text-sm"
                  onClick={() => void criarVersao()}
                  disabled={versionando}
                >
                  {versionando ? "Criando..." : "Criar nova versão"}
                </Botao>
              ) : null}
              <Botao
                className="px-4 py-2 text-sm"
                onClick={iniciarEdicao}
                disabled={travada}
                title={travada ? "Questão usada em prova não pode ser editada" : undefined}
              >
                Editar
              </Botao>
            </>
          )
        }
      >
        {detalhe === null ? null : modo === "ver" ? (
          <div className="space-y-4">
            <div>
              <Eyebrow>
                {detalhe.assunto} · {ROTULO_TIPO[detalhe.tipo]}
              </Eyebrow>
              <p className="mt-1 text-base text-uea-text">{detalhe.enunciado}</p>
              <p className="mt-1 text-xs text-uea-muted">
                {detalhe.fonte ? `Fonte: ${detalhe.fonte}` : "Sem fonte"}
              </p>
            </div>

            {travada ? (
              <Aviso>
                Esta questão já foi {rotuloUso(detalhe.usada_em_provas)} e ficou travada para
                edição e exclusão, para não alterar o histórico das provas aplicadas. Use
                &quot;Criar nova versão&quot; para editar uma cópia sem mexer no histórico.
              </Aviso>
            ) : null}

            {erroAcao ? <Aviso>{erroAcao}</Aviso> : null}

            {/* R6 · imagem do enunciado: anexar, trocar e remover */}
            <div className="rounded-xl border border-uea-border p-4">
              <div className="text-sm font-semibold text-uea-text mb-2">Imagem do enunciado</div>
              {detalhe.tem_imagem ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/questoes/${detalhe.id}/imagem?v=${versaoImagem}`}
                  alt="Imagem da questão"
                  className="mb-3 w-auto max-w-full max-h-80 object-contain rounded-lg border border-uea-border"
                />
              ) : (
                <p className="text-sm text-uea-muted mb-3">
                  Nenhuma imagem anexada. JPG, PNG ou WebP de até {LIMITE_IMAGEM_MB} MB.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-sm font-semibold rounded-xl border border-uea-border text-uea-text px-4 py-2 hover:bg-uea-bg cursor-pointer">
                  {enviandoImagem
                    ? "Enviando..."
                    : detalhe.tem_imagem
                      ? "Trocar imagem"
                      : "Anexar imagem"}
                  <input
                    ref={inputImagem}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    aria-label="Anexar imagem"
                    disabled={enviandoImagem}
                    onChange={(e) => void enviarImagem(e.target.files?.[0] ?? null)}
                  />
                </label>
                {detalhe.tem_imagem ? (
                  <button
                    type="button"
                    onClick={() => void removerImagem()}
                    disabled={enviandoImagem}
                    className="text-sm font-semibold rounded-xl border border-uea-border text-red-600 px-4 py-2 hover:bg-red-50 disabled:opacity-50"
                  >
                    Remover imagem
                  </button>
                ) : null}
              </div>
            </div>

            {detalhe.tipo === "discursiva" ? (
              <div className="rounded-xl border border-uea-leaf bg-uea-bg p-4">
                <div className="text-sm font-semibold text-uea-leaf mb-1">Resposta esperada</div>
                <p className="text-sm text-uea-text whitespace-pre-wrap">
                  {detalhe.resposta_esperada ?? "Sem guia de correção cadastrado."}
                </p>
              </div>
            ) : (
              <ul className="space-y-3">
                {detalhe.alternativas.map((a, i) => (
                  <li
                    key={a.id}
                    className={cx(
                      "rounded-xl border p-4",
                      a.correta ? "border-uea-leaf bg-uea-bg" : "border-uea-border bg-white",
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={cx(
                          "w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-xs font-bold",
                          a.correta
                            ? "bg-uea-leaf text-white"
                            : "bg-uea-bg border border-uea-border text-uea-muted",
                        )}
                        aria-hidden="true"
                      >
                        {a.correta ? <Icone nome="check" size={14} /> : LETRAS[i] ?? a.ordem}
                      </span>
                      <div className="flex-1">
                        <p className="font-medium text-uea-text">
                          {LETRAS[i] ?? a.ordem}. {a.texto}
                          {a.correta ? (
                            <span className="ml-2 text-xs font-semibold text-uea-leaf">
                              Correta
                            </span>
                          ) : null}
                        </p>
                        <p className="mt-1 text-sm text-uea-muted">{a.justificativa}</p>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : rascunho === null ? null : (
          <div className="space-y-4">
            {erroAcao ? <Aviso>{erroAcao}</Aviso> : null}
            <FormularioQuestao
              idPrefixo="edit"
              rascunho={rascunho}
              aoMudar={setRascunho}
              assuntos={assuntos}
            />
          </div>
        )}
      </Modal>

      {/* confirmacao destrutiva da exclusao */}
      <Modal
        aberto={confirmarExclusao}
        onFechar={() => setConfirmarExclusao(false)}
        titulo="Excluir questão"
        acoes={
          <>
            <Botao
              variante="outline"
              className="px-4 py-2 text-sm"
              onClick={() => setConfirmarExclusao(false)}
              disabled={excluindo}
            >
              Cancelar
            </Botao>
            <Botao
              variante="destrutivo"
              className="px-4 py-2 text-sm"
              onClick={() => void excluir()}
              disabled={excluindo}
            >
              {excluindo ? "Excluindo..." : "Excluir questão"}
            </Botao>
          </>
        }
      >
        <p className="text-uea-muted">
          A questão, as alternativas e a imagem dela são apagadas do banco. Esta ação não pode
          ser desfeita.
        </p>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Formulario da questao (assunto, enunciado, fonte e o bloco que depende do tipo).
// Reusado por "Nova questão" e por "Editar questão": o corpo enviado ao servidor sai de
// corpoDaQuestao, entao os dois caminhos nunca divergem.
// ---------------------------------------------------------------------------
function FormularioQuestao({
  idPrefixo,
  rascunho,
  aoMudar,
  assuntos,
}: {
  idPrefixo: string;
  rascunho: Rascunho;
  aoMudar: (r: Rascunho) => void;
  assuntos: Assunto[];
}) {
  return (
    <>
      <div>
        <Label htmlFor={`${idPrefixo}-assunto`}>Assunto</Label>
        <Select
          id={`${idPrefixo}-assunto`}
          aria-label="Assunto da questão"
          value={rascunho.assunto_id}
          onChange={(e) => aoMudar({ ...rascunho, assunto_id: e.target.value })}
        >
          {assuntos.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nome}
            </option>
          ))}
        </Select>
      </div>

      <div>
        <Label htmlFor={`${idPrefixo}-enunciado`}>Enunciado</Label>
        <TextArea
          id={`${idPrefixo}-enunciado`}
          aria-label="Enunciado"
          rows={4}
          value={rascunho.enunciado}
          onChange={(e) => aoMudar({ ...rascunho, enunciado: e.target.value })}
        />
      </div>

      <div>
        <Label htmlFor={`${idPrefixo}-fonte`}>Fonte (opcional)</Label>
        <Input
          id={`${idPrefixo}-fonte`}
          aria-label="Fonte"
          value={rascunho.fonte}
          onChange={(e) => aoMudar({ ...rascunho, fonte: e.target.value })}
        />
      </div>

      {rascunho.tipo === "discursiva" ? (
        <div>
          <Label htmlFor={`${idPrefixo}-resposta-esperada`}>Resposta esperada</Label>
          <TextArea
            id={`${idPrefixo}-resposta-esperada`}
            aria-label="Resposta esperada"
            rows={5}
            placeholder="O que a resposta do aluno precisa conter para valer nota"
            value={rascunho.resposta_esperada}
            onChange={(e) => aoMudar({ ...rascunho, resposta_esperada: e.target.value })}
          />
          <p className="mt-1 text-xs text-uea-muted">
            Guia de correção: aparece para você na fila de correção e para o aluno depois que a
            questão é corrigida.
          </p>
        </div>
      ) : (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium mb-1">Alternativas (marque a correta)</legend>
          {rascunho.alternativas.map((alt, i) => (
            <div key={alt.ordem} className="rounded-xl border border-uea-border p-4">
              <label className="flex items-center gap-2 mb-2 text-sm font-semibold">
                <input
                  type="radio"
                  name={`${idPrefixo}-correta`}
                  aria-label={`Marcar ${LETRAS[i]} como correta`}
                  checked={rascunho.correta === alt.ordem}
                  onChange={() => aoMudar({ ...rascunho, correta: alt.ordem })}
                />
                Alternativa {LETRAS[i]}
              </label>
              <Input
                aria-label={`Texto da alternativa ${LETRAS[i]}`}
                className="mb-2"
                value={alt.texto}
                onChange={(e) =>
                  aoMudar({
                    ...rascunho,
                    alternativas: rascunho.alternativas.map((x) =>
                      x.ordem === alt.ordem ? { ...x, texto: e.target.value } : x,
                    ),
                  })
                }
              />
              <TextArea
                aria-label={`Justificativa da alternativa ${LETRAS[i]}`}
                rows={2}
                placeholder="Justificativa"
                value={alt.justificativa}
                onChange={(e) =>
                  aoMudar({
                    ...rascunho,
                    alternativas: rascunho.alternativas.map((x) =>
                      x.ordem === alt.ordem ? { ...x, justificativa: e.target.value } : x,
                    ),
                  })
                }
              />
            </div>
          ))}
        </fieldset>
      )}
    </>
  );
}
