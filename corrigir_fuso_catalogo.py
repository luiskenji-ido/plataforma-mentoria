# -*- coding: utf-8 -*-
"""
Correção única: horários da conferência de preços gravados em UTC
==================================================================
Antes do fuso.py, o Agente de Preços e Modelos de IA gravava datetime.now() — no servidor (UTC) isso deixou o log e a
"Última conferência" com 3 h a mais que Brasília. Este script tira 3 h do que foi gravado ANTES da publicação da correção.

Roda uma vez só (deixa uma marca em ConfiguracaoIA e, se rodar de novo, não faz nada). Confira antes com --simular.
Na EC2: docker compose -f docker-compose.yml -f docker-compose.ec2.yml exec web python corrigir_fuso_catalogo.py --simular
Ajustes de chamadas de IA (UsoIA) e outros horários não entram aqui.
"""
import sys
from datetime import datetime, timedelta

from app import app
from fuso import agora as agora_brasilia
from models import db, LogCatalogoIA, ConfiguracaoIA
import agente_catalogo_ia
import provedores_ia

DIFERENCA_UTC = timedelta(hours=3)
CHAVE_MARCA = 'catalogo:fuso_corrigido'


def corrigir(simular=False):
    if ConfiguracaoIA.query.filter_by(chave=CHAVE_MARCA).first():
        print('Já corrigido antes: nada a fazer.')
        return
    # Tudo o que foi gravado em UTC está, no máximo, 3 h à frente de agora; o que foi gravado já em Brasília depois da
    # publicação é posterior à marca de corte (a publicação). Corta em "agora em UTC" para pegar só o antigo.
    corte = agora_brasilia() + DIFERENCA_UTC
    ultimo_ja_correto = None
    ultima = agente_catalogo_ia.ultima_conferencia() or {}
    linhas = LogCatalogoIA.query.filter(LogCatalogoIA.data <= corte).order_by(LogCatalogoIA.id).all()
    for linha in linhas:
        novo = linha.data - DIFERENCA_UTC
        print(f"Log #{linha.id} ({linha.tipo}): {linha.data:%d/%m/%Y %H:%M} -> {novo:%d/%m/%Y %H:%M}")
        if not simular:
            linha.data = novo
    if ultima.get('data'):
        antes = datetime.fromisoformat(ultima['data'])
        if antes <= corte:
            ultimo_ja_correto = antes - DIFERENCA_UTC
            print(f"Última conferência: {antes:%d/%m/%Y %H:%M} -> {ultimo_ja_correto:%d/%m/%Y %H:%M}")
    if simular:
        print(f"\nSimulação: {len(linhas)} registro(s) do log seriam corrigidos. Rode sem --simular para gravar.")
        db.session.rollback()
        return
    if ultimo_ja_correto:
        ultima['data'] = ultimo_ja_correto.isoformat(timespec='minutes')
        provedores_ia._gravar(agente_catalogo_ia.CHAVE_ULTIMA, ultima)
    db.session.add(ConfiguracaoIA(chave=CHAVE_MARCA, valor=f'"{agora_brasilia().isoformat(timespec="minutes")}"'))
    db.session.commit()
    print(f"\n{len(linhas)} registro(s) do log corrigidos (−3 h).")


if __name__ == '__main__':
    with app.app_context():
        corrigir(simular='--simular' in sys.argv)
