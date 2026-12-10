// Itens da sidebar do professor · fonte unica para todas as telas "fora da turma"
// (home de turmas, estatisticas e banco de questoes). Antes cada pagina declarava a
// propria lista, o que fazia um item novo aparecer so em algumas telas.
import type { ItemSidebar } from "@/components/ui/Sidebar";

export const ITENS_SIDEBAR_PROFESSOR: ItemSidebar[] = [
  { chave: "stats", icone: "chart", rotulo: "Estatísticas", href: "/professor/estatisticas" },
  { chave: "turmas", icone: "book", rotulo: "Turmas", href: "/professor" },
  {
    chave: "questoes",
    icone: "database",
    rotulo: "Banco de questões",
    href: "/professor/questoes",
  },
];
