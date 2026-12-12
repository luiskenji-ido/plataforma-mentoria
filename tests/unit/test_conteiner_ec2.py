"""Contêiner Docker numa EC2 (HOSPEDAGEM=aws_ec2_conteiner): arquivos, backups, tarefas, agentes, OmniTest e Orquestrador
funcionam, enquanto o contêiner gerenciado (App Runner/ECS/Cloud Run) continua com os limites dele."""

import pytest

import ambiente
from agentes_orquestrador import ambiente_orquestrador


@pytest.fixture
def sem_verificacoes_lentas(monkeypatch):
    """recursos() sem banco, sem Chromium e sem Git de verdade."""
    monkeypatch.setattr(ambiente, "_estado_do_banco", lambda: (ambiente._item("banco", "Banco", "ligado", ""), None))
    monkeypatch.setattr(ambiente, "_estado_das_migracoes", lambda: ambiente._item("migracoes", "Migrações", "ligado", ""))
    monkeypatch.setattr(ambiente, "dialeto_do_banco", lambda: "mysql")
    monkeypatch.setattr(ambiente, "ferramenta_backup", lambda d=None: "/usr/bin/mysqldump")
    monkeypatch.setattr(ambiente, "_gravavel", lambda pasta: True)
    monkeypatch.setattr(ambiente, "espaco_livre", lambda pasta: 50 * 1024**3)
    monkeypatch.setattr(ambiente, "ultima_execucao_das_tarefas", lambda: None)
    monkeypatch.setattr(ambiente, "chromium_disponivel", lambda: True)
    monkeypatch.setattr(ambiente, "capacidades_orquestrador", lambda: {"pode_corrigir": True, "itens": {}})


def _estados(itens):
    return {i["chave"]: i["estado"] for i in itens}


def test_matriz_tem_uma_coluna_por_tipo_de_hospedagem():
    colunas = [tipo for tipo, _nome, _nuvens in ambiente.NOMES_COLUNAS]
    assert colunas == ["vm", "conteiner", "conteiner_vm", "gerenciada"]
    for tipo in colunas:
        assert ambiente.COLUNAS_MATRIZ[tipo] == colunas.index(tipo) + 1
        assert tipo in ambiente.BANCOS_POR_TIPO and tipo in ambiente.PASTA_BACKUP_PADRAO
    for linha in ambiente.MATRIZ:
        assert len(linha) == 1 + len(colunas), linha[0]
        assert all(estado in ("ligado", "limitado", "desligado") for estado, _nota in linha[1:])


def test_coluna_conteiner_na_ec2_tem_tudo_ligado():
    coluna = ambiente.COLUNAS_MATRIZ["conteiner_vm"]
    assert {linha[0]: linha[coluna][0] for linha in ambiente.MATRIZ} == {linha[0]: "ligado" for linha in ambiente.MATRIZ}


def test_conteiner_gerenciado_mantem_os_limites():
    coluna = ambiente.COLUNAS_MATRIZ["conteiner"]
    estados = {linha[0]: linha[coluna][0] for linha in ambiente.MATRIZ}
    assert estados["Agentes OmniTest (navegador)"] == "desligado"
    assert estados["Agente Orquestrador (corrige o código)"] == "desligado"


def test_ec2_com_imagem_de_conteiner_e_detectada(monkeypatch):
    monkeypatch.setattr(ambiente, "aws_servico", lambda: "ec2")
    monkeypatch.setenv("MENTORIA_CONTEINER", "1")
    assert ambiente.hospedagem() == "aws_ec2_conteiner"
    monkeypatch.delenv("MENTORIA_CONTEINER")
    assert ambiente.hospedagem() == "aws_vm"


@pytest.mark.parametrize(("hospedagem", "agentes"), [("aws_ec2_conteiner", True), ("aws_conteiner", False), ("aws_vm", True)])
def test_agentes_so_ficam_fora_do_conteiner_gerenciado(monkeypatch, hospedagem, agentes):
    monkeypatch.setenv("HOSPEDAGEM", hospedagem)
    ok, motivo = ambiente.disponivel("agentes")
    assert ok is agentes
    assert bool(motivo) is not agentes


