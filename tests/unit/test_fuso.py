from datetime import datetime, timedelta

import fuso


def test_agora_e_brasilia_mesmo_com_servidor_em_utc():
    diferenca = datetime.utcnow() - fuso.agora()
    assert abs(diferenca - timedelta(hours=3)) < timedelta(seconds=5)


def test_de_utc_converte_para_brasilia():
    assert fuso.de_utc(datetime(2026, 12, 12, 19, 28)) == datetime(2026, 12, 12, 16, 28)
    assert fuso.de_utc(None) is None
