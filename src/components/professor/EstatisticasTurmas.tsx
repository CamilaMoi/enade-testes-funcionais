"use client";
// Estatisticas por turma (tela 5b) · grid de cards (largura cheia) de cada turma do professor,
// com a media consolidada e quantas provas ela tem. Clicar num card entra no drill-down da turma
// (tela 5c). Reusa os tokens do core (card rounded-2xl, eyebrow verde, cor da media so como
// numero, sem lime · lime e reservado ao critico/acionavel do dashboard).
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Cartao } from "@/components/ui/Cartao";
import { Icone } from "@/components/ui/Icone";

type TurmaStats = {
  turma: { id: number; materia_nome: string; codigo: string; periodo: string };
  qtd_provas: number;
  media: number | null;
};

function fmtMedia(m: number | null): string {
  return m === null ? "sem dados" : `${m.toFixed(1)}`;
}

export function EstatisticasTurmas() {
  const router = useRouter();
  const [turmas, setTurmas] = useState<TurmaStats[]>([]);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const r = await fetch("/api/stats/turmas");
        if (r.ok && vivo) setTurmas(await r.json());
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  if (carregando) {
    return <p className="text-uea-muted">Carregando estatísticas...</p>;
  }

  if (turmas.length === 0) {
    return (
      <Cartao className="text-center py-20">
        <div className="mb-3 flex justify-center text-uea-muted">
          <Icone nome="chart" size={46} />
        </div>
        <p className="font-semibold text-lg">Nenhuma turma pra analisar</p>
        <p className="text-uea-muted mt-1">
          Crie turmas e provas pra acompanhar o desempenho por assunto aqui.
        </p>
      </Cartao>
    );
  }

  return (
    <div className="w-full grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {turmas.map((t) => (
        <div
          key={t.turma.id}
          onClick={() => router.push(`/professor/estatisticas/${t.turma.id}`)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter") router.push(`/professor/estatisticas/${t.turma.id}`);
          }}
          className="bg-white border border-uea-border rounded-2xl p-5 hover:shadow-md transition cursor-pointer"
        >
          <div className="text-xs font-semibold text-uea-leaf">{t.turma.codigo}</div>
          <div className="font-semibold text-lg mb-3 pr-6">{t.turma.materia_nome}</div>
          <div className="flex items-end justify-between">
            <div>
              <div className="text-xs text-uea-muted">Média da turma</div>
              <div className="text-3xl font-extrabold text-uea-dark leading-tight">
                {fmtMedia(t.media)}
              </div>
            </div>
            <div className="text-right text-sm text-uea-muted">
              <div>{t.qtd_provas} prova(s)</div>
              <div>{t.turma.periodo}</div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
