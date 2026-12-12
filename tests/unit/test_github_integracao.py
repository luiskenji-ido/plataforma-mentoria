"""Integração com o GitHub (teste de conexão e commit pela API) com a API do GitHub simulada: sem rede."""

import base64
import json

import pytest
import requests

import credenciais_agentes
import github_integracao as gh

TOKEN = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"
REPO = "minha-conta/plataforma-mentoria"


class Resposta:
    def __init__(self, status, corpo=None, cabecalhos=None):
        self.status_code = status
        self._corpo = corpo if corpo is not None else {}
        self.headers = cabecalhos or {}
        self.text = json.dumps(self._corpo)

    def json(self):
        return self._corpo


class GitHubFalso:
    """Sessão HTTP falsa: rotas (método, caminho) -> Resposta ou função(kwargs) -> Resposta. Guarda as chamadas."""

    def __init__(self, rotas):
        self.headers = {}
        self.rotas = rotas
        self.chamadas = []

    def request(self, metodo, url, timeout=None, **kwargs):
        caminho = url.replace(gh.API, "")
        self.chamadas.append((metodo, caminho, kwargs))
        alvo = self.rotas.get((metodo, caminho))
        if alvo is None:  # rota com * no fim vale como prefixo (ex.: a branch temporária do teste de escrita)
            alvo = next((v for (m, c), v in self.rotas.items() if m == metodo and c.endswith("*") and caminho.startswith(c[:-1])), None)
        if alvo is None:
            return Resposta(404, {"message": "Not Found"})
        if isinstance(alvo, Exception):
            raise alvo
        return alvo(kwargs) if callable(alvo) else alvo


def rotas_base(escopos="repo, workflow", push=True):
    base = f"/repos/{REPO}"
    return {
        ("GET", "/user"): Resposta(
            200,
            {"login": "orquestrador-bot"},
            {"X-OAuth-Scopes": escopos, "github-authentication-token-expiration": "2027-03-01 00:00:00 UTC"},
        ),
        ("GET", base): Resposta(200, {"full_name": REPO, "private": True, "permissions": {"push": push}}),
        ("GET", f"{base}/git/ref/heads/main"): Resposta(200, {"object": {"sha": "a" * 40}}),
    }


def test_conexao_ok_com_token_classico_e_teste_de_escrita():
    rotas = rotas_base()
    base = f"/repos/{REPO}"
    rotas[("POST", f"{base}/git/refs")] = Resposta(201, {"ref": "refs/heads/x"})
    rotas[("DELETE", f"{base}/git/refs/heads/orquestrador-teste-conexao-*")] = Resposta(204)
    sessao = GitHubFalso(rotas)
    r = gh.testar_conexao(TOKEN, REPO, "main", sessao=sessao)
    assert r["ok"] and r["escrita"] and r["login"] == "orquestrador-bot" and r["tipo"] == "classico"
    assert r["expira_em"].startswith("2027-03-01")
    assert any(m == "DELETE" for m, _, _ in sessao.chamadas)  # a branch temporária foi apagada
    assert sessao.headers["Authorization"] == f"Bearer {TOKEN}"  # token só no cabeçalho
    assert all(TOKEN not in c for _, c, _ in sessao.chamadas)  # nunca na URL
    assert TOKEN not in json.dumps(r)


def test_token_invalido_ou_expirado():
    sessao = GitHubFalso({("GET", "/user"): Resposta(401, {"message": f"Bad credentials {TOKEN}"})})
    r = gh.testar_conexao(TOKEN, REPO, "main", sessao=sessao)
    assert not r["ok"] and "inválido ou expirado" in r["mensagem"]
    assert TOKEN not in json.dumps(r)


def test_token_classico_sem_escopo_repo():
    r = gh.testar_conexao(TOKEN, REPO, "main", sessao=GitHubFalso(rotas_base(escopos="read:user")), teste_escrita=False)
    assert not r["ok"] and 'escopo "repo"' in r["mensagem"]


def test_token_detalhado_sem_escrita_falha_no_teste_de_escrita():
    rotas = rotas_base()
    rotas[("GET", "/user")] = Resposta(200, {"login": "bot"}, {})  # sem X-OAuth-Scopes = token de permissões detalhadas
    rotas[("POST", f"/repos/{REPO}/git/refs")] = Resposta(403, {"message": "Resource not accessible by personal access token"})
    r = gh.testar_conexao(TOKEN, REPO, "main", sessao=GitHubFalso(rotas))
    assert not r["ok"] and r["tipo"] == "detalhado" and "permissão" in r["mensagem"]


def test_sem_permissao_de_push_e_repositorio_invalido():
    assert not gh.testar_conexao(TOKEN, REPO, "main", sessao=GitHubFalso(rotas_base(push=False)), teste_escrita=False)["ok"]
    r = gh.testar_conexao(TOKEN, "sem-barra", "main", sessao=GitHubFalso({}))
    assert not r["ok"] and "owner/repo" in r["mensagem"]


def test_falha_de_rede():
    sessao = GitHubFalso({("GET", "/user"): requests.ConnectionError(f"falhou com {TOKEN}")})
    r = gh.testar_conexao(TOKEN, REPO, "main", sessao=sessao)
    assert not r["ok"] and "Sem conexão com o GitHub" in r["mensagem"] and TOKEN not in json.dumps(r)


