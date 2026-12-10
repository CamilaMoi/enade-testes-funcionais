// Guards de perfil: exigirAluno, exigirProfessor, usuarioAtual
import { NextResponse } from 'next/server'
import { lerSessao, type PayloadSessao } from './sessao'

export async function usuarioAtual(): Promise<PayloadSessao | null> {
  return lerSessao()
}

export async function exigirAluno(): Promise<PayloadSessao | NextResponse> {
  const sessao = await lerSessao()
  if (!sessao) {
    return NextResponse.json({ erro: 'Nao autenticado' }, { status: 401 })
  }
  if (sessao.tipo !== 'aluno') {
    return NextResponse.json({ erro: 'Acesso restrito a alunos' }, { status: 403 })
  }
  return sessao
}

export async function exigirProfessor(): Promise<PayloadSessao | NextResponse> {
  const sessao = await lerSessao()
  if (!sessao) {
    return NextResponse.json({ erro: 'Nao autenticado' }, { status: 401 })
  }
  if (sessao.tipo !== 'professor') {
    return NextResponse.json({ erro: 'Acesso restrito a professores' }, { status: 403 })
  }
  return sessao
}

// Type guard para distinguir sessao de resposta de erro
export function ehNextResponse(valor: unknown): valor is NextResponse {
  return valor instanceof NextResponse
}
