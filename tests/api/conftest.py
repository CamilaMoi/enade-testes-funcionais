"""Fixtures da suíte de testes de API (pytest + requests) do ENADE Classroom.

Preparação de dados copiada da lógica dos specs Playwright (tests/e2e/tentativas.spec.ts,
questoes-import-fixtures.spec.ts): login via POST /api/auth/login, turma seed TEC-301,
prova criada e publicada via API, aluna inscrita pelo código de convite.

Independência: cada teste cria a SUA prova (título com uuid) e o seu CSV (enunciados com
uuid), então os testes rodam em qualquer ordem e a suíte pode ser repetida sem limpar o banco.
Nenhum time.sleep.
"""
import os
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import requests

BASE_URL = os.environ.get("API_BASE_URL", "http://localhost:3100").rstrip("/")
DIR_DADOS = Path(__file__).parent / "dados"

# Credenciais do seed de desenvolvimento (prisma/seed) — não são segredo de produção.
SENHA_SEED = "senha123"
EMAIL_PROF = "prof@uea.edu.br"
EMAIL_ALUNA = "aluna@uea.edu.br"
CODIGO_MATERIA_TURMA = "TEC-301"
TIMEOUT = 15


def url(caminho: str) -> str:
    return f"{BASE_URL}{caminho}"


def _liberar_cookie_em_http(sessao: requests.Session) -> None:
    """O app em NODE_ENV=production marca o cookie `sessao` como Secure.

    O cookiejar do Python não envia cookie Secure por http://, então em ambiente local
    (http://localhost) o cookie é rebaixado para não-Secure só no cliente de teste.
    """
    for cookie in sessao.cookies:
        cookie.secure = False


def fazer_login(identificador: str, senha: str = SENHA_SEED) -> requests.Session:
    """Abre uma sessão autenticada; falha o setup se o login não der 200."""
    s = requests.Session()
    r = s.post(url("/api/auth/login"), json={"identificador": identificador, "senha": senha}, timeout=TIMEOUT)
    assert r.status_code == 200, f"login de {identificador} falhou: {r.status_code} {r.text}"
    _liberar_cookie_em_http(s)
    return s


@pytest.fixture(scope="session", autouse=True)
def servidor_no_ar():
    """Aborta a suíte cedo, com mensagem clara, se o servidor não responder."""
    try:
        r = requests.get(url("/api/health"), timeout=TIMEOUT)
    except requests.RequestException as e:  # pragma: no cover
        pytest.exit(f"Servidor indisponível em {BASE_URL}: {e}", returncode=3)
    if r.status_code != 200:
        pytest.exit(f"/api/health respondeu {r.status_code} em {BASE_URL}", returncode=3)


@pytest.fixture(scope="session")
def sessao_professor() -> requests.Session:
    """Sessão logada do professor seed (1 login na suíte inteira)."""
    s = fazer_login(EMAIL_PROF)
    yield s
    s.close()


@pytest.fixture(scope="session")
def turma_seed(sessao_professor) -> dict:
    """Turma seed TEC-301 do professor (id + código de convite), descoberta pela API."""
    r = sessao_professor.get(url("/api/turmas"), timeout=TIMEOUT)
    assert r.status_code == 200, r.text
    turmas = r.json()
    turma = next((t for t in turmas if t["materia"]["codigo"] == CODIGO_MATERIA_TURMA), turmas[0])
    return turma


@pytest.fixture(scope="session")
def assunto_seed(sessao_professor) -> dict:
    """Assunto do curso 1 com mais questões (pool para sortear a prova)."""
    r = sessao_professor.get(url("/api/assuntos"), params={"curso_id": 1}, timeout=TIMEOUT)
    assert r.status_code == 200, r.text
    assuntos = r.json()
    assert assuntos, "seed sem assuntos no curso 1"
    return max(assuntos, key=lambda a: a["qtd_questoes"])


@pytest.fixture(scope="session")
def sessao_aluna(turma_seed) -> requests.Session:
    """Sessão logada da aluna seed, garantidamente inscrita (ativa) na turma seed."""
    s = fazer_login(EMAIL_ALUNA)
    r = s.post(url("/api/turmas/entrar"), json={"codigo_convite": turma_seed["codigo_convite"]}, timeout=TIMEOUT)
    assert r.status_code in (200, 201), f"inscrição da aluna falhou: {r.status_code} {r.text}"
    yield s
    s.close()


