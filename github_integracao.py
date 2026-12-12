# -*- coding: utf-8 -*-
"""
INTEGRAÇÃO COM O GITHUB — commits automáticos do Agente Orquestrador pela API do GitHub
======================================================================================
O Administrador cadastra em Provedores de IA e custos › Credenciais o token de desenvolvedor do GitHub (Personal
Access Token, clássico com escopo "repo" ou de permissões detalhadas com "Contents: write" e "Pull requests: write"),
o repositório (owner/repo), a branch padrão e o modo: Pull Request (padrão) ou commit direto na branch.

Segurança: o token fica cifrado no banco como as demais credenciais (credenciais_agentes.py, Fernet com chave da
SECRET_KEY), vai só no cabeçalho Authorization das chamadas HTTPS (nunca na URL, no .git/config ou na mensagem de
commit) e sai de toda mensagem de erro e de log (sem_token).

Commit pela API (Git Data API): blobs → árvore sobre a árvore da branch → commit → branch nova + Pull Request (ou
avanço da branch, no modo direto). Antes, confere o token e se os arquivos mudaram no GitHub desde a cópia que o
Orquestrador corrigiu (conflito). Não precisa de .git na máquina: funciona no contêiner da EC2.
"""
import base64
import hashlib
import json
import os
import re
import secrets
from datetime import datetime

API = 'https://api.github.com'
TEMPO_LIMITE = 20
REPOSITORIO_PADRAO = 'luiskenji-ido/plataforma-mentoria'
BRANCH_PADRAO = 'main'
MODOS = {'pr': 'Pull Request para a branch (revisão antes de entrar)', 'direto': 'Commit direto na branch'}
PADRAO_REPOSITORIO = re.compile(r'^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})/[A-Za-z0-9._-]{1,100}$')
PADRAO_BRANCH = re.compile(r'^(?!/)(?!.*\.\.)(?!.*//)[A-Za-z0-9._/-]{1,200}(?<![/.])$')
PADRAO_TOKEN = re.compile(r'(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}')
CHAVE_ULTIMO_TESTE = 'github:ultimo_teste'


class ErroGitHub(Exception):
    """Falha com mensagem clara para a tela e o log (já sem o token). tipo: token, permissao, protegida, conflito,
    nao_encontrado, rede, validacao, configuracao."""

    def __init__(self, mensagem, tipo='github', status=None):
        super().__init__(mensagem)
        self.tipo = tipo
        self.status = status


def sem_token(texto, token=None):
    """Tira o token (o informado e qualquer coisa com cara de token do GitHub) de um texto."""
    texto = str(texto or '')
    if token:
        texto = texto.replace(token, '***')
    return PADRAO_TOKEN.sub('***', texto)


def mascarar(token):
    return ('••••••••' + token[-4:]) if token and len(token) >= 8 else ''


# ------------------------------------------------------------------------------
# Configuração (credenciais carregadas no ambiente por credenciais_agentes.carregar)
# ------------------------------------------------------------------------------
def configuracao():
    modo = (os.environ.get('GITHUB_MODO_COMMIT') or 'pr').strip()
    return {'token': (os.environ.get('GITHUB_TOKEN') or '').strip(),
            'repositorio': (os.environ.get('GITHUB_REPOSITORIO') or REPOSITORIO_PADRAO).strip(),
            'branch': (os.environ.get('GITHUB_BRANCH') or BRANCH_PADRAO).strip(),
            'modo': modo if modo in MODOS else 'pr'}


def configurado():
    return bool(configuracao()['token'])


