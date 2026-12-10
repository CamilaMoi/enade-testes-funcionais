"use client";
// Aba "Alunos" (professor) · R1 dos gaps mapeados, item 1.
// Lista quem esta inscrito na turma (ativos primeiro, cancelados marcados) e acao
// "Remover da turma" (modal destrutivo).
// R3 (item 17 · volume): a busca e a paginacao passaram para o SERVIDOR. Com 45 inscritos a
// lista inteira vinha em cada carregamento e o filtro rodava no client; agora sao 20 por
// pagina e o termo de busca vai no query string (com debounce pra nao disparar um GET por
// tecla). Consome o contrato v1.9: GET /api/turmas/:id/alunos?busca=&pagina= devolvendo
// { alunos, total, ativos, pagina, paginas, por_pagina }.
// Nada de Prisma na UI.
import { useCallback, useEffect, useState } from "react";
import { Botao } from "@/components/ui/Botao";
import { Cartao } from "@/components/ui/Cartao";
import { Input, Label } from "@/components/ui/Campo";
import { Eyebrow } from "@/components/ui/Eyebrow";
import { Icone } from "@/components/ui/Icone";
import { Modal } from "@/components/ui/Modal";
import { formatarData } from "@/lib/utils";

type AlunoDaTurma = {
  usuario_id: number;
  nome: string;
  matricula: string;
  curso_oferta_codigo: string;
  inscrito_em: string;
  status: "ativa" | "cancelada";
};

type ListaAlunos = {
  alunos: AlunoDaTurma[];
  total: number;
  ativos: number;
  pagina: number;
  paginas: number;
  por_pagina: number;
};

const VAZIA: ListaAlunos = { alunos: [], total: 0, ativos: 0, pagina: 1, paginas: 1, por_pagina: 20 };
// espera antes de consultar o servidor enquanto ela digita na busca.
const ESPERA_BUSCA_MS = 300;

