// Utilitario minimo de composicao de classes (evita dependencia extra).
export function cx(...partes: Array<string | false | null | undefined>): string {
  return partes.filter(Boolean).join(" ");
}

// Tamanho de arquivo legivel (usado na lista de materiais de estudo).
export function formatarTamanho(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// Data curta pt-BR a partir de ISO (dd/mm/aaaa).
export function formatarData(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

// Data e hora pt-BR a partir de ISO (dd/mm/aaaa hh:mm), no FUSO LOCAL de quem le.
// O prazo e gravado em UTC no banco; toda exibicao passa por aqui.
export function formatarDataHora(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// ISO (UTC) -> valor de <input type="datetime-local">, que NAO tem fuso e sempre representa
// hora local. Sem isso, editar um prazo mostraria a hora em UTC no formulario.
export function isoParaDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
