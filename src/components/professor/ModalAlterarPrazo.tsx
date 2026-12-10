"use client";
// Modal "Alterar prazo" (professor) · R2 item 6 dos gaps mapeados.
// Situacao real: aluno faltou, a professora reabre a prova. Sai do menu "..." do card de uma
// prova ja publicada (ou encerrada por prazo). Um campo (data e hora) e o aviso do efeito, que
// e o que evita surpresa: quem ainda nao fez passa a poder fazer, nota entregue nao muda, e o
// resultado so libera no prazo novo. Reusa o core: Modal, Botao, Campo.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { Botao } from "@/components/ui/Botao";
import { Label, Input } from "@/components/ui/Campo";
import { isoParaDatetimeLocal } from "@/lib/utils";

export function ModalAlterarPrazo({
  aberto,
  onFechar,
  prova,
}: {
  aberto: boolean;
  onFechar: () => void;
  prova: { id: number; titulo: string; prazo: string } | null;
}) {
  const router = useRouter();
  const [prazo, setPrazo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!aberto || !prova) return;
    setPrazo(isoParaDatetimeLocal(prova.prazo));
    setErro(null);
  }, [aberto, prova]);

  if (!prova) return null;

  const podeSalvar = Boolean(prazo) && !salvando;

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!podeSalvar || !prova) return;
    setSalvando(true);
    setErro(null);
    try {
      const resp = await fetch(`/api/provas/${prova.id}/prazo`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // datetime-local nao tem fuso: converte a hora local para ISO em UTC.
          prazo: new Date(prazo).toISOString(),
        }),
      });
      if (!resp.ok) {
        const dados = await resp.json().catch(() => ({}));
        setErro(dados.erro ?? "Não foi possível alterar o prazo");
        return;
      }
      onFechar();
      router.refresh();
    } catch {
      setErro("Falha de conexão ao alterar o prazo");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Modal
      aberto={aberto}
      onFechar={onFechar}
      titulo="Alterar prazo"
      largura="max-w-lg"
      acoes={
        <>
          <Botao variante="outline" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-alterar-prazo" disabled={!podeSalvar}>
            {salvando ? "Salvando..." : "Salvar prazo"}
          </Botao>
        </>
      }
    >
      <form id="form-alterar-prazo" onSubmit={salvar}>
        <p className="text-uea-muted mb-4">
          Prova <b className="text-uea-text">{prova.titulo}</b>. O prazo novo precisa ser no
          futuro.
        </p>

        <div className="mb-4">
          <Label htmlFor="alterar-prazo-campo">Novo prazo (data e hora)</Label>
          <Input
            id="alterar-prazo-campo"
            type="datetime-local"
            value={prazo}
            onChange={(e) => setPrazo(e.target.value)}
            required
          />
        </div>

        <ul className="text-sm text-uea-muted border-t border-uea-border pt-4 space-y-1 list-disc pl-5">
          <li>alunos que ainda não fizeram poderão fazer</li>
          <li>notas já entregues não mudam</li>
          <li>resultados só liberam no novo prazo</li>
        </ul>

        {erro ? (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erro}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
