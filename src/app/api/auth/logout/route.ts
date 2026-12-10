// POST /api/auth/logout · limpa o cookie de sessao.
import { NextResponse } from "next/server";
import { destruirSessao } from "@/server/auth/sessao";

export async function POST() {
  await destruirSessao();
  return NextResponse.json({ ok: true }, { status: 200 });
}