def test_conteiner_na_ec2_exige_volume_para_o_disco_persistir(monkeypatch):
    monkeypatch.setenv("HOSPEDAGEM", "aws_ec2_conteiner")
    assert ambiente.disco_persistente() is False
    monkeypatch.setenv("DISCO_PERSISTENTE", "1")
    assert ambiente.disco_persistente() is True


def test_recursos_no_conteiner_da_ec2_com_volumes(monkeypatch, sem_verificacoes_lentas):
    monkeypatch.setenv("HOSPEDAGEM", "aws_ec2_conteiner")
    monkeypatch.setenv("DISCO_PERSISTENTE", "1")
    # Backups saíram da plataforma (Release 1.0.0): ficam no serviço privado mentoria-backup
    import cliente_backup

    monkeypatch.setattr(cliente_backup, "configurado", lambda: True)
    monkeypatch.setattr(cliente_backup, "saude", lambda: {"situacao": "Saudável"})
    estados = _estados(ambiente.recursos())
    for chave in ("backup", "arquivos", "agentes", "omnitest", "orquestrador"):
        assert estados[chave] == "ligado", chave


def test_recursos_no_conteiner_da_ec2_sem_volumes_avisam(monkeypatch, sem_verificacoes_lentas):
    monkeypatch.setenv("HOSPEDAGEM", "aws_ec2_conteiner")
    itens = {i["chave"]: i for i in ambiente.recursos()}
    assert itens["backup"]["estado"] == "desligado"
    assert itens["arquivos"]["estado"] == "desligado"
    assert itens["agentes"]["estado"] == "atencao"
    assert "DISCO_PERSISTENTE=1" in itens["agentes"]["como_ligar"]
    assert "worker" in itens["tarefas"]["como_ligar"]


def test_sem_chromium_o_conteiner_da_ec2_explica_a_imagem_certa(monkeypatch, sem_verificacoes_lentas):
    monkeypatch.setenv("HOSPEDAGEM", "aws_ec2_conteiner")
    monkeypatch.setattr(ambiente, "chromium_disponivel", lambda: False)
    item = next(i for i in ambiente.recursos() if i["chave"] == "omnitest")
    assert item["estado"] == "desligado"
    assert "AGENTES=1" in item["como_ligar"]


def test_orquestrador_recarrega_o_gunicorn_pelo_pid(monkeypatch, tmp_path):
    pidfile = tmp_path / "gunicorn.pid"
    pidfile.write_text("4321\n", encoding="utf-8")
    sinais = []
    monkeypatch.setenv("MENTORIA_CONTEINER", "1")
    monkeypatch.setenv("GUNICORN_PIDFILE", str(pidfile))
    monkeypatch.setattr(ambiente_orquestrador.signal, "SIGHUP", 1, raising=False)  # no Windows o sinal não existe
    monkeypatch.setattr(ambiente_orquestrador.os, "kill", lambda pid, sinal: sinais.append((pid, sinal)))
    ok, mensagem = ambiente_orquestrador.recarregar_aplicacao()
    assert ok is True
    assert sinais == [(4321, ambiente_orquestrador.signal.SIGHUP)]
    assert "worker" in mensagem


def test_fora_do_conteiner_nao_mexe_no_gunicorn(monkeypatch, tmp_path):
    pidfile = tmp_path / "gunicorn.pid"
    pidfile.write_text("4321", encoding="utf-8")
    monkeypatch.setenv("GUNICORN_PIDFILE", str(pidfile))
    monkeypatch.setattr(ambiente_orquestrador.os, "kill", lambda *a: pytest.fail("não deveria sinalizar"))
    assert ambiente_orquestrador._recarregar_gunicorn() is None
