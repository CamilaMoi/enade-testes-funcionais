// Landing · full-width, hero escuro (gradiente + malha + glow), 2 colunas com previa
// de dashboard a direita, faixa de 3 destaques embaixo. Fiel ao prototipo (index.html secao 0).
import Link from "next/link";
import { Icone } from "@/components/ui/Icone";

const barras = [
  { assunto: "Redes", pct: 78, critico: true },
  { assunto: "Banco de Dados", pct: 52, critico: false },
  { assunto: "Estruturas de Dados", pct: 41, critico: false },
];

export default function Landing() {
  return (
    <section className="relative min-h-screen flex flex-col overflow-hidden text-white">
      {/* fundo: gradiente + malha sutil + glow lime/verde */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#20372c] via-uea-dark to-[#12211a]" />
      <div
        className="absolute inset-0 opacity-[0.12]"
        style={{
          backgroundImage:
            "linear-gradient(#ffffff 1px,transparent 1px),linear-gradient(90deg,#ffffff 1px,transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage: "radial-gradient(ellipse 90% 70% at 70% 20%,#000 40%,transparent 100%)",
          WebkitMaskImage: "radial-gradient(ellipse 90% 70% at 70% 20%,#000 40%,transparent 100%)",
        }}
      />
      <div
        className="absolute -top-40 -right-40 w-[520px] h-[520px] rounded-full blur-3xl"
        style={{ background: "radial-gradient(circle,rgba(198,242,78,.25),transparent 60%)" }}
      />
      <div
        className="absolute -bottom-52 -left-32 w-[480px] h-[480px] rounded-full blur-3xl"
        style={{ background: "radial-gradient(circle,rgba(60,140,78,.35),transparent 60%)" }}
      />

      {/* header full-width */}
      <header className="relative z-10 w-full px-8 lg:px-16 py-5 flex items-center">
        <div className="flex items-center gap-2 w-1/3">
          <div className="bg-white/90 rounded-lg px-2.5 py-1 text-uea-dark font-bold text-sm">UEA</div>
        </div>
        <div className="w-1/3 text-center font-extrabold text-2xl tracking-wide">ENADE</div>
        <div className="w-1/3 flex justify-end">
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-full border border-white/30 pl-4 pr-1.5 py-1.5 text-white/90 hover:text-white hover:bg-white/10 transition"
          >
            <span className="text-sm font-medium">Entrar</span>
            <span className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center">
              <Icone nome="user" size={16} />
            </span>
          </Link>
        </div>
      </header>

      {/* hero full-width, 2 colunas */}
      <div className="relative z-10 flex-1 w-full px-8 lg:px-16 py-10 grid lg:grid-cols-2 gap-12 items-center">
        <div>
          <div className="eyebrow inline-flex items-center gap-2 text-xs font-semibold text-uea-lime uppercase mb-5 bg-white/5 border border-white/10 rounded-full px-3 py-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-uea-lime" /> Plataforma acadêmica · Tecnologia
          </div>
          <h1 className="font-display text-5xl xl:text-6xl leading-[1.05] mb-5">
            Simulados no estilo ENADE para a <span className="italic">sua turma</span>
          </h1>
          <p className="text-lg text-white/70 max-w-xl mb-8">
            Professores montam provas a partir de um banco de questões, alunos praticam cronometrado, e o
            desempenho vira insight por assunto.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/login"
              className="pl-6 pr-2 py-2 rounded-full bg-uea-lime text-uea-dark font-semibold hover:opacity-90 inline-flex items-center gap-3"
            >
              Acessar plataforma
              <span className="w-8 h-8 rounded-full bg-uea-dark text-uea-lime flex items-center justify-center">
                <Icone nome="right" size={16} />
              </span>
            </Link>
            <Link
              href="/cadastro"
              className="px-6 py-3 rounded-full border border-white/25 text-white font-semibold hover:bg-white/10"
            >
              Criar conta
            </Link>
          </div>
        </div>

        {/* previa do produto */}
        <div className="relative hidden lg:block">
          <div className="bg-white/[0.06] border border-white/15 rounded-2xl p-6 backdrop-blur-sm shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <div>
                <div className="eyebrow text-[10px] font-semibold text-uea-lime uppercase">Dashboard</div>
                <div className="font-bold text-lg">Erros por assunto</div>
              </div>
              <span className="text-xs text-white/50">P1 · 32 alunos</span>
            </div>
            <div className="space-y-4">
              {barras.map((b) => (
                <div key={b.assunto}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className={b.critico ? "text-uea-lime font-semibold" : "text-white/70"}>
                      {b.assunto}
                    </span>
                    <span className="text-white/50">{b.pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={b.critico ? "h-full bg-uea-lime" : "h-full bg-uea-leaf"}
                      style={{ width: `${b.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <div className="bg-uea-dark/60 border border-white/10 rounded-xl p-3">
                <div className="text-xs text-white/60">Média da turma</div>
                <div className="text-2xl font-extrabold">64%</div>
              </div>
              <div className="bg-uea-dark border border-uea-lime/30 rounded-xl p-3">
                <div className="eyebrow text-[9px] font-bold text-uea-lime uppercase">Prioridade</div>
                <div className="text-white/70 text-xs">Assunto crítico</div>
                <div className="text-lg font-extrabold text-uea-lime">Redes</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* faixa de destaques full-width */}
      <div className="relative z-10 w-full px-8 lg:px-16 pb-12 grid sm:grid-cols-3 gap-4">
        <div className="bg-white/[0.06] border border-white/12 rounded-2xl p-5">
          <div className="font-semibold mb-1">Banco por planilha</div>
          <div className="text-sm text-white/60">Importe questões via Excel/CSV</div>
        </div>
        <div className="bg-white/[0.06] border border-white/12 rounded-2xl p-5">
          <div className="font-semibold mb-1">Prova cronometrada</div>
          <div className="text-sm text-white/60">Prazo e tempo por simulado</div>
        </div>
        <div className="bg-white/[0.06] border border-white/12 rounded-2xl p-5">
          <div className="font-semibold mb-1">Dashboard por assunto</div>
          <div className="text-sm text-white/60">Veja onde a turma erra mais</div>
        </div>
      </div>
    </section>
  );
}
