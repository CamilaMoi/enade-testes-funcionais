// Avatar · foto do perfil quando existe (R4), senao o circulo verde UEA com a inicial do nome.
// A foto vem por rota autenticada (/api/perfil/foto/:usuarioId), nunca por caminho de arquivo.
// `versao` quebra o cache do <img> depois de trocar/remover a foto na tela de perfil.
import { cx } from "@/lib/utils";

type Props = {
  nome: string;
  usuarioId?: number;
  temFoto?: boolean;
  versao?: number;
  className?: string;
};

export function Avatar({ nome, usuarioId, temFoto, versao = 0, className }: Props) {
  const base = "w-10 h-10 rounded-full shrink-0";

  if (temFoto && usuarioId) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/perfil/foto/${usuarioId}?v=${versao}`}
        alt={nome}
        title={nome}
        className={cx(base, "object-cover border border-uea-border bg-uea-bg", className)}
      />
    );
  }

  const inicial = (nome?.trim()?.[0] ?? "?").toUpperCase();
  return (
    <div
      className={cx(
        base,
        "bg-uea-leaf text-white flex items-center justify-center font-semibold",
        className,
      )}
      title={nome}
      aria-label={nome}
    >
      {inicial}
    </div>
  );
}
