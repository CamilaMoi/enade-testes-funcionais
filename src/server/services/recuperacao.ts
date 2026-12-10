// Recuperacao de senha · regra de negocio pura + servico com dependencias injetadas.
// Segredo de seguranca: o banco guarda SEMPRE o hash sha256 do token, nunca o valor cru; o
// valor cru vive so no link do email. Token expira e e single-use.
import crypto from "crypto";

// Validade do token em minutos (link de recuperacao dura 60 min).
export const VALIDADE_MIN = 60;

// Token aleatorio forte: 32 bytes em base64url (~43 chars, sem padding). Vai so no email.
export function gerarTokenRecuperacao(): string {
  return crypto.randomBytes(32).toString("base64url");
}

// Hash deterministico (sha256 hex) usado como o que fica no banco. Deterministico para permitir
// buscar o registro pelo hash na hora de redefinir.
export function hashToken(tokenCru: string): string {
  return crypto.createHash("sha256").update(tokenCru).digest("hex");
}

// Puro e testavel: `agora` injetado, sem relogio real.
export function tokenExpirado(expiraEm: Date, agora: Date): boolean {
  return agora.getTime() > expiraEm.getTime();
}

// Erro tipado: carrega o status HTTP que o handler deve devolver.
export class ErroRecuperacao extends Error {
  status: number;
  constructor(mensagem: string, status: number) {
    super(mensagem);
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Servico com dependencias injetadas (testavel sem banco nem HTTP).
// A rota concreta injeta prisma + camada de email; os testes injetam fakes.
// ---------------------------------------------------------------------------

export type MensagemEmail = {
  para: string;
  assunto: string;
  texto: string;
  html?: string;
};

export type DepsSolicitar = {
  buscarUsuarioPorEmail: (email: string) => Promise<{ id: number; email: string } | null>;
  invalidarTokensAnteriores: (usuarioId: number) => Promise<void>;
  salvarToken: (usuarioId: number, tokenHash: string, expiraEm: Date) => Promise<void>;
  enviarEmail: (msg: MensagemEmail) => Promise<void>;
  appUrl: string;
  agora?: () => Date;
  gerarToken?: () => string;
};

// Anti-enumeracao: SEMPRE resolve { ok: true }, exista ou nao a conta. So quando existe e que
// gera token, persiste o hash, invalida os anteriores e dispara o email com o link.
export async function solicitarRecuperacao(
  email: string,
  deps: DepsSolicitar,
): Promise<{ ok: true }> {
  const usuario = await deps.buscarUsuarioPorEmail(email);
  if (usuario) {
    const agora = (deps.agora ?? (() => new Date()))();
    const tokenCru = (deps.gerarToken ?? gerarTokenRecuperacao)();
    const expiraEm = new Date(agora.getTime() + VALIDADE_MIN * 60 * 1000);

    await deps.invalidarTokensAnteriores(usuario.id);
    await deps.salvarToken(usuario.id, hashToken(tokenCru), expiraEm);

    const link = `${deps.appUrl}/redefinir-senha?token=${encodeURIComponent(tokenCru)}`;
    await deps.enviarEmail({
      para: usuario.email,
      assunto: "Recuperacao de senha · ENADE Classroom",
      texto:
        "Voce (ou alguem) pediu a redefinicao da sua senha no ENADE Classroom.\n\n" +
        `Abra este link para escolher uma nova senha (expira em ${VALIDADE_MIN} minutos):\n${link}\n\n` +
        "Se nao foi voce, ignore este email; sua senha continua a mesma.",
      html:
        `<p>Voce (ou alguem) pediu a redefinicao da sua senha no ENADE Classroom.</p>` +
        `<p>Abra este link para escolher uma nova senha (expira em ${VALIDADE_MIN} minutos):</p>` +
        `<p><a href="${link}">${link}</a></p>` +
        `<p>Se nao foi voce, ignore este email; sua senha continua a mesma.</p>`,
    });
  }
  return { ok: true };
}

export type DepsRedefinir = {
  buscarTokenPorHash: (
    tokenHash: string,
  ) => Promise<{ id: number; usuario_id: number; expira_em: Date; usado_em: Date | null } | null>;
  atualizarSenha: (usuarioId: number, senhaHash: string) => Promise<void>;
  marcarUsado: (tokenId: number, quando: Date) => Promise<void>;
  invalidarOutrosTokens: (usuarioId: number, exetoTokenId: number) => Promise<void>;
  hashSenha: (senha: string) => Promise<string>;
  agora?: () => Date;
};

// Redefine a senha a partir do token cru. Valida: existe (por hash), nao usado, nao expirado.
// Ok: troca a senha, marca usado e invalida os outros tokens do usuario. So devolve o minimo
// necessario nos erros (400), sem revelar detalhe alem disso.
export async function redefinirSenha(
  tokenCru: string,
  senhaNova: string,
  deps: DepsRedefinir,
): Promise<{ ok: true }> {
  const registro = await deps.buscarTokenPorHash(hashToken(tokenCru));
  if (!registro || registro.usado_em) {
    throw new ErroRecuperacao("Link invalido ou ja utilizado. Peca a recuperacao de novo.", 400);
  }
  const agora = (deps.agora ?? (() => new Date()))();
  if (tokenExpirado(registro.expira_em, agora)) {
    throw new ErroRecuperacao("Link expirado. Peca a recuperacao de novo.", 400);
  }

  const senhaHash = await deps.hashSenha(senhaNova);
  await deps.atualizarSenha(registro.usuario_id, senhaHash);
  await deps.marcarUsado(registro.id, agora);
  await deps.invalidarOutrosTokens(registro.usuario_id, registro.id);
  return { ok: true };
}