# ------------------------------------------------------------------------------ publicar
def rotas_publicar(conteudo_no_github=b"antigo\n", protegida=False):
    base = f"/repos/{REPO}"
    rotas = rotas_base()
    rotas[("GET", f"{base}/contents/app.py")] = Resposta(200, {"sha": gh.sha_do_blob(conteudo_no_github)})
    rotas[("GET", f"{base}/contents/novo.py")] = Resposta(404, {"message": "Not Found"})
    rotas[("GET", f"{base}/git/commits/{'a' * 40}")] = Resposta(200, {"tree": {"sha": "t" * 40}})
    rotas[("POST", f"{base}/git/blobs")] = lambda kw: Resposta(201, {"sha": "b" * 40})
    rotas[("POST", f"{base}/git/trees")] = Resposta(201, {"sha": "c" * 40})
    rotas[("POST", f"{base}/git/commits")] = Resposta(201, {"sha": "d" * 40})
    rotas[("POST", f"{base}/git/refs")] = Resposta(201, {})
    rotas[("POST", f"{base}/pulls")] = Resposta(201, {"html_url": f"https://github.com/{REPO}/pull/7", "number": 7})
    rotas[("PATCH", f"{base}/git/refs/heads/main")] = (
        Resposta(422, {"message": "Protected branch update failed for refs/heads/main."}) if protegida else Resposta(200, {})
    )
    return rotas


def config(modo="pr"):
    return {"token": TOKEN, "repositorio": REPO, "branch": "main", "modo": modo}


def test_publicar_por_pull_request():
    sessao = GitHubFalso(rotas_publicar())
    r = gh.publicar(
        config(),
        {"app.py": b"novo\n", "novo.py": b"x = 1\n"},
        {"app.py": b"antigo\n", "novo.py": None},
        f"Orquestrador: 1 correção\n\n(token {TOKEN} nunca vai)",
        ramo_novo="orquestrador/20261211_100000",
        titulo_pr="Orquestrador: 1 correção",
        sessao=sessao,
    )
    assert r["pr_numero"] == 7 and r["ramo"] == "orquestrador/20261211_100000" and r["sha"] == "d" * 40
    metodos = [(m, c) for m, c, _ in sessao.chamadas]
    assert ("POST", f"/repos/{REPO}/pulls") in metodos and ("PATCH", f"/repos/{REPO}/git/refs/heads/main") not in metodos
    commit = next(kw["json"] for m, c, kw in sessao.chamadas if c.endswith("/git/commits") and m == "POST")
    assert TOKEN not in commit["message"] and commit["parents"] == ["a" * 40]
    blobs = [base64.b64decode(kw["json"]["content"]) for m, c, kw in sessao.chamadas if c.endswith("/git/blobs")]
    assert sorted(blobs) == [b"novo\n", b"x = 1\n"]
    pr = next(kw["json"] for m, c, kw in sessao.chamadas if c.endswith("/pulls"))
    assert pr["base"] == "main" and pr["head"] == "orquestrador/20261211_100000"


def test_publicar_detecta_conflito_antes_de_escrever():
    sessao = GitHubFalso(rotas_publicar(conteudo_no_github=b"mudou no github\n"))
    with pytest.raises(gh.ErroGitHub) as erro:
        gh.publicar(config(), {"app.py": b"novo\n"}, {"app.py": b"antigo\n"}, "m", "orquestrador/x", "t", sessao=sessao)
    assert erro.value.tipo == "conflito"
    assert not any(m == "POST" for m, _, _ in sessao.chamadas)  # nada foi gravado


def test_commit_direto_em_branch_protegida():
    sessao = GitHubFalso(rotas_publicar(protegida=True))
    with pytest.raises(gh.ErroGitHub) as erro:
        gh.publicar(config("direto"), {"app.py": b"novo\n"}, {"app.py": b"antigo\n"}, "m", "orquestrador/x", "t", sessao=sessao)
    assert erro.value.tipo == "protegida" and "Pull Request" in str(erro.value)


def test_publicar_com_token_expirado_nao_escreve():
    sessao = GitHubFalso({("GET", "/user"): Resposta(401, {"message": "Bad credentials"})})
    with pytest.raises(gh.ErroGitHub) as erro:
        gh.publicar(config(), {"app.py": b"x"}, {"app.py": None}, "m", "orquestrador/x", "t", sessao=sessao)
    assert erro.value.tipo == "token" and len(sessao.chamadas) == 1


def test_sha_do_blob_igual_ao_do_git():
    assert gh.sha_do_blob(b"hello\n") == "ce013625030ba8dba906f756967f9e9ca394464a"


def test_sem_token_e_mascara():
    texto = f"erro com {TOKEN} e github_pat_11ABCDEFGHIJKLMNOPQRSTUV_xyz"
    limpo = gh.sem_token(texto)
    assert TOKEN not in limpo and "github_pat_" not in limpo
    assert gh.mascarar(TOKEN) == "••••••••" + TOKEN[-4:]


def test_validacao_dos_campos_do_github():
    v = credenciais_agentes.validar
    assert v("GITHUB_TOKEN", TOKEN) is None and v("GITHUB_TOKEN", "curto")
    assert v("GITHUB_REPOSITORIO", REPO) is None and v("GITHUB_REPOSITORIO", "sem barra")
    assert v("GITHUB_BRANCH", "main") is None and v("GITHUB_BRANCH", "feature/x") is None and v("GITHUB_BRANCH", "a..b")
    assert v("GITHUB_MODO_COMMIT", "pr") is None and v("GITHUB_MODO_COMMIT", "outro")
