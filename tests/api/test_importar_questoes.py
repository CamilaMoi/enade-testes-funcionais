"""Testes de API de POST /api/questoes/importar (multipart: assunto_id + arquivo)."""
from conftest import TIMEOUT, ler_dado, url

ROTA = "/api/questoes/importar"


def _importar(sessao, assunto_id, conteudo: bytes, nome="massa.csv"):
    return sessao.post(
        url(ROTA),
        data={"assunto_id": str(assunto_id)},
        files={"arquivo": (nome, conteudo, "text/csv")},
        timeout=TIMEOUT,
    )


def _qtd_questoes(sessao, assunto_id) -> int:
    r = sessao.get(url("/api/assuntos"), params={"curso_id": 1}, timeout=TIMEOUT)
    assert r.status_code == 200, r.text
    return next(a["qtd_questoes"] for a in r.json() if a["id"] == assunto_id)


def test_importar_csv_utf8_valido_importa_2(sessao_professor, assunto_seed, csv_valido_unico):
    """CT-01: CSV UTF-8 sem BOM com 2 questões válidas importa 2, sem rejeitadas e sem aviso."""
    antes = _qtd_questoes(sessao_professor, assunto_seed["id"])
    r = _importar(sessao_professor, assunto_seed["id"], csv_valido_unico, "valido-utf8.csv")
    assert r.status_code == 200, r.text
    corpo = r.json()
    assert corpo["importadas"] == 2
    assert corpo["rejeitadas"] == []
    assert "aviso" not in corpo or not corpo["aviso"]
    assert _qtd_questoes(sessao_professor, assunto_seed["id"]) == antes + 2


def test_importar_arquivo_zero_bytes_400(sessao_professor, assunto_seed):
    """CT-07: arquivo de 0 bytes é barrado na rota com 400 "Anexe um arquivo CSV ou ZIP"."""
    r = _importar(sessao_professor, assunto_seed["id"], ler_dado("vazio.csv"), "vazio.csv")
    assert r.status_code == 400, r.text
    assert r.json() == {"erro": "Anexe um arquivo CSV ou ZIP"}


def test_importar_arquivo_so_separadores_422(sessao_professor, assunto_seed):
    """CT-07 (variação com bytes): arquivo só com vírgulas/quebras dá 422 "O arquivo CSV está vazio"."""
    r = _importar(sessao_professor, assunto_seed["id"], ler_dado("vazio-com-bytes.csv"), "vazio-com-bytes.csv")
    assert r.status_code == 422, r.text
    assert r.json() == {"erro": "O arquivo CSV está vazio"}


def test_importar_so_cabecalho_422(sessao_professor, assunto_seed):
    """CT-08: arquivo só com cabeçalho dá 422 com mensagem distinta da de arquivo vazio."""
    r = _importar(sessao_professor, assunto_seed["id"], ler_dado("so-cabecalho.csv"), "so-cabecalho.csv")
    assert r.status_code == 422, r.text
    assert r.json() == {"erro": "O arquivo tem cabeçalho mas nenhuma questão"}


def test_importar_coluna_obrigatoria_ausente_422(sessao_professor, assunto_seed):
    """CT-20: cabeçalho sem justificativa_c aborta o arquivo com 422 nomeando a coluna, sem importar nada."""
    antes = _qtd_questoes(sessao_professor, assunto_seed["id"])
    r = _importar(sessao_professor, assunto_seed["id"], ler_dado("coluna-faltando.csv"), "coluna-faltando.csv")
    assert r.status_code == 422, r.text
    assert r.json() == {"erro": "Colunas obrigatórias ausentes no cabeçalho: justificativa_c"}
    assert _qtd_questoes(sessao_professor, assunto_seed["id"]) == antes


def test_importar_assunto_inexistente_404(sessao_professor, csv_valido_unico):
    """CT-23 (situação 1): assunto_id inexistente dá 404 "Assunto não encontrado"."""
    r = _importar(sessao_professor, 999999, csv_valido_unico)
    assert r.status_code == 404, r.text
    assert r.json() == {"erro": "Assunto não encontrado"}


def test_importar_como_aluna_403(sessao_aluna, assunto_seed, csv_valido_unico, sessao_professor):
    """REQ novo: aluna não pode importar questões (403) e nada é gravado no assunto."""
    antes = _qtd_questoes(sessao_professor, assunto_seed["id"])
    r = _importar(sessao_aluna, assunto_seed["id"], csv_valido_unico)
    assert r.status_code == 403, r.text
    assert "erro" in r.json() and r.json()["erro"]
    assert _qtd_questoes(sessao_professor, assunto_seed["id"]) == antes
