"use client";
// Resultados da turma (tela 5c) · lista de cards das provas da turma. Cada card mostra quantos
// alunos fizeram sobre o total de inscritos, a media (quando o prazo venceu) e o status. Clicar
// abre o dashboard da prova (tela 6). Voltar leva a lista de turmas (5b).
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Cartao } from "@/components/ui/Cartao";
import { Icone } from "@/components/ui/Icone";

type ProvaStats = {
  prova: { id: number; titulo: string; prazo: string; status: string };
  fizeram: number;
  total_alunos: number;
  media: number | null;
};

function fmtData(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const rotuloStatus: Record<string, string> = {
  rascunho: "Rascunho",
  publicada: "Publicada",
  encerrada: "Encerrada",
};

export function EstatisticasProvasTurma({ turmaId }: { turmaId: number }) {
  const router = useRouter();
  const [provas, setProvas] = useState<ProvaStats[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const r = await fetch(`/api/stats/turmas/${turmaId}/provas`);
        if (!vivo) return;
        if (r.ok) {
          setProvas(await r.json());
        } else if (r.status === 403 || r.status === 404) {
          setErro("Você não tem acesso à estatística desta turma.");
        } else {
          setErro("Não foi possível carregar as provas da turma.");
        }
      } catch {
        if (vivo) setErro("Falha de conexão.");
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [turmaId]);

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={() => router.push("/professor/estatisticas")}
        className="mb-5 inline-flex items-center gap-2 text-sm text-uea-muted hover:text-uea-text"
      >
        <span
          aria-hidden="true"
          className="w-7 h-7 rounded-full border border-uea-border flex items-center justify-center"
        >
          &#8592;
        </span>
        Voltar para turmas
      </button>

      {carregando ? (
        <p className="text-uea-muted">Carregando provas...</p>
      ) : erro ? (
        <Cartao className="text-center py-16">
          <p className="font-semibold text-lg">{erro}</p>
        </Cartao>
      ) : provas.length === 0 ? (
        <Cartao className="text-center py-16">
          <div className="mb-3 flex justify-center text-uea-muted">
            <Icone nome="doc" size={42} />
          </div>
          <p className="font-semibold text-lg">Nenhuma prova nesta turma</p>
          <p className="text-uea-muted mt-1">
            Crie e publique provas pra ver o desempenho aqui.
          </p>
        </Cartao>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {provas.map((p) => {
            const adesao =
              p.total_alunos > 0 ? Math.round((p.fizeram / p.total_alunos) * 100) : 0;
            return (
              <div
                key={p.prova.id}
                onClick={() =>
                  router.push(`/professor/estatisticas/provas/${p.prova.id}`)
                }
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter")
                    router.push(`/professor/estatisticas/provas/${p.prova.id}`);
                }}
                className="bg-white border border-uea-border rounded-2xl p-5 hover:shadow-md transition cursor-pointer flex flex-col"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs px-2 py-0.5 rounded bg-uea-bg border border-uea-border text-uea-muted">
                    {rotuloStatus[p.prova.status] ?? p.prova.status}
                  </span>
                </div>
                <div className="font-semibold text-lg mb-1 pr-2">{p.prova.titulo}</div>
                <div className="text-xs text-uea-muted mb-4">
                  Prazo · {fmtData(p.prova.prazo)}
                </div>
                <div className="mt-auto flex items-end justify-between">
                  <div>
                    <div className="text-xs text-uea-muted">Fizeram</div>
                    <div className="text-2xl font-bold text-uea-dark leading-tight">
                      {p.fizeram}
                      <span className="text-base font-medium text-uea-muted">
                        /{p.total_alunos}
                      </span>
                    </div>
                    <div className="text-xs text-uea-muted">{adesao}% de adesão</div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-uea-muted">Média</div>
                    <div className="text-2xl font-bold text-uea-dark leading-tight">
                      {p.media === null ? "·" : p.media.toFixed(1)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
