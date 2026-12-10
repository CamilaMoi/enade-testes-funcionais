"use client";
// Home real do professor · grid de turmas (largura cheia), estados com/vazio, FAB "+" que
// abre modal de criar turma (select de materia via /api/materias, campo periodo, botao
// "Gerar codigo" que preenche um preview no cliente · o servidor gera o definitivo).
// Card com menu "..." (excluir turma, com modal de confirmacao destrutiva). Contrato v1.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Cartao } from "@/components/ui/Cartao";
import { Icone } from "@/components/ui/Icone";
import { Botao } from "@/components/ui/Botao";
import { BotaoCopiar } from "@/components/ui/BotaoCopiar";
import { Modal } from "@/components/ui/Modal";
import { Fab } from "@/components/ui/Fab";
import { Label, Input, Select } from "@/components/ui/Campo";
import { MenuOpcoes, ItemMenu } from "@/components/ui/MenuOpcoes";

type Turma = {
  id: number;
  materia: { nome: string; codigo: string };
  periodo: string;
  codigo_convite?: string;
  qtd_provas: number;
};
type Materia = { id: number; nome: string; codigo: string };

export function HomeTurmasProfessor() {
  const router = useRouter();
  const [turmas, setTurmas] = useState<Turma[]>([]);
  const [materias, setMaterias] = useState<Materia[]>([]);
  const [carregando, setCarregando] = useState(true);

  const [modalCriar, setModalCriar] = useState(false);
  const [materiaId, setMateriaId] = useState("");
  const [periodo, setPeriodo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const [aExcluir, setAExcluir] = useState<Turma | null>(null);
  const [erroExcluir, setErroExcluir] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState(false);

  // edicao da turma (onda 1: so o periodo · a materia nao muda)
  const [aEditar, setAEditar] = useState<Turma | null>(null);
  const [periodoEditar, setPeriodoEditar] = useState("");
  const [erroEditar, setErroEditar] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function carregar() {
    setCarregando(true);
    try {
      const [rt, rm] = await Promise.all([fetch("/api/turmas"), fetch("/api/materias")]);
      if (rt.ok) setTurmas(await rt.json());
      if (rm.ok) setMaterias(await rm.json());
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    carregar();
  }, []);

  function abrirCriar() {
    setErro(null);
    setMateriaId("");
    setPeriodo("");
    setModalCriar(true);
  }

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setEnviando(true);
    try {
      const res = await fetch("/api/turmas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ materia_id: Number(materiaId), periodo }),
      });
      const dados = await res.json();
      if (!res.ok) {
        setErro(dados.erro ?? "Não foi possível criar a turma");
        return;
      }
      setModalCriar(false);
      await carregar();
      router.refresh();
    } catch {
      setErro("Falha de conexão");
    } finally {
      setEnviando(false);
    }
  }

  function abrirEditar(turma: Turma) {
    setAEditar(turma);
    setPeriodoEditar(turma.periodo);
    setErroEditar(null);
  }

  function fecharEditar() {
    if (salvando) return;
    setAEditar(null);
    setErroEditar(null);
  }

  async function salvarEdicao(e: React.FormEvent) {
    e.preventDefault();
    if (!aEditar) return;
    setErroEditar(null);
    setSalvando(true);
    try {
      const res = await fetch(`/api/turmas/${aEditar.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ periodo: periodoEditar }),
      });
      const dados = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErroEditar(dados?.erro ?? "Não foi possível salvar a turma");
        return;
      }
      setAEditar(null);
      await carregar();
      router.refresh();
    } catch {
      setErroEditar("Falha de conexão");
    } finally {
      setSalvando(false);
    }
  }

  async function excluir() {
    if (!aExcluir) return;
    setErroExcluir(null);
    setExcluindo(true);
    try {
      const res = await fetch(`/api/turmas/${aExcluir.id}`, { method: "DELETE" });
      if (!res.ok) {
        const dados = await res.json().catch(() => ({}));
        setErroExcluir(dados.erro ?? "Não foi possível excluir a turma");
        return;
      }
      setTurmas((atual) => atual.filter((t) => t.id !== aExcluir.id));
      setAExcluir(null);
      router.refresh();
    } finally {
      setExcluindo(false);
    }
  }

  return (
    <div className="w-full">
      {carregando ? (
        <p className="text-uea-muted">Carregando turmas...</p>
      ) : turmas.length === 0 ? (
        <Cartao className="text-center py-20">
          <div className="mb-3 flex justify-center text-uea-muted">
            <Icone nome="book" size={46} />
          </div>
          <p className="font-semibold text-lg">Ainda não há nenhuma turma</p>
          <p className="text-uea-muted mt-1 mb-6">
            Crie sua primeira turma pra começar a montar provas.
          </p>
          <div className="flex justify-center">
            <Botao onClick={abrirCriar}>Criar turma</Botao>
          </div>
        </Cartao>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {turmas.map((t) => (
            <div
              key={t.id}
              onClick={() => router.push(`/professor/turmas/${t.id}`)}
              role="button"
              // nome acessivel estavel do card (materia + periodo): abre a turma no Enter
              // e da um alvo unico para leitor de tela e para o e2e.
              aria-label={`Turma ${t.materia.nome} · período ${t.periodo}`}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter") router.push(`/professor/turmas/${t.id}`);
              }}
              className="relative bg-white border border-uea-border rounded-2xl p-5 hover:shadow-md transition cursor-pointer"
            >
              <div className="absolute top-3 right-3">
                <MenuOpcoes>
                  <ItemMenu onClick={() => abrirEditar(t)}>Editar</ItemMenu>
                  <ItemMenu destrutivo onClick={() => setAExcluir(t)}>
                    Excluir turma
                  </ItemMenu>
                </MenuOpcoes>
              </div>
              <div className="text-xs font-semibold text-uea-leaf">{t.materia.codigo}</div>
              <div className="font-semibold text-lg mb-2 pr-6">{t.materia.nome}</div>
              <div className="text-sm text-uea-muted flex items-center gap-1.5 flex-wrap">
                <span>{t.qtd_provas} prova(s)</span>
                {t.codigo_convite ? (
                  <>
                    <span>
                      · convite <b className="text-uea-text">{t.codigo_convite}</b>
                    </span>
                    <BotaoCopiar
                      texto={t.codigo_convite}
                      rotulo={`Copiar código de convite de ${t.materia.nome}`}
                    />
                  </>
                ) : null}
              </div>
              <div className="mt-4 flex gap-2">
                <span className="text-xs px-2 py-1 rounded bg-uea-bg border border-uea-border">
                  {t.periodo}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      <Fab aria-label="Criar turma" title="Criar turma" onClick={abrirCriar} />

      {/* Modal criar turma */}
      <Modal
        aberto={modalCriar}
        onFechar={() => setModalCriar(false)}
        titulo="Criar turma"
        acoes={
          <>
            <Botao variante="outline" onClick={() => setModalCriar(false)}>
              Cancelar
            </Botao>
            <Botao type="submit" form="form-criar-turma" disabled={enviando}>
              {enviando ? "Criando..." : "Criar turma"}
            </Botao>
          </>
        }
      >
        <form id="form-criar-turma" onSubmit={criar}>
          <p className="text-uea-muted mb-4">
            Escolha a matéria e o período. O código de convite que os alunos usam é gerado ao criar
            a turma.
          </p>
          <div className="mb-3">
            <Label htmlFor="materia">Matéria</Label>
            <Select
              id="materia"
              value={materiaId}
              onChange={(e) => setMateriaId(e.target.value)}
              required
            >
              <option value="" disabled>
                Selecione a matéria
              </option>
              {materias.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nome} ({m.codigo})
                </option>
              ))}
            </Select>
          </div>
          <div className="mb-3">
            <Label htmlFor="periodo">Período</Label>
            <Input
              id="periodo"
              placeholder="ex: 2026.2"
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value)}
              required
            />
          </div>
          <p className="mb-1 text-sm text-uea-muted">
            O código de convite é gerado automaticamente ao criar a turma e aparece no cartão dela, com botão de copiar.
          </p>
          {erro ? (
            <p role="alert" className="mt-3 text-sm text-red-600">
              {erro}
            </p>
          ) : null}
        </form>
      </Modal>

      {/* Modal editar turma (onda 1: so o periodo) */}
      <Modal
        aberto={aEditar !== null}
        onFechar={fecharEditar}
        titulo="Editar turma"
        acoes={
          <>
            <Botao variante="outline" onClick={fecharEditar} disabled={salvando}>
              Cancelar
            </Botao>
            <Botao type="submit" form="form-editar-turma" disabled={salvando}>
              {salvando ? "Salvando..." : "Salvar"}
            </Botao>
          </>
        }
      >
        <form id="form-editar-turma" onSubmit={salvarEdicao}>
          <p className="text-uea-muted mb-4">
            A matéria de uma turma não muda: provas, questões e inscrições já estão amarradas a
            ela. Se você quer outra matéria, crie outra turma.
          </p>
          <div className="mb-1">
            <Label htmlFor="materia-editar">Matéria</Label>
            <Input
              id="materia-editar"
              value={
                aEditar ? `${aEditar.materia.nome} (${aEditar.materia.codigo})` : ""
              }
              readOnly
              disabled
              className="bg-uea-bg"
            />
          </div>
          <div className="mt-3">
            <Label htmlFor="periodo-editar">Período</Label>
            <Input
              id="periodo-editar"
              aria-label="Período"
              placeholder="ex: 2026.2"
              value={periodoEditar}
              onChange={(e) => setPeriodoEditar(e.target.value)}
              required
            />
          </div>
          {erroEditar ? (
            <p role="alert" className="mt-3 text-sm text-red-600">
              {erroEditar}
            </p>
          ) : null}
        </form>
      </Modal>

      {/* Modal confirmar exclusao */}
      <Modal
        aberto={aExcluir !== null}
        onFechar={() => {
          setAExcluir(null);
          setErroExcluir(null);
        }}
        titulo="Excluir turma?"
        acoes={
          <>
            <Botao
              variante="outline"
              onClick={() => {
                setAExcluir(null);
                setErroExcluir(null);
              }}
            >
              Cancelar
            </Botao>
            <Botao variante="destrutivo" onClick={excluir} disabled={excluindo}>
              {excluindo ? "Excluindo..." : "Excluir turma"}
            </Botao>
          </>
        }
      >
        <p className="text-uea-muted">
          A turma <b className="text-uea-text">{aExcluir?.materia.nome}</b> e suas inscrições serão
          removidas. Essa ação não pode ser desfeita.
        </p>
        {erroExcluir ? (
          <p role="alert" className="mt-3 text-sm text-red-600">
            {erroExcluir}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
