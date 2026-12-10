"use client";
// Historico · lista de provas feitas numa turma (aluno). Cada prova mostra o prazo, e a nota
// SO quando o prazo venceu (senao "aguardando prazo"). Prova com prazo vencido ganha o botao
// "Ver resultado" que leva a /aluno/resultados/[tentativaId]. Recebe o grupo ja resolvido no
// server (obterHistoricoTurma); o botao voltar leva ao historico geral.
import { useRouter } from "next/navigation";
import { Icone } from "@/components/ui/Icone";

type ProvaHistorico = {
  tentativa_id: number;
  titulo: string;
  nota: number | null;
  prazo: string;
  entregue_em: string | null;
  // R6 · prazo vencido e prova entregue, mas a discursiva ainda espera o professor.
  aguardando_correcao: boolean;
};
type Grupo = {
  turma: { id: number; materia_nome: string; codigo: string };
  provas: ProvaHistorico[];
};

function formatarData(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function HistoricoProvasTurma({ grupo }: { grupo: Grupo }) {
  const router = useRouter();

  return (
    <div className="w-full">
      <div className="flex items-center gap-3 mb-5">
        <button
          type="button"
          onClick={() => router.push("/aluno/historico")}
          aria-label="Voltar"
          className="w-9 h-9 rounded-full border border-uea-border text-uea-muted hover:bg-uea-bg flex items-center justify-center"
        >
          <span aria-hidden="true">&#8592;</span>
        </button>
        <p className="text-sm text-uea-muted">
          Provas que você fez nesta turma. Abra uma pra ver o resultado após o prazo.
        </p>
      </div>

      <div className="w-full space-y-3">
        {grupo.provas.map((p) => {
          const prazoVencido = new Date(p.prazo).getTime() <= Date.now();
          return (
            <div
              key={p.tentativa_id}
              className="bg-white border border-uea-border rounded-2xl p-5 flex items-center justify-between"
            >
              <div>
                <div className="font-semibold text-lg">{p.titulo}</div>
                <div className="text-sm text-uea-muted">
                  Prazo {formatarData(p.prazo)}
                  {prazoVencido ? (
                    p.nota != null ? (
                      <> · nota {Math.round(p.nota)}%</>
                    ) : p.aguardando_correcao ? (
                      <> · aguardando correção do professor</>
                    ) : (
                      <> · sem nota</>
                    )
                  ) : (
                    <> · aguardando prazo</>
                  )}
                </div>
              </div>
              <div className="shrink-0">
                {prazoVencido ? (
                  <button
                    type="button"
                    onClick={() => router.push(`/aluno/resultados/${p.tentativa_id}`)}
                    className="text-sm font-semibold rounded-xl border border-uea-border text-uea-text px-4 py-2 hover:bg-uea-bg"
                  >
                    Ver resultado
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full bg-uea-bg border border-uea-border text-uea-muted">
                    <Icone nome="clock" size={14} />
                    Aguardando resultado
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
