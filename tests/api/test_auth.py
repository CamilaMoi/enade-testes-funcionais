"""Testes de API de autenticação: POST /api/auth/login e GET /api/auth/me.

Atenção ao rate limit do login (5 requisições sem sucesso por minuto por IP+rota): esta
suíte faz no máximo 2 logins com falha (senha errada e corpo inválido).
"""
import requests

from conftest import EMAIL_ALUNA, EMAIL_PROF, SENHA_SEED, TIMEOUT, url


def test_login_professor_sucesso_devolve_usuario():
    """REQ novo: login válido do professor devolve 200, cookie de sessão e o usuário no corpo."""
    s = requests.Session()
    r = s.post(url("/api/auth/login"), json={"identificador": EMAIL_PROF, "senha": SENHA_SEED}, timeout=TIMEOUT)
    assert r.status_code == 200, r.text
    usuario = r.json()["usuario"]
    assert usuario["email"] == EMAIL_PROF
    assert usuario["tipo"] == "professor"
    assert isinstance(usuario["id"], int)
    assert "senha" not in usuario and "senha_hash" not in usuario
    assert "sessao" in r.cookies.keys()


def test_login_senha_errada_401():
    """REQ novo: senha errada devolve 401 com campo "erro" genérico, sem cookie de sessão."""
    r = requests.post(
        url("/api/auth/login"),
        json={"identificador": EMAIL_ALUNA, "senha": "senha-errada-pytest"},
        timeout=TIMEOUT,
    )
    assert r.status_code == 401, r.text
    assert r.json() == {"erro": "Credenciais invalidas"}
    assert "sessao" not in r.cookies.keys()


def test_login_corpo_invalido_400():
    """REQ novo: corpo sem "identificador" é rejeitado pela validação com 400 e mensagem do campo."""
    r = requests.post(url("/api/auth/login"), json={"senha": SENHA_SEED}, timeout=TIMEOUT)
    assert r.status_code == 400, r.text
    corpo = r.json()
    assert "erro" in corpo and corpo["erro"], corpo
    assert "usuario" not in corpo


def test_me_com_sessao_devolve_usuario_logado(sessao_aluna):
    """REQ novo: GET /api/auth/me com sessão devolve 200 e os dados da aluna logada."""
    r = sessao_aluna.get(url("/api/auth/me"), timeout=TIMEOUT)
    assert r.status_code == 200, r.text
    usuario = r.json()["usuario"]
    assert usuario["email"] == EMAIL_ALUNA
    assert usuario["tipo"] == "aluno"
    assert set(usuario) == {"id", "nome", "email", "tipo"}


def test_me_sem_cookie_401():
    """REQ novo: GET /api/auth/me sem cookie de sessão devolve 401 "Nao autenticado"."""
    r = requests.get(url("/api/auth/me"), timeout=TIMEOUT)
    assert r.status_code == 401, r.text
    assert r.json() == {"erro": "Nao autenticado"}
