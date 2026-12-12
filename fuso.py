# -*- coding: utf-8 -*-
"""
FUSO DA PLATAFORMA — o horário que as pessoas veem é o de Brasília
==================================================================
O servidor (contêiner, EC2) roda em UTC: lá, datetime.now() devolve UTC e a tela mostraria 19:28 quando são 16:28.
Todo horário que vira registro, trilha ou texto de tela usa agora() (Brasília, sem fuso no objeto, como o banco guarda).
Um valor gravado em UTC (datetime.utcnow) passa por de_utc() antes de ir para a tela.
O Brasil não tem horário de verão desde 2019: o deslocamento é fixo e não depende do tzdata do servidor.
"""
from datetime import datetime, timedelta, timezone

FUSO_PLATAFORMA = timezone(timedelta(hours=-3), 'America/Sao_Paulo')


def agora():
    """Data e hora de Brasília (naive), qualquer que seja o fuso do servidor."""
    return datetime.now(FUSO_PLATAFORMA).replace(tzinfo=None)


def de_utc(valor):
    """Converte um horário gravado em UTC (naive) para o de Brasília (naive)."""
    if valor is None:
        return None
    return valor.replace(tzinfo=timezone.utc).astimezone(FUSO_PLATAFORMA).replace(tzinfo=None)
