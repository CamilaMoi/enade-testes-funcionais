"use client";
// Estado "aguardando resultado" · mostrado quando o aluno abre o resultado antes do prazo.
// Nada de nota nem gabarito: so a mensagem de que o resultado libera apos o prazo, com a data.
// Full-screen claro, sem sidebar, com botao de voltar ao historico.
import { useRouter } from "next/navigation";
import { Icone } from "@/components/ui/Icone";
import { Botao } from "@/components/ui/Botao";

function formatarData(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// R6 · dois motivos de espera: o prazo ainda nao venceu, ou o prazo venceu e a prova tem
// questao discursiva sem a nota do professor (a nota da tentativa so fecha depois da correcao).
export function ResultadoAguardando({
  titulo,
  prazo,
  modo = "prazo",
}: {
  titulo: string;
  prazo: string;
  modo?: "prazo" | "correcao";
}) {
  const router = useRouter();
  const correcao = modo === "correcao";
  return (
    <div className="h-screen flex flex-col items-center justify-center bg-uea-bg px-8 text-center">
      <div className="mb-4 flex justify-center">
        <span className="w-16 h-16 rounded-full bg-uea-slate/10 text-uea-slate flex items-center justify-center">
          <Icone nome="clock" size={32} />
        </span>
      </div>
      <div className="eyebrow text-[11px] font-semibold text-uea-leaf uppercase mb-1">
        {titulo}
      </div>
      <h1 className="text-2xl font-bold mb-2">
        {correcao ? "Aguardando correção do professor" : "Aguardando resultado"}
      </h1>
      <p className="text-uea-muted max-w-md mb-1">
        {correcao
          ? "Esta prova tem questão discursiva. Sua nota fica disponível assim que o professor corrigir."
          : "O resultado e o gabarito liberam após o prazo da prova."}
      </p>
      <p className="text-uea-muted max-w-md mb-6">
        {correcao ? `Prazo encerrado em ${formatarData(prazo)}.` : `Libera em ${formatarData(prazo)}.`}
      </p>
      <Botao
        onClick={() => {
          router.push("/aluno/historico");
          router.refresh();
        }}
      >
        Voltar ao histórico
      </Botao>
    </div>
  );
}
