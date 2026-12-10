"""Testes de API de GET /api/health e GET /api/turmas."""
from datetime import datetime

import requests

from conftest import CODIGO_MATERIA_TURMA, TIMEOUT, url


def test_health_200_ok():
    """REQ novo: healthcheck sem autenticação devolve 200 com ok=true e hora ISO 8601."""
    r = requests.get(url("/api/health"), timeout=TIMEOUT)
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert corpo["ok"] is True
    datetime.fromisoformat(corpo["hora"].replace("Z", "+00:00"))


def test_listar_turmas_professor(sessao_professor):
    """REQ novo: professor lista as próprias turmas (200) com matéria, período e código de convite."""
    r = sessao_professor.get(url("/api/turmas"), timeout=TIMEOUT)
    assert r.status_code == 200, r.text
    turmas = r.json()
    assert isinstance(turmas, list) and turmas
    codigos = {t["materia"]["codigo"] for t in turmas}
    assert CODIGO_MATERIA_TURMA in codigos
    for t in turmas:
        assert {"id", "materia", "periodo", "codigo_convite"} <= set(t)


def test_listar_turmas_sem_sessao_401():
    """REQ novo: GET /api/turmas sem sessão devolve 401 "Nao autenticado"."""
    r = requests.get(url("/api/turmas"), timeout=TIMEOUT)
    assert r.status_code == 401, r.text
    assert r.json() == {"erro": "Nao autenticado"}