@pytest.fixture
def sufixo_unico() -> str:
    """Sufixo único por teste, usado em títulos/enunciados para isolar os dados."""
    return uuid.uuid4().hex[:10]


@pytest.fixture
def prova_publicada(sessao_professor, turma_seed, assunto_seed, sufixo_unico) -> dict:
    """Cria e publica uma prova NOVA (3 questões, 60 min, prazo +7 dias) só para este teste.

    Prova nova = nenhuma tentativa prévia da aluna seed nela, então CT-14/15/16 não
    dependem de ordem nem de execução anterior.
    """
    total = 3
    prazo = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat().replace("+00:00", "Z")
    corpo = {
        "turma_id": turma_seed["id"],
        "titulo": f"Prova API pytest {sufixo_unico}",
        "prazo": prazo,
        "duracao_min": 60,
        "total_questoes": total,
        "permitir_repetidas": True,
        "incluir_discursivas": False,
        "assuntos": [{"assunto_id": assunto_seed["id"], "quantidade": total}],
    }
    r = sessao_professor.post(url("/api/provas"), json=corpo, timeout=TIMEOUT)
    assert r.status_code == 201, f"criar prova: {r.status_code} {r.text}"
    prova_id = r.json()["id"]
    rp = sessao_professor.post(url(f"/api/provas/{prova_id}/publicar"), timeout=TIMEOUT)
    assert rp.status_code == 200, f"publicar prova: {rp.status_code} {rp.text}"
    return {"id": prova_id, "titulo": corpo["titulo"], "total_questoes": total}


@pytest.fixture
def tentativa_iniciada(sessao_aluna, prova_publicada) -> dict:
    """Tentativa em andamento da aluna seed na prova criada para este teste."""
    r = sessao_aluna.post(url(f"/api/provas/{prova_publicada['id']}/tentativas"), timeout=TIMEOUT)
    assert r.status_code == 201, f"iniciar tentativa: {r.status_code} {r.text}"
    return r.json()


@pytest.fixture
def csv_valido_unico(sufixo_unico) -> bytes:
    """Massa valido-utf8.csv (CT-01) com sufixo único em cada enunciado.

    O app rejeita enunciado duplicado no mesmo assunto (regra R5); o sufixo garante que
    a importação é sempre "nova", em qualquer ordem e em qualquer número de execuções.
    """
    linhas = (DIR_DADOS / "valido-utf8.csv").read_text(encoding="utf-8").splitlines()
    cabecalho, dados = linhas[0], [l for l in linhas[1:] if l.strip()]
    novas = []
    for linha in dados:
        enunciado, resto = linha.split(",", 1)
        novas.append(f"{enunciado.rstrip('?')} [{sufixo_unico}]?,{resto}")
    return ("\n".join([cabecalho, *novas]) + "\n").encode("utf-8")


def ler_dado(nome: str) -> bytes:
    """Lê um arquivo de massa como bytes crus (preserva encoding/BOM)."""
    return (DIR_DADOS / nome).read_bytes()


@pytest.fixture
def sessao_aluna_fora_da_turma(sufixo_unico) -> requests.Session:
    """Aluna recém-cadastrada (email/matrícula únicos) que NÃO entrou na turma da prova."""
    s = requests.Session()
    ofertas = s.get(url("/api/cursos/ofertas"), timeout=TIMEOUT).json()
    corpo = {
        "tipo": "aluno",
        "nome": "Aluna API Fora",
        "email": f"aluna-api-{sufixo_unico}@uea.edu.br",
        "senha": SENHA_SEED,
        "matricula": f"API{sufixo_unico}"[:15],
        "curso_oferta_id": ofertas[0]["id"],
    }
    r = s.post(url("/api/auth/cadastro"), json=corpo, timeout=TIMEOUT)
    assert r.status_code == 201, f"cadastro: {r.status_code} {r.text}"
    _liberar_cookie_em_http(s)
    yield s
    s.close()
