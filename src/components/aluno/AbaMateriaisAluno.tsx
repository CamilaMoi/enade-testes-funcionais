"use client";
// Aba "Material de estudo" (aluno) · onda 2, feature 2.
// Lista os materiais enviados pelo professor na turma (titulo, assunto, data, tamanho) com
// botao "Ler" que abre o PDF em nova aba. Consome GET /api/turmas/:id/materiais e
// GET /api/materiais/:id/arquivo (inline). Nada de Prisma na UI.
import { useCallback, useEffect, useState } from "react";
import { Icone } from "@/components/ui/Icone";
import { formatarData, formatarTamanho } from "@/lib/utils";

type Material = {
  id: number;
  titulo: string;
  assunto: string | null;
  enviado_em: string;
  tamanho_bytes: number;
};

export function AbaMateriaisAluno({ turmaId }: { turmaId: number }) {
  const [materiais, setMateriais] = useState<Material[]>([]);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const resp = await fetch(`/api/turmas/${turmaId}/materiais`, { cache: "no-store" });
      if (resp.ok) setMateriais((await resp.json()) as Material[]);
    } finally {
      setCarregando(false);
    }
  }, [turmaId]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (carregando) {
    return <p className="text-sm text-uea-muted">Carregando materiais...</p>;
  }

  if (materiais.length === 0) {
    return (
      <div className="text-center py-20">
        <div className="mb-3 flex justify-center text-uea-muted">
          <Icone nome="doc" size={46} />
        </div>
        <p className="font-semibold text-lg">Nenhum material ainda</p>
        <p className="text-uea-muted mt-1">
          Arquivos de estudo enviados pelo professor aparecerão aqui.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {materiais.map((m) => (
        <div
          key={m.id}
          className="bg-white border border-uea-border rounded-2xl p-5 flex items-center justify-between gap-4"
        >
          <div className="min-w-0">
            <div className="font-semibold text-lg truncate">{m.titulo}</div>
            <div className="text-sm text-uea-muted">
              {m.assunto ?? "Sem assunto"} · Enviado em {formatarData(m.enviado_em)} ·{" "}
              {formatarTamanho(m.tamanho_bytes)}
            </div>
          </div>
          <a
            href={`/api/materiais/${m.id}/arquivo`}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 text-sm font-semibold rounded-xl bg-uea-dark text-white px-4 py-2 hover:opacity-90"
          >
            Ler
          </a>
        </div>
      ))}
    </div>
  );
}
