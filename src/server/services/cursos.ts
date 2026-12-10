// Servico de cursos · lista de ofertas para o select do cadastro de aluno.
import { prisma } from "@/lib/prisma";

export type OfertaPublica = {
  id: number;
  curso_nome: string;
  turno: string;
  codigo: string;
};

export async function listarOfertas(): Promise<OfertaPublica[]> {
  const ofertas = await prisma.cursoOferta.findMany({
    include: { curso: true },
    orderBy: [{ curso_id: "asc" }, { turno: "asc" }],
  });
  return ofertas.map((o) => ({
    id: o.id,
    curso_nome: o.curso.nome,
    turno: o.turno,
    codigo: o.codigo,
  }));
}
