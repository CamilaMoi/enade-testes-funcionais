"use client";
// Modal "Editar prova" (professor) · R2 item 5 dos gaps mapeados.
// So aparece no preview de uma prova em RASCUNHO. Edita os tres metadados que nao mexem no
// sorteio: titulo, prazo e tempo. A nota de rodape avisa que assuntos e quantidades nao mudam
// aqui (pra isso, descartar o rascunho e gerar outra prova). Reusa o core: Modal, Botao, Campo.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { Botao } from "@/components/ui/Botao";
import { Label, Input } from "@/components/ui/Campo";
import { isoParaDatetimeLocal } from "@/lib/utils";

export function ModalEditarProva({
  aberto,
  onFechar,
  prova,
}: {
  aberto: boolean;
  onFechar: () => void;
  prova: { id: number; titulo: string; prazo: string; duracao_min: number };
}) {
  const router = useRouter();
  const [titulo, setTitulo] = useState(prova.titulo);
  const [prazo, setPrazo] = useState("");
  const [duracao, setDuracao] = useState(String(prova.duracao_min));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // repovoa o formulario a cada abertura, com o prazo convertido para hora local.
  useEffect(() => {
    if (!aberto) return;
    setTitulo(prova.titulo);
    setPrazo(isoParaDatetimeLocal(prova.prazo));
    setDuracao(String(prova.duracao_min));
    setErro(null);
  }, [aberto, prova.titulo, prova.prazo, prova.duracao_min]);

  const podeSalvar =
    Boolean(titulo.trim()) && Boolean(prazo) && Number(duracao) > 0 && !salvando;

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!podeSalvar) return;
    setSalvando(true);
    setErro(null);
    try {
      const resp = await fetch(`/api/provas/${prova.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          titulo: titulo.trim(),
          // datetime-local nao tem fuso: converte a hora local para ISO em UTC.
          prazo: new Date(prazo).toISOString(),
          duracao_min: Number(duracao),
        }),
      });
      if (!resp.ok) {
        const dados = await resp.json().catch(() => ({}));
        setErro(dados.erro ?? "Não foi possível salvar a prova");
        return;
      }
      onFechar();
      router.refresh();
    } catch {
      setErro("Falha de conexão ao salvar");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Modal
      aberto={aberto}
      onFechar={onFechar}
      titulo="Editar prova"
      largura="max-w-lg"
      acoes={
        <>
          <Botao variante="outline" onClick={onFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" form="form-editar-prova" disabled={!podeSalvar}>
            {salvando ? "Salvando..." : "Salvar alterações"}
          </Botao>
        </>
      }
    >
      <form id="form-editar-prova" onSubmit={salvar}>
        <div className="mb-5">
          <Label htmlFor="editar-prova-titulo">Título</Label>
          <Input
            id="editar-prova-titulo"
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-5 mb-4">
          <div>
            <Label htmlFor="editar-prova-prazo">Prazo (data e hora)</Label>
            <Input
              id="editar-prova-prazo"
              type="datetime-local"
              value={prazo}
              onChange={(e) => setPrazo(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="editar-prova-duracao">Tempo (min)</Label>
            <Input
              id="editar-prova-duracao"
              type="number"
              min={1}
              value={duracao}
              onChange={(e) => setDuracao(e.target.value)}
              required
            />
          </div>
        </div>

        <p className="text-sm text-uea-muted border-t border-uea-border pt-4">
          As questões não mudam aqui. Para trocar assuntos ou quantidades, descarte este rascunho
          e gere outra prova.
        </p>

        {erro ? (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erro}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
