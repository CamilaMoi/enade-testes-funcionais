// GET /api/health · healthcheck sem auth para load balancer / uptime / deploy.
// Nao toca no banco: responde rapido, barato e sem depender de conexao com o Postgres.
import { NextResponse } from "next/server";

// dynamic para nunca cachear estaticamente (a hora precisa ser do momento do request).
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ ok: true, hora: new Date().toISOString() }, { status: 200 });
}
