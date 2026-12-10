// JWT httpOnly cookie de sessao · jose · 7 dias de validade
import { SignJWT, jwtVerify } from 'jose'
import { cookies } from 'next/headers'

const NOME_COOKIE = 'sessao'
const VALIDADE = '7d'

// Chave secreta da sessao.
// Regra de seguranca (H1): em PRODUCAO, JWT_SECRET e obrigatorio e precisa ser forte
// (>= 32 chars); sem isso o processo falha fechado, em vez de cair num segredo publico
// que permitiria forjar sessao. Em desenvolvimento, mantem um fallback so pra nao travar
// o fluxo local, mas avisa uma vez no console.
const FALLBACK_DEV = 'dev-secret-enade-classroom-mude-em-producao'
const TAMANHO_MINIMO = 32
let avisou = false

function obterChave() {
  const segredo = process.env.JWT_SECRET

  if (process.env.NODE_ENV === 'production') {
    if (!segredo || segredo.length < TAMANHO_MINIMO || segredo === FALLBACK_DEV) {
      throw new Error(
        'JWT_SECRET ausente ou fraco em producao. Defina JWT_SECRET com pelo menos ' +
          `${TAMANHO_MINIMO} caracteres aleatorios (ex: openssl rand -base64 48).`,
      )
    }
    return new TextEncoder().encode(segredo)
  }

  if (!segredo && !avisou) {
    console.warn(
      '[auth] JWT_SECRET nao definido; usando fallback de desenvolvimento. ' +
        'Defina JWT_SECRET no .env antes de qualquer deploy.',
    )
    avisou = true
  }
  return new TextEncoder().encode(segredo ?? FALLBACK_DEV)
}

export type PayloadSessao = {
  sub: string       // usuario.id como string
  nome: string
  email: string
  tipo: 'aluno' | 'professor'
}

export async function criarSessao(payload: PayloadSessao): Promise<void> {
  const token = await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(VALIDADE)
    .sign(obterChave())

  const loja = await cookies()
  loja.set(NOME_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7, // 7 dias em segundos
  })
}

export async function lerSessao(): Promise<PayloadSessao | null> {
  const loja = await cookies()
  const cookie = loja.get(NOME_COOKIE)
  if (!cookie) return null

  try {
    const { payload } = await jwtVerify(cookie.value, obterChave())
    return payload as unknown as PayloadSessao
  } catch {
    return null
  }
}

export async function destruirSessao(): Promise<void> {
  const loja = await cookies()
  loja.delete(NOME_COOKIE)
}
