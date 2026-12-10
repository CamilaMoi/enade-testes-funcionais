"use client";
// Historico · grid de turmas em que a aluna participa/participou (com provas feitas).
// Clicar em uma turma leva a /aluno/historico/[turmaId] (provas daquela turma). Consome
// GET /api/historico (contrato). Estados: carregando, vazio, grid.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Cartao } from "@/components/ui/Cartao";
import { Icone } from "@/components/ui/Icone";

type ProvaHistorico = {
  tentativa_id: number;
  titulo: string;
  nota: number | null;
  prazo: string;
  entregue_em: string | null;
};
type TurmaHistorico = {
  turma: { id: number; materia_nome: string; codigo: string };
  provas: ProvaHistorico[];
};

export function HistoricoTurmas() {
  const router = useRouter();
  const [turmas, setTurmas] = useState<TurmaHistorico[]>([]);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await fetch("/api/historico");
        if (res.ok && vivo) setTurmas(await res.json());
      } finally {
        if (vivo) setCarregando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, []);

  if (carregando) {
    return <p className="text-uea-muted">Carregando histórico...</p>;
  }

  if (turmas.length === 0) {
    return (
      <Cartao className="text-center py-20">
        <div className="mb-3 flex justify-center text-uea-muted">
          <Icone nome="clock" size={46} />
        </div>
        <p className="font-semibold text-lg">Nenhuma prova no histórico ainda</p>
        <p className="text-uea-muted mt-1">
          Quando você fizer uma prova, ela aparece aqui com o resultado após o prazo.
        </p>
      </Cartao>
    );
  }

  return (
    <div className="w-full">
      <p className="text-sm text-uea-muted mb-5">
        Turmas em que você participa ou participou. Abra uma pra ver as provas e resultados.
      </p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {turmas.map((t) => (
          <div
            key={t.turma.id}
            role="button"
            tabIndex={0}
            onClick={() => router.push(`/aluno/historico/${t.turma.id}`)}
            onKeyDown={(e) => {
              if (e.key === "Enter") router.push(`/aluno/historico/${t.turma.id}`);
            }}
            className="bg-white border border-uea-border rounded-2xl p-5 cursor-pointer hover:shadow-md transition"
          >
            <div className="text-xs font-semibold text-uea-leaf">{t.turma.codigo}</div>
            <div className="font-semibold text-lg mb-1">{t.turma.materia_nome}</div>
            <div className="text-sm text-uea-muted">
              {t.provas.length} prova(s) realizada(s)
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
