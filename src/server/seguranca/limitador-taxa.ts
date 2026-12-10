// H3 · limitador de taxa em memoria, janela deslizante.
//
// Guarda, por chave, os instantes das tentativas dentro da janela. Uma nova tentativa e
// permitida enquanto o numero de tentativas na janela for menor que o limite; ao estourar,
// devolve ok:false com resetaEm (quando a tentativa mais antiga sai da janela).
//
// Best-effort em serverless: o estado vive na memoria da INSTANCIA, entao varias instancias
// nao compartilham contagem. Aceitavel para staging; a producao self-host da faculdade e
// single-instance, onde a contagem e efetiva.
export type ResultadoLimite = { ok: boolean; restantes: number; resetaEm: number }

export type Limitador = {
  permitir(chave: string, agora: number): ResultadoLimite
  resetar(chave: string): void
}

// Helper PURO e testavel: `agora` e injetado (ms), sem relogio real.
export function criarLimitadorTaxa(limite = 5, janelaMs = 60_000): Limitador {
  const registros = new Map<string, number[]>()

  return {
    permitir(chave: string, agora: number): ResultadoLimite {
      const inicioJanela = agora - janelaMs
      const recentes = (registros.get(chave) ?? []).filter((t) => t > inicioJanela)

      if (recentes.length >= limite) {
        registros.set(chave, recentes)
        const maisAntigo = recentes[0]
        return { ok: false, restantes: 0, resetaEm: maisAntigo + janelaMs }
      }

      recentes.push(agora)
      registros.set(chave, recentes)
      return { ok: true, restantes: limite - recentes.length, resetaEm: agora + janelaMs }
    },

    resetar(chave: string): void {
      registros.delete(chave)
    },
  }
}

// IP do cliente a partir do x-forwarded-for (primeiro IP da cadeia), com fallback claro.
export function ipDaRequisicao(req: Request): string {
  const cabecalho = req.headers.get("x-forwarded-for")
  if (!cabecalho) return "desconhecido"
  const primeiro = cabecalho.split(",")[0]?.trim()
  return primeiro || "desconhecido"
}

// Instancia compartilhada por login e cadastro (a rota entra na chave: ip + rota).
export const limitadorAuth = criarLimitadorTaxa(5, 60_000)

// Aplica o limite para uma rota de auth. Chave = ip + rota; use resetar apos sucesso para
// nao penalizar usuario legitimo que apenas repete logins validos.
export function chaveAuth(req: Request, rota: string): string {
  return `${ipDaRequisicao(req)}:${rota}`
}
