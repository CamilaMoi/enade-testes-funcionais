// Singleton do PrismaClient, serverless-safe (H2).
//
// Em serverless (ex: Vercel) cada invocacao pode importar o modulo de novo e, sem cache,
// abrir uma conexao nova a cada request, estourando o limite do Postgres. Por isso o client
// e cacheado no globalThis em TODOS os ambientes (nao so em dev): invocacoes quentes reusam
// a mesma instancia.
//
// A connection string DEVE apontar para um pooler (Neon pooler / PgBouncer) via DATABASE_URL
// em producao serverless. Isso e operacional (variavel de ambiente), nao codigo: aqui apenas
// garantimos o reuso da instancia dentro do processo.
import { PrismaClient } from '@prisma/client'

// Helper PURO e testavel: retorna o client cacheado em `store`, criando-o uma unica vez via
// `criar` e reusando nas chamadas seguintes. Sem side effect de modulo, sem globalThis,
// para poder ser exercitado em teste de unidade com um store injetado.
export function obterClientePrisma(
  store: Record<string, unknown>,
  criar: () => PrismaClient,
): PrismaClient {
  if (!store.prisma) {
    store.prisma = criar()
  }
  return store.prisma as PrismaClient
}

const globalForPrisma = globalThis as unknown as Record<string, unknown>

export const prisma = obterClientePrisma(
  globalForPrisma,
  () =>
    new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
    }),
)
