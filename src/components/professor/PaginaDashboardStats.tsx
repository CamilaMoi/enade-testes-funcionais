"use client";
// Dashboard da prova (tela 6) · reproduz o prototipo (index.html #dashboard).
// - topbar CLARA com voltar + eyebrow "Estatisticas · materia" + titulo da prova.
// - controles: pill segmentado de tipo de grafico (Barra | Pizza | Linha | Lista) e select
//   "Filtrar: por assunto | por questao | por aluno" (refaz o fetch ao trocar).
// - KPIs em 4 cards: 2 claros (adesao, media da turma · metricas de contexto, sem lime) e 2
//   ESCUROS (uea.dark) com eyebrow lime "PRIORIDADE": assunto mais critico (nome em lime + %
//   erro) e questao mais dificil (Qn + % acerto). Lime SO no critico/acionavel.
// - grafico principal "Erros por assunto/questao/aluno" conforme o tipo escolhido.
// - card lateral "Onde focar" com ranking 1-2-3 em circulos escuros com numero lime.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eyebrow } from "@/components/ui/Eyebrow";

// R6 · a serie por=aluno traz aluno_id: o link "ver prova corrigida" nao casa mais por nome.
type SerieItem = { chave: string; pct_erro: number; aluno_id?: number };
type AlunoQueEntregou = { aluno_id: number; nome: string };
type Kpis = {
  fizeram: number;
  total: number;
  media: number | null;
  assunto_critico: { nome: string; pct_erro: number } | null;
  questao_dificil: { ordem: number; pct_acerto: number } | null;
};
type Dashboard = {
  kpis: Kpis;
  series: SerieItem[];
  prazo_vencido: boolean;
  alunos: AlunoQueEntregou[];
  pendentes_correcao: number;
};
// v1.3 · recorte individual de um aluno que entregou.
type KpisAluno = { nota: number; certas: number; erradas: number };
type QuestaoErradaAluno = { ordem: number; assunto: string };
type DashboardAluno = {
  kpis: KpisAluno;
  series: SerieItem[];
  questoes_erradas: QuestaoErradaAluno[];
  prazo_vencido: boolean;
};
// R2 item 10 · quem fez a prova (GET /api/provas/:id/tentativas), para abrir a prova corrigida
// de um aluno especifico na visao do professor.
type TentativaDaProva = {
  tentativa_id: number;
  aluno_id: number;
  aluno_nome: string;
  matricula: string;
  status: "em_andamento" | "entregue";
  nota: number | null;
  entregue_em: string | null;
};
type Filtro = "assunto" | "questao" | "aluno";
type TipoGrafico = "barra" | "pizza" | "linha" | "lista";

const TIPOS: { chave: TipoGrafico; rotulo: string }[] = [
  { chave: "barra", rotulo: "Barra" },
  { chave: "pizza", rotulo: "Pizza" },
  { chave: "linha", rotulo: "Linha" },
  { chave: "lista", rotulo: "Lista" },
];

const rotuloSerie: Record<Filtro, string> = {
  assunto: "Erros por assunto",
  questao: "Erros por questão",
  aluno: "Erros por aluno",
};

// paleta verde pra fatias da pizza (top 5 + outros); tudo dentro dos tons UEA/neutros.
const CORES_PIZZA = ["#2E4A3D", "#3C8C4E", "#6BAE79", "#9CCBA6", "#CBD2CC", "#E4E9E5"];

// R3 (item 17 · volume) · com 40+ alunos entregando, a serie "por aluno" virava 40 barras
// (ou 40 pontos na linha) e deixava de ser legivel. A serie ja vem ORDENADA desc por pct_erro,
// entao mostrar o topo e o que interessa: quem esta pior. "Ver todos" abre a lista inteira.
const LIMITE_SERIE = 12;

