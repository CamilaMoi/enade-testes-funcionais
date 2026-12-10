// Servico de Historico (regra de negocio pura, testavel sem HTTP).
// GET /api/historico (aluno): turmas em que o aluno participa OU participou (mesmo com a
// inscricao cancelada, desde que exista tentativa), com as provas que ele FEZ (tentativas).
// AUTORIDADE DO SERVIDOR: a nota so aparece quando o prazo da prova ja venceu; antes disso
// vem null ("aguardando prazo"). Nada de nota/gabarito antes do prazo (regra transversal).
import { prisma } from "@/lib/prisma";

// prova feita pelo aluno numa turma. nota null = prazo ainda aberto (nao liberou).
export type ProvaHistorico = {
  tentativa_id: number;
  titulo: string;
  nota: number | null; // null enquanto o prazo nao venceu
  prazo: string; // ISO
  entregue_em: string | null; // ISO ou null (tentativa ainda em andamento)
  // R6 · prazo vencido, prova entregue e ainda sem nota = discursiva esperando o professor.
  aguardando_correcao: boolean;
};

export type TurmaHistorico = {
  turma: { id: number; materia_nome: string; codigo: string };
  provas: ProvaHistorico[];
};

// obterHistorico(alunoId): agrupa as tentativas do aluno por turma.
// Inclui turmas de inscricao cancelada, contanto que haja tentativa (o aluno participou).
export async function obterHistorico(alunoId: number): Promise<TurmaHistorico[]> {
  // toda tentativa do aluno, com a prova, a turma e a materia (para agrupar e rotular).
  const tentativas = await prisma.tentativa.findMany({
    where: { aluno_id: alunoId },
    include: {
      prova: {
        include: {
          turma: { include: { materia: { select: { nome: true, codigo: true } } } },
        },
      },
    },
    orderBy: { iniciada_em: "desc" },
  });

  const agora = Date.now();
  // turma_id -> agregado
  const porTurma = new Map<number, TurmaHistorico>();

  for (const t of tentativas) {
    const turma = t.prova.turma;
    const prazoVencido = t.prova.prazo.getTime() <= agora;

    const grupo = porTurma.get(turma.id) ?? {
      turma: {
        id: turma.id,
        materia_nome: turma.materia.nome,
        codigo: turma.materia.codigo,
      },
      provas: [],
    };
    grupo.provas.push({
      tentativa_id: t.id,
      titulo: t.prova.titulo,
      // nota so aparece pos-prazo (autoridade do servidor); antes disso null.
      nota: prazoVencido && t.nota != null ? Number(t.nota) : null,
      prazo: t.prova.prazo.toISOString(),
      entregue_em: t.entregue_em ? t.entregue_em.toISOString() : null,
      aguardando_correcao: prazoVencido && t.entregue_em != null && t.nota == null,
    });
    porTurma.set(turma.id, grupo);
  }

  return Array.from(porTurma.values());
}

// Detalhe de UMA turma no historico (provas feitas nela). Reusa o agregado geral e filtra;
// devolve null se o aluno nao tem nenhuma tentativa nessa turma (nada a mostrar).
export async function obterHistoricoTurma(
  alunoId: number,
  turmaId: number,
): Promise<TurmaHistorico | null> {
  const todo = await obterHistorico(alunoId);
  return todo.find((g) => g.turma.id === turmaId) ?? null;
}