# ------------------------------------------------------------------------------
# Cliente HTTP (trocável nos testes)
# ------------------------------------------------------------------------------
class Cliente:
    def __init__(self, token, sessao=None):
        import requests
        self.token = token
        self.sessao = sessao or requests.Session()
        self.sessao.headers.update({'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json',
                                    'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'plataforma-mentoria-orquestrador'})

    def pedir(self, metodo, caminho, esperado=(200, 201), **kwargs):
        import requests
        try:
            resposta = self.sessao.request(metodo, API + caminho, timeout=TEMPO_LIMITE, **kwargs)
        except requests.RequestException as erro:
            raise ErroGitHub(f'Sem conexão com o GitHub ({type(erro).__name__}). Confira a internet do servidor e tente de novo.',
                             'rede') from None
        if resposta.status_code in esperado:
            return resposta
        raise self._erro(resposta, caminho)

    def _erro(self, resposta, caminho):
        try:
            corpo = resposta.json()
        except ValueError:
            corpo = {}
        detalhe = sem_token(corpo.get('message') or resposta.text[:200], self.token)
        st = resposta.status_code
        if st == 401:
            return ErroGitHub('Token do GitHub inválido ou expirado. Gere um novo token e cadastre de novo.', 'token', st)
        if st == 403 and resposta.headers.get('X-RateLimit-Remaining') == '0':
            return ErroGitHub('Limite de chamadas da API do GitHub atingido. Tente de novo mais tarde.', 'limite', st)
        if st == 403:
            return ErroGitHub(f'O token não tem permissão para esta ação no repositório ({detalhe}). Use um token com escopo '
                              '"repo" ou com "Contents: write" e "Pull requests: write".', 'permissao', st)
        if st == 404:
            return ErroGitHub('Repositório ou branch não encontrado, ou o token não tem acesso a ele. Confira o owner/repo e a branch.',
                              'nao_encontrado', st)
        if st == 409:
            return ErroGitHub(f'Conflito no GitHub: {detalhe}', 'conflito', st)
        if st == 422 and ('protected' in detalhe.lower() or 'fast forward' in detalhe.lower() or 'fast-forward' in detalhe.lower()):
            return ErroGitHub(f'A branch recusou o commit direto (protegida ou mudou no meio do caminho): {detalhe}. '
                              'Use o modo Pull Request.', 'protegida', st)
        if st == 422:
            return ErroGitHub(f'O GitHub recusou o pedido: {detalhe}', 'validacao', st)
        return ErroGitHub(f'Erro {st} na API do GitHub: {detalhe}', 'github', st)


def _caminho_repo(repositorio):
    if not PADRAO_REPOSITORIO.match(repositorio or ''):
        raise ErroGitHub('Repositório inválido: use o formato owner/repo (ex.: minha-conta/plataforma-mentoria).', 'configuracao')
    return f'/repos/{repositorio}'


def _ref(branch):
    if not PADRAO_BRANCH.match(branch or ''):
        raise ErroGitHub('Nome de branch inválido.', 'configuracao')
    return branch


# ------------------------------------------------------------------------------
# Testar conexão
# ------------------------------------------------------------------------------
def testar_conexao(token, repositorio, branch, sessao=None, teste_escrita=True):
    """Confere: token válido e não expirado, acesso ao repositório e à branch, permissão de escrita.
    Devolve {ok, login, tipo, expira_em, escrita, itens: [{ok, texto}], mensagem}. Nunca levanta exceção."""
    itens = []
    resultado = {'ok': False, 'login': None, 'tipo': None, 'expira_em': None, 'escrita': False, 'itens': itens,
                 'repositorio': repositorio, 'branch': branch}

    def falha(texto):
        itens.append({'ok': False, 'texto': texto})
        resultado['mensagem'] = texto
        return resultado

    if not token:
        return falha('Informe o token do GitHub.')
    try:
        base = _caminho_repo(repositorio)
        _ref(branch)
        cliente = Cliente(token, sessao)
        usuario = cliente.pedir('GET', '/user')
        resultado['login'] = usuario.json().get('login')
        escopos = usuario.headers.get('X-OAuth-Scopes')
        resultado['tipo'] = 'classico' if escopos is not None else 'detalhado'
        expira = usuario.headers.get('github-authentication-token-expiration')
        resultado['expira_em'] = expira
        itens.append({'ok': True, 'texto': f"Token válido (conta {resultado['login']})" + (f'; vence em {expira}' if expira else '; sem data de validade')})
        repo = cliente.pedir('GET', base).json()
        itens.append({'ok': True, 'texto': f"Acesso ao repositório {repo.get('full_name', repositorio)}"})
        if resultado['tipo'] == 'classico':
            lista = {e.strip() for e in escopos.split(',') if e.strip()}
            if not ({'repo'} & lista or ('public_repo' in lista and not repo.get('private'))):
                return falha('O token clássico precisa do escopo "repo" para fazer commit e abrir Pull Request.')
            itens.append({'ok': True, 'texto': f"Escopos do token: {', '.join(sorted(lista)) or '—'}"})
        if not (repo.get('permissions') or {}).get('push', True):
            return falha('A conta do token não tem permissão de escrita (push) neste repositório.')
        ref = cliente.pedir('GET', f'{base}/git/ref/heads/{branch}').json()
        sha = ref['object']['sha']
        itens.append({'ok': True, 'texto': f'Branch {branch} encontrada ({sha[:8]})'})
        if teste_escrita:
            # Única forma de confirmar "Contents: write" num token de permissões detalhadas: cria e apaga uma branch
            temporaria = f'orquestrador-teste-conexao-{secrets.token_hex(4)}'
            cliente.pedir('POST', f'{base}/git/refs', json={'ref': f'refs/heads/{temporaria}', 'sha': sha})
            cliente.pedir('DELETE', f'{base}/git/refs/heads/{temporaria}', esperado=(204,))
            itens.append({'ok': True, 'texto': 'Escrita confirmada (branch temporária criada e apagada)'})
        resultado['escrita'] = True
        resultado['ok'] = True
        resultado['mensagem'] = 'Conexão com o GitHub funcionando: o Orquestrador pode publicar neste repositório.'
        return resultado
    except ErroGitHub as erro:
        return falha(sem_token(str(erro), token))
    except Exception as erro:  # resposta inesperada: nunca deixa o token aparecer
        return falha(sem_token(f'Resposta inesperada do GitHub ({type(erro).__name__}).', token))


def guardar_ultimo_teste(resultado):
    """Guarda o resultado (sem o token) para a tela mostrar Configurada / Inválida."""
    from models import db, ConfiguracaoSistema
    item = ConfiguracaoSistema.query.filter_by(chave=CHAVE_ULTIMO_TESTE).first() or ConfiguracaoSistema(chave=CHAVE_ULTIMO_TESTE)
    item.valor = json.dumps({'ok': resultado['ok'], 'quando': datetime.now().isoformat(timespec='minutes'),
                             'mensagem': resultado.get('mensagem'), 'login': resultado.get('login'),
                             'expira_em': resultado.get('expira_em'), 'tipo': resultado.get('tipo'),
                             'repositorio': resultado.get('repositorio'), 'branch': resultado.get('branch')})
    db.session.add(item)
    db.session.commit()


def ultimo_teste():
    from models import ConfiguracaoSistema
    item = ConfiguracaoSistema.query.filter_by(chave=CHAVE_ULTIMO_TESTE).first()
    try:
        return json.loads(item.valor) if item else None
    except ValueError:
        return None


def esquecer_ultimo_teste():
    from models import db, ConfiguracaoSistema
    ConfiguracaoSistema.query.filter_by(chave=CHAVE_ULTIMO_TESTE).delete()
    db.session.commit()


# ------------------------------------------------------------------------------
# Publicar (commit pela API)
# ------------------------------------------------------------------------------
def sha_do_blob(conteudo):
    """SHA que o Git dá ao conteúdo de um arquivo (o mesmo que a API devolve): compara sem baixar o arquivo."""
    return hashlib.sha1(b'blob %d\0' % len(conteudo) + conteudo).hexdigest()


def publicar(config, arquivos, originais, mensagem, ramo_novo, titulo_pr, corpo_pr='', sessao=None):
    """arquivos = {caminho: bytes novos}; originais = {caminho: bytes da versão corrigida pelo Orquestrador ou None se o
    arquivo é novo}. Devolve {modo, sha, url, ramo, pr_url, pr_numero, base_sha}. Levanta ErroGitHub (sem o token)."""
    token, repositorio, branch, modo = config['token'], config['repositorio'], config['branch'], config.get('modo', 'pr')
    if not token:
        raise ErroGitHub('Token do GitHub não configurado.', 'configuracao')
    if not arquivos:
        raise ErroGitHub('Nenhum arquivo para publicar.', 'validacao')
    base = _caminho_repo(repositorio)
    _ref(branch)
    cliente = Cliente(token, sessao)
    try:
        cliente.pedir('GET', '/user')  # credencial ativa antes de qualquer escrita
        base_sha = cliente.pedir('GET', f'{base}/git/ref/heads/{branch}').json()['object']['sha']
        # Conflito: o arquivo no GitHub tem de ser igual ao que o Orquestrador corrigiu
        for caminho, original in originais.items():
            resposta = cliente.pedir('GET', f'{base}/contents/{caminho}', esperado=(200, 404), params={'ref': base_sha})
            no_github = resposta.json().get('sha') if resposta.status_code == 200 else None
            esperado = sha_do_blob(original) if original is not None else None
            if no_github != esperado:
                raise ErroGitHub(f'Conflito: {caminho} mudou no GitHub ({branch}) depois da cópia que o Orquestrador corrigiu. '
                                 'Atualize o código em uso e rode as correções de novo.', 'conflito')
        arvore_base = cliente.pedir('GET', f'{base}/git/commits/{base_sha}').json()['tree']['sha']
        entradas = []
        for caminho, conteudo in sorted(arquivos.items()):
            blob = cliente.pedir('POST', f'{base}/git/blobs', json={'content': base64.b64encode(conteudo).decode('ascii'),
                                                                    'encoding': 'base64'}).json()['sha']
            entradas.append({'path': caminho, 'mode': '100644', 'type': 'blob', 'sha': blob})
        arvore = cliente.pedir('POST', f'{base}/git/trees', json={'base_tree': arvore_base, 'tree': entradas}).json()['sha']
        commit = cliente.pedir('POST', f'{base}/git/commits', json={'message': sem_token(mensagem, token), 'tree': arvore,
                                                                    'parents': [base_sha]}).json()
        sha = commit['sha']
        resultado = {'modo': modo, 'sha': sha, 'base_sha': base_sha, 'url': f'https://github.com/{repositorio}/commit/{sha}',
                     'ramo': branch, 'pr_url': None, 'pr_numero': None}
        if modo == 'direto':
            cliente.pedir('PATCH', f'{base}/git/refs/heads/{branch}', json={'sha': sha, 'force': False})
            return resultado
        _ref(ramo_novo)
        cliente.pedir('POST', f'{base}/git/refs', json={'ref': f'refs/heads/{ramo_novo}', 'sha': sha})
        pr = cliente.pedir('POST', f'{base}/pulls', json={'title': sem_token(titulo_pr, token)[:250], 'head': ramo_novo, 'base': branch,
                                                          'body': sem_token(corpo_pr, token)}).json()
        resultado.update(ramo=ramo_novo, pr_url=pr.get('html_url'), pr_numero=pr.get('number'))
        return resultado
    except ErroGitHub as erro:
        raise ErroGitHub(sem_token(str(erro), token), erro.tipo, erro.status) from None
    except Exception as erro:
        raise ErroGitHub(sem_token(f'Resposta inesperada do GitHub ({type(erro).__name__}).', token), 'github') from None


def fechar_pr(config, numero, ramo, sessao=None):
    """Desfaz um Pull Request ainda aberto: fecha e apaga a branch dele. Devolve a mensagem."""
    base = _caminho_repo(config['repositorio'])
    cliente = Cliente(config['token'], sessao)
    try:
        pr = cliente.pedir('GET', f'{base}/pulls/{int(numero)}').json()
        if pr.get('merged'):
            return False, f"O Pull Request #{numero} já foi aceito: para desfazer, use o botão Revert dele no GitHub ({pr.get('html_url')})."
        if pr.get('state') == 'open':
            cliente.pedir('PATCH', f'{base}/pulls/{int(numero)}', json={'state': 'closed'})
        cliente.pedir('DELETE', f'{base}/git/refs/heads/{_ref(ramo)}', esperado=(204, 422, 404))
        return True, f'Pull Request #{numero} fechado e a branch {ramo} apagada.'
    except ErroGitHub as erro:
        return False, sem_token(str(erro), config['token'])


# ------------------------------------------------------------------------------
# Auditoria
# ------------------------------------------------------------------------------
def registrar_auditoria(usuario, config, arquivos, status, mensagem, resultado=None, erro=None, rdm=None):
    """Grava a linha de auditoria (CommitOrquestrador). Funciona dentro do app ou no processo do executor."""
    def gravar():
        from models import db, CommitOrquestrador
        r = resultado or {}
        db.session.add(CommitOrquestrador(
            data=datetime.now(), usuario=(usuario or '')[:120], repositorio=config.get('repositorio'), branch_base=config.get('branch'),
            ramo=r.get('ramo'), modo=config.get('modo'), status=status, sha=r.get('sha'), url=r.get('url'), pr_url=r.get('pr_url'),
            pr_numero=r.get('pr_numero'), arquivos=json.dumps(sorted(arquivos)), mensagem=(mensagem or '').split('\n')[0][:250],
            erro=sem_token(erro, config.get('token'))[:1000] if erro else None, rdm=(rdm or '')[:30] or None))
        db.session.commit()
    try:
        from flask import has_app_context
        if has_app_context():
            return gravar()
    except ImportError:
        pass
    from app import app
    with app.app_context():
        gravar()


def auditoria_recente(limite=30):
    from models import CommitOrquestrador
    return CommitOrquestrador.query.order_by(CommitOrquestrador.id.desc()).limit(limite).all()