export function AbaAlunosTurma({ turmaId }: { turmaId: number }) {
  const [lista, setLista] = useState<ListaAlunos>(VAZIA);
  const [carregando, setCarregando] = useState(true);
  const [busca, setBusca] = useState("");
  // termo efetivamente enviado ao servidor (busca com debounce).
  const [termo, setTermo] = useState("");
  const [pagina, setPagina] = useState(1);

  const [aRemover, setARemover] = useState<AlunoDaTurma | null>(null);
  const [removendo, setRemovendo] = useState(false);
  const [erroRemover, setErroRemover] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const parametros = new URLSearchParams({ pagina: String(pagina) });
      if (termo.trim() !== "") parametros.set("busca", termo.trim());
      const resp = await fetch(`/api/turmas/${turmaId}/alunos?${parametros}`, {
        cache: "no-store",
      });
      if (resp.ok) setLista((await resp.json()) as ListaAlunos);
    } finally {
      setCarregando(false);
    }
  }, [turmaId, termo, pagina]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // debounce da busca: digitar nao dispara um GET por tecla, e todo termo novo volta a pagina 1.
  useEffect(() => {
    const id = setTimeout(() => {
      setTermo(busca);
      setPagina(1);
    }, ESPERA_BUSCA_MS);
    return () => clearTimeout(id);
  }, [busca]);

  const { alunos: filtrados, ativos } = lista;
  const buscando = termo.trim() !== "";

  async function remover() {
    if (!aRemover) return;
    setRemovendo(true);
    setErroRemover(null);
    try {
      const resp = await fetch(`/api/turmas/${turmaId}/alunos/${aRemover.usuario_id}`, {
        method: "DELETE",
      });
      if (!resp.ok) {
        const dados = await resp.json().catch(() => ({}));
        setErroRemover(dados?.erro ?? "Não foi possível remover o aluno");
        return;
      }
      setARemover(null);
      await carregar();
    } catch {
      setErroRemover("Falha de conexão ao remover");
    } finally {
      setRemovendo(false);
    }
  }

  return (
    <div className="w-full">
      <Eyebrow>Alunos</Eyebrow>
      <h3 className="font-bold text-xl mb-1">Inscritos na turma</h3>
      <p className="text-sm text-uea-muted mb-6">
        {ativos} aluno(s) com inscrição ativa. Quem entra pelo código de convite aparece aqui.
        Remover cancela a inscrição: o aluno deixa de ver a turma, e as provas que já fez
        continuam no histórico dele.
      </p>

      <Cartao>
        <div className="mb-4 max-w-md">
          <Label htmlFor="busca-aluno">Buscar</Label>
          <Input
            id="busca-aluno"
            aria-label="Buscar aluno"
            placeholder="Nome ou matrícula"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>

        {carregando && filtrados.length === 0 ? (
          <p className="text-sm text-uea-muted">Carregando alunos...</p>
        ) : !buscando && lista.total === 0 ? (
          <div className="text-center py-12">
            <div className="mb-3 flex justify-center text-uea-muted">
              <Icone nome="users" size={40} />
            </div>
            <p className="font-semibold">Nenhum aluno inscrito ainda</p>
            <p className="text-uea-muted text-sm mt-1">
              Passe o código de convite da turma para os alunos entrarem.
            </p>
          </div>
        ) : filtrados.length === 0 ? (
          <p className="text-sm text-uea-muted py-6">
            Nenhum aluno encontrado para <b className="text-uea-text">{busca}</b>.
          </p>
        ) : (
          <ul className="space-y-3">
            {filtrados.map((a) => (
              <li
                key={a.usuario_id}
                className="border border-uea-border rounded-xl px-4 py-3 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">{a.nome}</div>
                  <div className="text-sm text-uea-muted">
                    {a.matricula} · {a.curso_oferta_codigo} · entrou em{" "}
                    {formatarData(a.inscrito_em)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {a.status === "cancelada" ? (
                    <span className="text-xs px-2.5 py-1 rounded-full bg-uea-bg border border-uea-border text-uea-muted">
                      Saiu da turma
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setARemover(a)}
                      aria-label={`Remover ${a.nome} da turma`}
                      className="text-sm font-semibold rounded-xl border border-uea-border text-red-600 px-4 py-2 hover:bg-red-50"
                    >
                      Remover da turma
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Paginacao (some quando cabe tudo numa pagina). Contador sempre visivel quando ha
            resultado: com 45 inscritos, saber "1-20 de 45" importa mais que a lista rolar. */}
        {lista.total > 0 ? (
          <div className="mt-5 pt-4 border-t border-uea-border flex items-center justify-between gap-4 flex-wrap">
            <span className="text-sm text-uea-muted tabular-nums" role="status">
              {(lista.pagina - 1) * lista.por_pagina + 1}
              {"-"}
              {Math.min(lista.pagina * lista.por_pagina, lista.total)} de {lista.total}
              {buscando ? " encontrados" : " inscritos"}
            </span>
            {lista.paginas > 1 ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPagina((p) => Math.max(1, p - 1))}
                  disabled={lista.pagina <= 1 || carregando}
                  className="text-sm font-semibold rounded-xl border border-uea-border px-4 py-2 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-uea-bg"
                >
                  Anterior
                </button>
                <span className="text-sm text-uea-muted tabular-nums">
                  Página {lista.pagina} de {lista.paginas}
                </span>
                <button
                  type="button"
                  onClick={() => setPagina((p) => Math.min(lista.paginas, p + 1))}
                  disabled={lista.pagina >= lista.paginas || carregando}
                  className="text-sm font-semibold rounded-xl border border-uea-border px-4 py-2 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-uea-bg"
                >
                  Próxima
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Cartao>

      <Modal
        aberto={aRemover !== null}
        onFechar={() => {
          if (!removendo) {
            setARemover(null);
            setErroRemover(null);
          }
        }}
        titulo="Remover da turma?"
        acoes={
          <>
            <Botao
              variante="outline"
              className="text-sm px-4 py-2"
              disabled={removendo}
              onClick={() => {
                setARemover(null);
                setErroRemover(null);
              }}
            >
              Cancelar
            </Botao>
            <Botao
              variante="destrutivo"
              className="text-sm px-4 py-2"
              onClick={remover}
              disabled={removendo}
            >
              {removendo ? "Removendo..." : "Remover da turma"}
            </Botao>
          </>
        }
      >
        <p className="text-uea-muted">
          <b className="text-uea-text">{aRemover?.nome}</b> deixa de ver esta turma e as provas
          dela. O que já foi entregue continua no histórico. Para voltar, o aluno precisa entrar
          de novo com o código de convite.
        </p>
        {erroRemover ? (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erroRemover}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
