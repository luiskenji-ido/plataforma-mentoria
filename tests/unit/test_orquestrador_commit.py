"""Fluxo de commit do Agente Orquestrador pelo GitHub (API simulada, pastas temporárias, sem rede nem banco)."""

import json
import os
import sys

import pytest

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(RAIZ, "agentes_orquestrador"))

import executor  # noqa: E402
import github_integracao as gh  # noqa: E402


@pytest.fixture
def cenario(tmp_path, monkeypatch):
    """Código em uso (raiz) e cópia corrigida (copia) em pastas temporárias; estado aguardando confirmação."""
    raiz, copia = tmp_path / "raiz", tmp_path / "copia"
    for pasta in (raiz, copia):
        (pasta / "templates").mkdir(parents=True)
    (raiz / "app.py").write_bytes(b"x = 1\n")
    (copia / "app.py").write_bytes(b"x = 2\n")
    (copia / "templates" / "novo.html").write_bytes(b"<p>novo</p>\n")
    monkeypatch.setattr(executor, "RAIZ", str(raiz))
    monkeypatch.setattr(executor, "ARQUIVO_ESTADO", str(tmp_path / "estado.json"))
    monkeypatch.setattr(executor, "ARQUIVO_HISTORICO", str(tmp_path / "historico.json"))
    monkeypatch.setattr(executor, "descartar_copia", lambda dados: None)
    monkeypatch.setenv("GITHUB_TOKEN", "ghp_" + "x" * 36)
    monkeypatch.setenv("GITHUB_REPOSITORIO", "conta/repo")
    monkeypatch.setenv("GITHUB_BRANCH", "main")
    monkeypatch.delenv("GITHUB_MODO_COMMIT", raising=False)
    auditoria = []
    monkeypatch.setattr(gh, "registrar_auditoria", lambda *a, **k: auditoria.append((a, k)))
    dados = {
        "id": "20261211_100000",
        "status": "aguardando_confirmacao",
        "modo_copia": "pasta",
        "base": None,
        "copia": str(copia),
        "ramo": "orquestrador/20261211_100000",
        "provedor": "claude",
        "equipes": {"func": {"nome": "Funcionalidades", "status": "aprovado"}},
        "correcoes": [
            {
                "status": "aplicada",
                "equipe_nome": "Funcionalidades",
                "titulo": "Corrige x",
                "arquivos_alterados": ["app.py", "templates/novo.html"],
            }
        ],
    }
    executor._gravar_json(executor.ARQUIVO_ESTADO, dados)
    return {"dados": dados, "auditoria": auditoria, "tmp": tmp_path}


def test_confirmar_abre_pull_request(cenario, monkeypatch):
    enviado = {}

    def publicar(config, arquivos, originais, mensagem, ramo_novo, titulo_pr, corpo_pr=""):
        enviado.update(config=config, arquivos=arquivos, originais=originais, mensagem=mensagem, ramo=ramo_novo)
        return {
            "modo": "pr",
            "sha": "d" * 40,
            "url": "https://github.com/conta/repo/commit/" + "d" * 40,
            "ramo": ramo_novo,
            "pr_url": "https://github.com/conta/repo/pull/7",
            "pr_numero": 7,
            "base_sha": "a" * 40,
        }

    monkeypatch.setattr(gh, "publicar", publicar)
    ok, mensagem = executor.confirmar("Admin Teste")
    assert ok and "Pull Request #7" in mensagem
    assert enviado["config"]["modo"] == "pr" and enviado["ramo"] == "orquestrador/20261211_100000"
    assert enviado["arquivos"] == {"app.py": b"x = 2\n", "templates/novo.html": b"<p>novo</p>\n"}
    assert enviado["originais"] == {"app.py": b"x = 1\n", "templates/novo.html": None}  # arquivo novo: sem original
    assert "Orquestrador: 1 correção(ões)" in enviado["mensagem"] and "Confirmado por: Admin Teste" in enviado["mensagem"]
    estado = executor.ler_estado()
    assert estado["status"] == "confirmado" and estado["github"]["pr_numero"] == 7
    historico = json.loads((cenario["tmp"] / "historico.json").read_text(encoding="utf-8"))
    assert historico[0]["pr_url"].endswith("/pull/7") and historico[0]["github"]
    assert cenario["auditoria"][0][0][3] == "pr_aberto"


def test_falha_no_github_fica_na_auditoria_e_nao_confirma(cenario, monkeypatch):
    def publicar(*_a, **_k):
        raise gh.ErroGitHub("Token do GitHub inválido ou expirado. Gere um novo token e cadastre de novo.", "token", 401)

    monkeypatch.setattr(gh, "publicar", publicar)
    ok, mensagem = executor.confirmar("Admin Teste")
    assert not ok and "inválido ou expirado" in mensagem
    assert executor.ler_estado()["status"] == "aguardando_confirmacao"  # dá para tentar de novo ou fazer rollback
    assert cenario["auditoria"][0][0][3] == "falhou"


def test_copia_por_pasta_sem_token_nao_publica(cenario, monkeypatch):
    monkeypatch.delenv("GITHUB_TOKEN")
    ok, mensagem = executor.confirmar("Admin Teste")
    assert not ok and "token do GitHub" in mensagem


def test_diff_por_pasta(cenario):
    diff, resumo = executor.diff_por_pasta(cenario["dados"]["copia"], ["app.py", "templates/novo.html"])
    assert "-x = 1" in diff and "+x = 2" in diff and "+<p>novo</p>" in diff
    assert "2 arquivo(s) alterado(s)" in resumo


def test_desfazer_fecha_o_pull_request(cenario, monkeypatch):
    executor._gravar_json(
        executor.ARQUIVO_HISTORICO, [{"commit": "d" * 40, "github": True, "pr_numero": 7, "ramo": "orquestrador/x", "desfeito": False}]
    )
    chamado = {}
    monkeypatch.setattr(gh, "fechar_pr", lambda config, numero, ramo: chamado.update(n=numero, r=ramo) or (True, "Pull Request #7 fechado"))
    ok, mensagem = executor.desfazer_commit("d" * 40, "Admin Teste")
    assert ok and chamado == {"n": 7, "r": "orquestrador/x"}
    assert json.loads((cenario["tmp"] / "historico.json").read_text(encoding="utf-8"))[0]["desfeito"]