export function PaginaDashboardStats({
  provaId,
  titulo,
  materiaNome,
  inicial,
}: {
  provaId: number;
  titulo: string;
  materiaNome: string;
  inicial: Dashboard;
}) {
  const router = useRouter();
  const [dados, setDados] = useState<Dashboard>(inicial);
  const [filtro, setFiltro] = useState<Filtro>("assunto");
  const [tipo, setTipo] = useState<TipoGrafico>("barra");
  const [carregando, setCarregando] = useState(false);
  // v1.3 · aluno selecionado no recorte individual ("" = Todos os alunos).
  const [alunoId, setAlunoId] = useState<string>("");
  const [dadosAluno, setDadosAluno] = useState<DashboardAluno | null>(null);
  // R2 item 10 · tentativas da prova (aluno -> tentativa), para o link "ver prova corrigida".
  const [tentativas, setTentativas] = useState<TentativaDaProva[]>([]);
  // R3 · serie longa (por aluno com 40+ entregas) comeca cortada no topo; isto abre tudo.
  const [verTodos, setVerTodos] = useState(false);

  useEffect(() => {
    let ativo = true;
    (async () => {
      const r = await fetch(`/api/provas/${provaId}/tentativas`, { cache: "no-store" });
      if (!r.ok || !ativo) return;
      const dados = (await r.json()) as { tentativas: TentativaDaProva[] };
      if (ativo) setTentativas(dados.tentativas ?? []);
    })();
    return () => {
      ativo = false;
    };
  }, [provaId]);

  // mapa de acesso rapido por id do aluno (select de aluno e serie "por aluno", que desde a
  // R6 carrega aluno_id em vez de depender do nome).
  const tentativaPorAlunoId = new Map(tentativas.map((t) => [String(t.aluno_id), t.tentativa_id]));
  const linkCorrecao = (tentativaId: number) => `/professor/tentativas/${tentativaId}/correcao`;

  async function trocarFiltro(novo: Filtro) {
    if (novo === filtro) return;
    setFiltro(novo);
    setVerTodos(false); // serie nova volta cortada no topo
    setCarregando(true);
    try {
      const r = await fetch(`/api/stats/provas/${provaId}?por=${novo}`);
      if (r.ok) setDados(await r.json());
    } finally {
      setCarregando(false);
    }
  }

  // Troca entre "Todos os alunos" e um aluno especifico. Ao voltar para Todos, restaura.
  async function trocarAluno(id: string) {
    setAlunoId(id);
    setVerTodos(false);
    if (id === "") {
      setDadosAluno(null);
      return;
    }
    setCarregando(true);
    try {
      const r = await fetch(`/api/stats/provas/${provaId}?aluno_id=${id}`);
      if (r.ok) setDadosAluno((await r.json()) as DashboardAluno);
    } finally {
      setCarregando(false);
    }
  }

  const individual = alunoId !== "" && dadosAluno !== null;
  const { kpis, series } = dados;
  const adesao = kpis.total > 0 ? Math.round((kpis.fizeram / kpis.total) * 100) : 0;
  // no recorte por aluno, a serie e a do aluno; senao a agregada da turma.
  const serieCompleta = individual ? dadosAluno!.series : series;
  // volume: mostra so o topo da serie ate ela pedir a lista inteira.
  const truncada = !verTodos && serieCompleta.length > LIMITE_SERIE;
  const serieAtiva = truncada ? serieCompleta.slice(0, LIMITE_SERIE) : serieCompleta;
  const semDados = individual
    ? serieCompleta.length === 0
    : series.length === 0 || kpis.fizeram === 0;
  const rotuloSerieAtiva = individual ? "Erros por assunto do aluno" : rotuloSerie[filtro];
  const nomeAlunoSelecionado =
    dados.alunos.find((a) => String(a.aluno_id) === alunoId)?.nome ?? "";

  return (
    <div className="h-screen flex flex-col bg-uea-bg overflow-hidden">
      {/* Topbar clara com voltar + eyebrow "Estatisticas · materia" + titulo */}
      <div className="bg-white border-b border-uea-border px-4 md:px-8 py-3.5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="Voltar"
            className="w-9 h-9 rounded-full border border-uea-border text-uea-muted hover:bg-uea-bg flex items-center justify-center"
          >
            <span aria-hidden="true">&#8592;</span>
          </button>
          <div>
            <Eyebrow>Estatísticas · {materiaNome}</Eyebrow>
            <h1 className="text-xl font-bold leading-tight">{titulo}</h1>
          </div>
        </div>
        {/* R6 · atalho pra fila de correcao das discursivas, com a contagem de pendencias */}
        <Link
          href={`/professor/provas/${provaId}/correcoes`}
          className={
            dados.pendentes_correcao > 0
              ? "text-sm font-semibold px-4 py-2 rounded-full bg-uea-dark text-uea-lime hover:opacity-90"
              : "text-sm font-semibold px-4 py-2 rounded-full border border-uea-border text-uea-text hover:bg-uea-bg"
          }
        >
          {dados.pendentes_correcao > 0
            ? dados.pendentes_correcao === 1
              ? "Corrigir discursivas (1 pendente)"
              : `Corrigir discursivas (${dados.pendentes_correcao} pendentes)`
            : "Corrigir discursivas"}
        </Link>
      </div>

      <main className="px-4 md:px-8 py-6 flex-1 overflow-y-auto w-full">
        {/* Controles: pill segmentado de tipo de grafico + select de filtro */}
        <div className="flex items-center justify-between gap-4 flex-wrap mb-5">
          <div className="inline-flex bg-white border border-uea-border rounded-full p-1">
            {TIPOS.map((t) => (
              <button
                key={t.chave}
                type="button"
                onClick={() => setTipo(t.chave)}
                aria-pressed={tipo === t.chave}
                className={
                  "px-4 py-1.5 rounded-full text-sm font-medium transition " +
                  (tipo === t.chave
                    ? "bg-uea-dark text-white"
                    : "text-uea-muted hover:text-uea-text")
                }
              >
                {t.rotulo}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            {/* v1.3 · select de aluno (so quem entregou). Todos os alunos restaura o agregado. */}
            <div className="flex items-center gap-2">
              <label htmlFor="aluno-stats" className="text-sm text-uea-muted">
                Aluno:
              </label>
              <select
                id="aluno-stats"
                value={alunoId}
                onChange={(e) => trocarAluno(e.target.value)}
                className="px-4 py-2 rounded-lg border border-uea-border bg-white focus:outline-none focus:border-uea-leaf text-sm"
              >
                <option value="">Todos os alunos</option>
                {dados.alunos.map((a) => (
                  <option key={a.aluno_id} value={a.aluno_id}>
                    {a.nome}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="filtro-stats" className="text-sm text-uea-muted">
                Filtrar:
              </label>
              <select
                id="filtro-stats"
                value={filtro}
                onChange={(e) => trocarFiltro(e.target.value as Filtro)}
                disabled={individual}
                className="px-4 py-2 rounded-lg border border-uea-border bg-white focus:outline-none focus:border-uea-leaf text-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <option value="assunto">por assunto</option>
                <option value="questao">por questão</option>
                <option value="aluno">por aluno</option>
              </select>
            </div>
          </div>
        </div>

        {/* KPIs · 4 cards. Agregado da turma OU recorte individual do aluno (v1.3). */}
        {individual ? (
          <KpisAlunoCards aluno={dadosAluno!} nome={nomeAlunoSelecionado} />
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
            {/* claro · adesao (metrica de contexto, sem lime) */}
            <div className="bg-white border border-uea-border rounded-2xl p-5">
              <div className="text-xs text-uea-muted">Alunos que fizeram</div>
              <div className="text-3xl font-extrabold text-uea-dark leading-tight mt-1">
                {kpis.fizeram}
                <span className="text-lg font-semibold text-uea-muted">/{kpis.total}</span>
              </div>
              <div className="text-xs text-uea-muted mt-1">{adesao}% de adesão</div>
            </div>

            {/* claro · media da turma */}
            <div className="bg-white border border-uea-border rounded-2xl p-5">
              <div className="text-xs text-uea-muted">Média da turma</div>
              <div className="text-3xl font-extrabold text-uea-dark leading-tight mt-1">
                {kpis.media === null ? "·" : kpis.media.toFixed(1)}
              </div>
              <div className="text-xs text-uea-muted mt-1">
                {dados.prazo_vencido ? "prazo encerrado" : "média libera após o prazo"}
              </div>
            </div>

            {/* ESCURO · assunto mais critico (PRIORIDADE, lime) */}
            <div className="bg-uea-dark text-white rounded-2xl p-5">
              <div className="text-[11px] font-semibold text-uea-lime uppercase tracking-wide">
                Prioridade
              </div>
              <div className="text-xs text-white/60 mt-1">Assunto mais crítico</div>
              {kpis.assunto_critico ? (
                <>
                  <div className="text-lg font-bold text-uea-lime leading-tight mt-1">
                    {kpis.assunto_critico.nome}
                  </div>
                  <div className="text-sm text-white/80 mt-1">
                    {kpis.assunto_critico.pct_erro}% de erro
                  </div>
                </>
              ) : (
                <div className="text-sm text-white/60 mt-2">sem dados ainda</div>
              )}
            </div>

            {/* ESCURO · questao mais dificil (PRIORIDADE, lime) */}
            <div className="bg-uea-dark text-white rounded-2xl p-5">
              <div className="text-[11px] font-semibold text-uea-lime uppercase tracking-wide">
                Prioridade
              </div>
              <div className="text-xs text-white/60 mt-1">Questão mais difícil</div>
              {kpis.questao_dificil ? (
                <>
                  <div className="text-lg font-bold text-uea-lime leading-tight mt-1">
                    Q{kpis.questao_dificil.ordem}
                  </div>
                  <div className="text-sm text-white/80 mt-1">
                    {kpis.questao_dificil.pct_acerto}% de acerto
                  </div>
                </>
              ) : (
                <div className="text-sm text-white/60 mt-2">sem dados ainda</div>
              )}
            </div>
          </div>
        )}

        {/* Grafico principal + card lateral "Onde focar" */}
        <div className="grid lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 bg-white border border-uea-border rounded-2xl p-6">
            <Eyebrow className="mb-1">Desempenho</Eyebrow>
            <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
              <h2 className="font-bold text-lg">
                {rotuloSerieAtiva}
                {truncada ? (
                  <span className="ml-2 text-sm font-normal text-uea-muted tabular-nums">
                    top {LIMITE_SERIE} de {serieCompleta.length}
                  </span>
                ) : null}
              </h2>
              <div className="flex items-center gap-4 flex-wrap">
                {/* R3 · serie longa (40+ alunos): abre ou recolhe a lista inteira */}
                {serieCompleta.length > LIMITE_SERIE ? (
                  <button
                    type="button"
                    onClick={() => setVerTodos((v) => !v)}
                    aria-expanded={verTodos}
                    className="text-sm font-semibold text-uea-leaf hover:underline"
                  >
                    {verTodos ? `ver só o top ${LIMITE_SERIE}` : `ver todos (${serieCompleta.length})`}
                  </button>
                ) : null}
                {/* R2 item 10 · abre a prova corrigida do aluno selecionado, na visao professor */}
                {individual && tentativaPorAlunoId.has(alunoId) ? (
                  <Link
                    href={linkCorrecao(tentativaPorAlunoId.get(alunoId)!)}
                    className="text-sm font-semibold text-uea-leaf hover:underline"
                  >
                    ver prova corrigida
                  </Link>
                ) : null}
              </div>
            </div>
            {carregando ? (
              <p className="text-uea-muted text-sm">Atualizando...</p>
            ) : semDados ? (
              <p className="text-uea-muted text-sm">
                {individual
                  ? "Este aluno não errou nenhum assunto nesta prova."
                  : "Nenhuma entrega ainda. Os gráficos aparecem quando algum aluno entregar a prova."}
              </p>
            ) : (
              <Grafico
                tipo={tipo}
                series={serieAtiva}
                // na serie "por aluno" cada linha vira um atalho pra prova corrigida daquele aluno
                linkPorChave={
                  !individual && filtro === "aluno"
                    ? (item) => {
                        const t =
                          item.aluno_id !== undefined
                            ? tentativaPorAlunoId.get(String(item.aluno_id))
                            : undefined;
                        return t !== undefined ? linkCorrecao(t) : null;
                      }
                    : undefined
                }
              />
            )}
          </div>

          {individual ? (
            <CardQuestoesErradas
              questoes={dadosAluno!.questoes_erradas}
              carregando={carregando}
            />
          ) : (
            <CardOndeFocar series={series} carregando={carregando} semDados={semDados} />
          )}
        </div>
      </main>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Grafico · alterna entre barra, pizza, linha e lista para a mesma serie (chave, pct_erro).
// ---------------------------------------------------------------------------
// linkPorChave (opcional): quando a serie e "por aluno", devolve o href da prova corrigida
// daquele aluno; null quando nao ha tentativa correspondente. Barra e lista mostram o atalho.
// Recebe o ITEM inteiro (R6): o casamento e por aluno_id, nao mais pelo nome.
type LinkPorChave = (item: SerieItem) => string | null;

function Grafico({
  tipo,
  series,
  linkPorChave,
}: {
  tipo: TipoGrafico;
  series: SerieItem[];
  linkPorChave?: LinkPorChave;
}) {
  if (tipo === "barra") return <GraficoBarra series={series} linkPorChave={linkPorChave} />;
  if (tipo === "pizza") return <GraficoPizza series={series} />;
  if (tipo === "linha") return <GraficoLinha series={series} />;
  return <GraficoLista series={series} linkPorChave={linkPorChave} />;
}

// Atalho "ver prova corrigida" reusado por barra e lista.
function LinkCorrecao({ href }: { href: string }) {
  return (
    <Link href={href} className="text-sm font-semibold text-uea-leaf hover:underline">
      ver prova corrigida
    </Link>
  );
}

// Barras horizontais verdes arredondadas, com % a direita. Maior primeiro (serie ja vem desc).
function GraficoBarra({
  series,
  linkPorChave,
}: {
  series: SerieItem[];
  linkPorChave?: LinkPorChave;
}) {
  const max = series.reduce((m, s) => Math.max(m, s.pct_erro), 0) || 1;
  return (
    <div className="space-y-4" data-grafico="barra">
      {series.map((s) => {
        const href = linkPorChave ? linkPorChave(s) : null;
        return (
        <div key={s.chave}>
          <div className="flex justify-between items-baseline gap-3 text-sm mb-1.5">
            <span className="font-medium">{s.chave}</span>
            <span className="flex items-baseline gap-3">
              {href ? <LinkCorrecao href={href} /> : null}
              <span className="text-uea-muted">{s.pct_erro}% de erro</span>
            </span>
          </div>
          <div className="h-3 rounded-full bg-uea-bg overflow-hidden">
            <div
              className="h-full rounded-full bg-uea-leaf"
              style={{ width: `${(s.pct_erro / max) * 100}%` }}
            />
          </div>
        </div>
        );
      })}
    </div>
  );
}

// Pizza via conic-gradient (top 5 + "outros"), com legenda. Fatia proporcional ao pct_erro.
function GraficoPizza({ series }: { series: SerieItem[] }) {
  const top = series.slice(0, 5);
  const resto = series.slice(5);
  const restoSoma = resto.reduce((a, s) => a + s.pct_erro, 0);
  const fatias = [...top.map((s) => ({ chave: s.chave, valor: s.pct_erro }))];
  if (restoSoma > 0) fatias.push({ chave: "Outros", valor: restoSoma });

  const total = fatias.reduce((a, f) => a + f.valor, 0) || 1;
  let acumulado = 0;
  const paradas: string[] = [];
  fatias.forEach((f, i) => {
    const ini = (acumulado / total) * 100;
    acumulado += f.valor;
    const fim = (acumulado / total) * 100;
    paradas.push(`${CORES_PIZZA[i % CORES_PIZZA.length]} ${ini}% ${fim}%`);
  });
  const gradiente = `conic-gradient(${paradas.join(", ")})`;

  return (
    <div className="flex items-center gap-6 flex-wrap" data-grafico="pizza">
      <div
        className="w-40 h-40 rounded-full shrink-0"
        style={{ background: gradiente }}
        role="img"
        aria-label="Distribuição de erros"
      />
      <ul className="space-y-2 text-sm">
        {fatias.map((f, i) => (
          <li key={f.chave} className="flex items-center gap-2">
            <span
              className="inline-block w-3 h-3 rounded-sm"
              style={{ background: CORES_PIZZA[i % CORES_PIZZA.length] }}
            />
            <span className="font-medium">{f.chave}</span>
            <span className="text-uea-muted">{f.valor}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Linha simples em SVG (polyline) com pontos. Eixo X = itens da serie, Y = pct_erro (0-100).
function GraficoLinha({ series }: { series: SerieItem[] }) {
  const W = 640;
  const H = 220;
  const pad = 28;
  const n = series.length;
  const max = 100;
  const xAt = (i: number) => (n <= 1 ? W / 2 : pad + (i * (W - 2 * pad)) / (n - 1));
  const yAt = (v: number) => H - pad - (v / max) * (H - 2 * pad);
  const pontos = series.map((s, i) => `${xAt(i)},${yAt(s.pct_erro)}`).join(" ");

  return (
    <div className="w-full overflow-x-auto" data-grafico="linha">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Erros por item">
        {/* eixo base */}
        <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="#CBD2CC" strokeWidth={1} />
        <line x1={pad} y1={pad} x2={pad} y2={H - pad} stroke="#CBD2CC" strokeWidth={1} />
        <polyline points={pontos} fill="none" stroke="#3C8C4E" strokeWidth={2} />
        {series.map((s, i) => (
          <g key={s.chave}>
            <circle cx={xAt(i)} cy={yAt(s.pct_erro)} r={4} fill="#2E4A3D" />
            <text
              x={xAt(i)}
              y={yAt(s.pct_erro) - 10}
              textAnchor="middle"
              fontSize={11}
              fill="#6B7280"
            >
              {s.pct_erro}%
            </text>
          </g>
        ))}
      </svg>
      <div className="flex justify-between text-xs text-uea-muted px-6">
        {series.map((s) => (
          <span key={s.chave} className="truncate max-w-[6rem]">
            {s.chave}
          </span>
        ))}
      </div>
    </div>
  );
}

// Lista · tabela chave · pct_erro (denso, ordenado desc).
function GraficoLista({
  series,
  linkPorChave,
}: {
  series: SerieItem[];
  linkPorChave?: LinkPorChave;
}) {
  return (
    <div className="overflow-x-auto" data-grafico="lista">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-uea-muted border-b border-uea-border">
            <th className="py-2 font-medium">Item</th>
            {linkPorChave ? <th className="py-2 font-medium">Prova</th> : null}
            <th className="py-2 font-medium text-right">% de erro</th>
          </tr>
        </thead>
        <tbody>
          {series.map((s) => {
            const href = linkPorChave ? linkPorChave(s) : null;
            return (
              <tr key={s.chave} className="border-b border-uea-border/60">
                <td className="py-2 font-medium">{s.chave}</td>
                {linkPorChave ? (
                  <td className="py-2">{href ? <LinkCorrecao href={href} /> : null}</td>
                ) : null}
                <td className="py-2 text-right text-uea-muted">{s.pct_erro}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Card "Onde focar" · ranking dos 3 itens com maior pct_erro. Numeros em circulos escuros com
// digito lime (acionavel: onde o professor deve focar). Serie ja vem ordenada desc.
// ---------------------------------------------------------------------------
function CardOndeFocar({
  series,
  carregando,
  semDados,
}: {
  series: SerieItem[];
  carregando: boolean;
  semDados: boolean;
}) {
  const top3 = series.slice(0, 3);
  return (
    <div className="bg-white border border-uea-border rounded-2xl p-6">
      <Eyebrow className="mb-1">Ação</Eyebrow>
      <h2 className="font-bold text-lg mb-4">Onde focar</h2>
      {carregando ? (
        <p className="text-uea-muted text-sm">Atualizando...</p>
      ) : semDados || top3.length === 0 ? (
        <p className="text-uea-muted text-sm">Sem ranking ainda.</p>
      ) : (
        <ol className="space-y-3">
          {top3.map((s, i) => (
            <li key={s.chave} className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-uea-dark text-uea-lime font-bold flex items-center justify-center shrink-0">
                {i + 1}
              </span>
              <span className="flex-1 font-medium">{s.chave}</span>
              <span className="text-sm text-uea-muted">{s.pct_erro}%</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// v1.3 · KPIs no recorte individual do aluno: 2 cards claros (nota, certas/erradas) e 2 escuros
// de prioridade (assunto mais critico do aluno + questoes erradas). Lime so no acionavel.
// ---------------------------------------------------------------------------
function KpisAlunoCards({ aluno, nome }: { aluno: DashboardAluno; nome: string }) {
  const assuntoCritico = aluno.series[0] ?? null; // serie ja vem ordenada desc por pct_erro
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
      {/* claro · nota do aluno */}
      <div className="bg-white border border-uea-border rounded-2xl p-5">
        <div className="text-xs text-uea-muted">Nota do aluno</div>
        <div className="text-3xl font-extrabold text-uea-dark leading-tight mt-1">
          {aluno.kpis.nota.toFixed(1)}
        </div>
        <div className="text-xs text-uea-muted mt-1 truncate" title={nome}>
          {nome}
        </div>
      </div>

      {/* claro · certas/erradas */}
      <div className="bg-white border border-uea-border rounded-2xl p-5">
        <div className="text-xs text-uea-muted">Certas e erradas</div>
        <div className="text-3xl font-extrabold text-uea-dark leading-tight mt-1">
          {aluno.kpis.certas}
          <span className="text-lg font-semibold text-uea-muted">
            /{aluno.kpis.certas + aluno.kpis.erradas}
          </span>
        </div>
        <div className="text-xs text-uea-muted mt-1">{aluno.kpis.erradas} erro(s)</div>
      </div>

      {/* ESCURO · assunto mais critico do aluno (PRIORIDADE, lime) */}
      <div className="bg-uea-dark text-white rounded-2xl p-5">
        <div className="text-[11px] font-semibold text-uea-lime uppercase tracking-wide">
          Prioridade
        </div>
        <div className="text-xs text-white/60 mt-1">Assunto mais crítico do aluno</div>
        {assuntoCritico && assuntoCritico.pct_erro > 0 ? (
          <>
            <div className="text-lg font-bold text-uea-lime leading-tight mt-1">
              {assuntoCritico.chave}
            </div>
            <div className="text-sm text-white/80 mt-1">{assuntoCritico.pct_erro}% de erro</div>
          </>
        ) : (
          <div className="text-sm text-white/60 mt-2">nenhum erro por assunto</div>
        )}
      </div>

      {/* ESCURO · quantidade de questoes erradas (PRIORIDADE, lime) */}
      <div className="bg-uea-dark text-white rounded-2xl p-5">
        <div className="text-[11px] font-semibold text-uea-lime uppercase tracking-wide">
          Prioridade
        </div>
        <div className="text-xs text-white/60 mt-1">Questões erradas</div>
        <div className="text-lg font-bold text-uea-lime leading-tight mt-1">
          {aluno.questoes_erradas.length}
        </div>
        <div className="text-sm text-white/80 mt-1">
          {aluno.questoes_erradas.length === 0 ? "gabaritou" : "veja o detalhe ao lado"}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// v1.3 · card lateral com as questoes que o aluno errou (ordem + assunto), no lugar do
// "Onde focar" quando o recorte e individual.
// ---------------------------------------------------------------------------
function CardQuestoesErradas({
  questoes,
  carregando,
}: {
  questoes: QuestaoErradaAluno[];
  carregando: boolean;
}) {
  return (
    <div className="bg-white border border-uea-border rounded-2xl p-6">
      <Eyebrow className="mb-1">Ação</Eyebrow>
      <h2 className="font-bold text-lg mb-4">Questões erradas</h2>
      {carregando ? (
        <p className="text-uea-muted text-sm">Atualizando...</p>
      ) : questoes.length === 0 ? (
        <p className="text-uea-muted text-sm">O aluno acertou todas as questões.</p>
      ) : (
        <ol className="space-y-3">
          {questoes.map((q) => (
            <li key={q.ordem} className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-full bg-uea-dark text-uea-lime font-bold flex items-center justify-center shrink-0 tabular-nums">
                {q.ordem}
              </span>
              <span className="flex-1 font-medium">Questão {q.ordem}</span>
              <span className="text-sm text-uea-muted truncate max-w-[8rem]" title={q.assunto}>
                {q.assunto}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
