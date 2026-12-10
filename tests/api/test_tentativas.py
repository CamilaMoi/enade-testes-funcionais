"""Testes de API da máquina de estados da tentativa.

POST /api/provas/{id}/tentativas, POST /api/tentativas/{id}/entregar,
PUT /api/tentativas/{id}/respostas. Cada teste usa uma prova nova (fixture prova_publicada).
"""
from conftest import TIMEOUT, url


def test_iniciar_tentativa_cria_em_andamento_sem_gabarito(sessao_aluna, prova_publicada):
    """CT-14: aluna inscrita inicia a prova: 201, status em_andamento, termina_em e questões sem gabarito."""
    r = sessao_aluna.post(url(f"/api/provas/{prova_publicada['id']}/tentativas"), timeout=TIMEOUT)
    assert r.status_code == 201, r.text
    corpo = r.json()
    t = corpo["tentativa"]
    assert t["status"] == "em_andamento"
    assert t["prova_id"] == prova_publicada["id"]
    assert t["entregue_em"] is None
    assert corpo["termina_em"]
    assert len(corpo["questoes"]) == prova_publicada["total_questoes"]
    for q in corpo["questoes"]:
        assert "correta" not in q and "resposta_esperada" not in q
        assert len(q["alternativas"]) == 4
        for alt in q["alternativas"]:
            assert set(alt) == {"id", "ordem", "texto"}, f"alternativa expõe campos a mais: {alt}"


def test_reiniciar_tentativa_em_andamento_retoma_a_mesma(sessao_aluna, prova_publicada, tentativa_iniciada):
    """CT-15: iniciar de novo com tentativa em andamento devolve a MESMA tentativa e o mesmo termina_em."""
    r = sessao_aluna.post(url(f"/api/provas/{prova_publicada['id']}/tentativas"), timeout=TIMEOUT)
    assert r.status_code == 201, r.text  # comportamento real: a retomada também responde 201
    corpo = r.json()
    assert corpo["tentativa"]["id"] == tentativa_iniciada["tentativa"]["id"]
    assert corpo["tentativa"]["status"] == "em_andamento"
    assert corpo["termina_em"] == tentativa_iniciada["termina_em"]
    assert corpo["tentativa"]["iniciada_em"] == tentativa_iniciada["tentativa"]["iniciada_em"]


def test_acoes_sobre_tentativa_entregue(sessao_aluna, prova_publicada, tentativa_iniciada):
    """CT-16: após entregar, iniciar e responder dão 409; entregar de novo é idempotente (mesmo entregue_em)."""
    tid = tentativa_iniciada["tentativa"]["id"]
    q1 = tentativa_iniciada["questoes"][0]

    r_ent = sessao_aluna.post(url(f"/api/tentativas/{tid}/entregar"), timeout=TIMEOUT)
    assert r_ent.status_code == 200, r_ent.text
    entregue = r_ent.json()["tentativa"]
    assert entregue["status"] == "entregue"
    assert entregue["entregue_em"]

    r_ini = sessao_aluna.post(url(f"/api/provas/{prova_publicada['id']}/tentativas"), timeout=TIMEOUT)
    assert r_ini.status_code == 409, r_ini.text
    assert r_ini.json()["erro"] == "Voce ja entregou esta prova"

    r_resp = sessao_aluna.put(
        url(f"/api/tentativas/{tid}/respostas"),
        json={"questao_id": q1["id"], "alternativa_id": q1["alternativas"][0]["id"]},
        timeout=TIMEOUT,
    )
    assert r_resp.status_code == 409, r_resp.text
    assert r_resp.json()["erro"] == "Esta tentativa ja foi entregue"

    r_ent2 = sessao_aluna.post(url(f"/api/tentativas/{tid}/entregar"), timeout=TIMEOUT)
    assert r_ent2.status_code == 200, r_ent2.text
    assert r_ent2.json()["tentativa"]["status"] == "entregue"
    assert r_ent2.json()["tentativa"]["entregue_em"] == entregue["entregue_em"]


def test_responder_em_andamento_salva(sessao_aluna, tentativa_iniciada):
    """REQ novo: autosave de uma resposta em tentativa em andamento devolve 200 com ok=true."""
    tid = tentativa_iniciada["tentativa"]["id"]
    q1 = tentativa_iniciada["questoes"][0]
    r = sessao_aluna.put(
        url(f"/api/tentativas/{tid}/respostas"),
        json={"questao_id": q1["id"], "alternativa_id": q1["alternativas"][1]["id"]},
        timeout=TIMEOUT,
    )
    assert r.status_code == 200, r.text
    assert r.json().get("ok") is True


def test_iniciar_tentativa_id_invalido_400(sessao_aluna):
    """REQ novo: id de prova não numérico na URL devolve 400 "Id invalido"."""
    r = sessao_aluna.post(url("/api/provas/abc/tentativas"), timeout=TIMEOUT)
    assert r.status_code == 400, r.text
    assert r.json() == {"erro": "Id invalido"}


def test_iniciar_tentativa_prova_inexistente_404(sessao_aluna):
    """REQ novo: prova com id válido mas inexistente devolve 404 "Prova nao encontrada"."""
    r = sessao_aluna.post(url("/api/provas/999999999/tentativas"), timeout=TIMEOUT)
    assert r.status_code == 404, r.text
    assert r.json()["erro"] == "Prova nao encontrada"


def test_professor_nao_inicia_tentativa_403(sessao_professor, prova_publicada):
    """REQ novo: professor tentando iniciar prova recebe 403 "Acesso restrito a alunos"."""
    r = sessao_professor.post(url(f"/api/provas/{prova_publicada['id']}/tentativas"), timeout=TIMEOUT)
    assert r.status_code == 403, r.text
    assert r.json() == {"erro": "Acesso restrito a alunos"}


def test_aluna_fora_da_turma_nao_inicia_403(sessao_aluna_fora_da_turma, prova_publicada):
    """CT-24 (variação sem inscrição): aluna não inscrita na turma recebe 403 ao iniciar a prova."""
    r = sessao_aluna_fora_da_turma.post(url(f"/api/provas/{prova_publicada['id']}/tentativas"), timeout=TIMEOUT)
    assert r.status_code == 403, r.text
    assert r.json()["erro"] == "Voce nao esta inscrito nesta turma"
