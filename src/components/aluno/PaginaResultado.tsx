"use client";
// Tela de RESULTADO (aluno, pos-prazo) · reproduz a tela do prototipo (index.html #resultado):
// - topbar CLARA (bg branco) com botao voltar e eyebrow "Meu resultado" + titulo da prova.
// - linha com aviso "resultado liberado apos o prazo" e botao pill ESCURO "Ver correcao e
//   gabarito" (seta lime) que leva a /aluno/resultados/[id]/correcao.
// - grid: cartao "Sua nota" (pizza conic-gradient verde/vermelho + legenda certas/erradas +
//   % gigante) e cartao largo "Erros por assunto" (barras horizontais vermelhas, maior primeiro).
// Dados vem resolvidos do server (obterResultado); a UI so apresenta.
import { useRouter } from "next/navigation";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { Icone } from "@/components/ui/Icone";

type ErroPorAssunto = { assunto: string; pct_erro: number };
type Resultado = {
  nota: number;
  certas: number;
  erradas: number;
  erros_por_assunto: ErroPorAssunto[];
};

export function PaginaResultado({
  tentativaId,
  titulo,
  resultado,
}: {
  tentativaId: number;
  titulo: string;
  resultado: Resultado;
}) {
  const router = useRouter();
  const { nota, certas, erradas, erros_por_assunto } = resultado;
  const total = certas + erradas;
  // pct de acerto pra pizza; usa a nota do servidor quando o total bate, senao deriva.
  const pctAcerto = total > 0 ? Math.round((certas / total) * 100) : Math.round(nota);
  const pizza = `conic-gradient(#3C8C4E 0 ${pctAcerto}%, #dc2626 ${pctAcerto}% 100%)`;
  const maxErro = erros_por_assunto.reduce((m, e) => Math.max(m, e.pct_erro), 0) || 1;

  return (
    <div className="h-screen flex flex-col bg-uea-bg overflow-hidden">
      {/* Topbar clara com voltar + eyebrow "Meu resultado" */}
      <div className="bg-white border-b border-uea-border px-4 md:px-8 py-3.5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push("/aluno/historico")}
            aria-label="Voltar"
            className="w-9 h-9 rounded-full border border-uea-border text-uea-muted hover:bg-uea-bg flex items-center justify-center"
          >
            <span aria-hidden="true">&#8592;</span>
          </button>
          <div>
            <Eyebrow>Meu resultado</Eyebrow>
            <h1 className="text-xl font-bold leading-tight">{titulo}</h1>
          </div>
        </div>
      </div>

      <main className="px-4 md:px-8 py-6 flex-1 overflow-y-auto w-full">
        <div className="flex items-center justify-between mb-5 gap-4 flex-wrap">
          <p className="text-sm text-uea-muted">
            Prova entregue · resultado e gabarito liberados após o prazo.
          </p>
          {/* botao pill escuro com seta lime */}
          <button
            type="button"
            onClick={() => router.push(`/aluno/resultados/${tentativaId}/correcao`)}
            className="px-5 py-2.5 rounded-full bg-uea-dark text-white font-semibold flex items-center gap-2 hover:opacity-90"
          >
            Ver correção e gabarito
            <span className="w-6 h-6 rounded-full bg-uea-lime text-uea-dark flex items-center justify-center">
              <Icone nome="right" size={14} />
            </span>
          </button>
        </div>

        <div className="grid lg:grid-cols-3 gap-4">
          {/* Cartao "Sua nota" · pizza + legenda + % gigante */}
          <div className="bg-white border border-uea-border rounded-2xl p-6">
            <Eyebrow className="mb-1">Desempenho</Eyebrow>
            <h2 className="font-bold text-lg mb-4">Sua nota</h2>
            <div className="flex items-center gap-6">
              <div
                className="w-32 h-32 rounded-full shrink-0"
                style={{ background: pizza }}
                role="img"
                aria-label={`${pctAcerto}% de acerto`}
              />
              <div className="space-y-2 text-sm">
                <div>
                  <span className="inline-block w-3 h-3 rounded-sm bg-uea-leaf align-middle" /> Certas
                  · {certas}
                </div>
                <div>
                  <span className="inline-block w-3 h-3 rounded-sm bg-red-600 align-middle" /> Erradas
                  · {erradas}
                </div>
                {/* R6 · a nota vem do servidor e nao e mais o mesmo numero que o % de acerto:
                    com discursiva, cada questao vale a nota que o professor deu (0-100). */}
                <div className="pt-2" data-teste="nota-final">
                  <div className="text-3xl font-extrabold text-uea-dark leading-none">
                    {Number.isInteger(nota) ? nota : nota.toFixed(1)}
                  </div>
                  <div className="text-xs text-uea-muted mt-1">
                    nota de 0 a 100 · {pctAcerto}% de acerto
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Cartao largo "Erros por assunto" · barras vermelhas, maior primeiro */}
          <div className="lg:col-span-2 bg-white border border-uea-border rounded-2xl p-6">
            <Eyebrow className="mb-1">Onde você errou mais</Eyebrow>
            <h2 className="font-bold text-lg mb-4">Erros por assunto</h2>
            {erros_por_assunto.length === 0 ? (
              <p className="text-uea-muted text-sm">Sem dados de erro por assunto.</p>
            ) : (
              <div className="space-y-4">
                {erros_por_assunto.map((e, i) => (
                  <div key={e.assunto}>
                    <div className="flex justify-between text-sm mb-1.5">
                      <span className="font-medium">
                        {i + 1}. {e.assunto}
                      </span>
                      <span className="text-uea-muted">{e.pct_erro}% de erro</span>
                    </div>
                    <div className="h-3 rounded-full bg-uea-bg overflow-hidden">
                      <div
                        className="h-full rounded-full bg-red-500"
                        style={{ width: `${(e.pct_erro / maxErro) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
