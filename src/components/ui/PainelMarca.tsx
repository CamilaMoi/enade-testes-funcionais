// Painel de marca escuro das telas de auth (consistente com a landing):
// gradiente verde, malha de grid sutil com mascara radial, glow lime. Portado do prototipo.
export function PainelMarca({ titulo, italico, texto }: { titulo: string; italico: string; texto: string }) {
  return (
    <div className="hidden lg:flex relative overflow-hidden flex-col justify-between text-white p-12">
      <div className="absolute inset-0 bg-gradient-to-br from-[#20372c] via-uea-dark to-[#12211a]" />
      <div
        className="absolute inset-0 opacity-[0.12]"
        style={{
          backgroundImage:
            "linear-gradient(#fff 1px,transparent 1px),linear-gradient(90deg,#fff 1px,transparent 1px)",
          backgroundSize: "56px 56px",
          maskImage: "radial-gradient(ellipse 80% 60% at 30% 15%,#000 40%,transparent 100%)",
          WebkitMaskImage: "radial-gradient(ellipse 80% 60% at 30% 15%,#000 40%,transparent 100%)",
        }}
      />
      <div
        className="absolute -bottom-40 -left-24 w-[420px] h-[420px] rounded-full blur-3xl"
        style={{ background: "radial-gradient(circle,rgba(198,242,78,.2),transparent 60%)" }}
      />
      <div className="relative z-10 flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-uea-lime text-uea-dark flex items-center justify-center font-extrabold text-xl">
          E
        </div>
        <span className="font-bold text-xl">ENADE</span>
      </div>
      <div className="relative z-10">
        <h2 className="font-display text-4xl leading-[1.1] mb-4">
          {titulo} <span className="italic">{italico}</span>.
        </h2>
        <p className="text-white/70 max-w-sm">{texto}</p>
      </div>
      <p className="relative z-10 text-white/40 text-sm">Plataforma academica · Tecnologia</p>
    </div>
  );
}
