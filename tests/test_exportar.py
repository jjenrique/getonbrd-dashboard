"""scripts/exportar_estatico.py: la página congelada tiene que traer todo lo que
dashboard.js pide, y ningún texto de una oferta puede romper el HTML."""

from __future__ import annotations

import importlib.util
import json
import re
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

import pytest

from fastapi.testclient import TestClient

from gob import web
from gob.ingest import parse_job, store_job
from gob.models import connect, init_db

RAIZ = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("exportar_estatico", RAIZ / "scripts" / "exportar_estatico.py")
exportar_estatico = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(exportar_estatico)

MALICIOSO = "</script><script>alert(1)</script>"


@pytest.fixture
def pagina(tmp_path, api_jobs_fixture, monkeypatch):
    db = tmp_path / "web.db"
    conn = connect(db)
    init_db(conn)
    conn.execute("INSERT INTO snapshots (id, run_at) VALUES (1, '2026-08-01T00:00:00+00:00')")
    payloads = json.loads(json.dumps(api_jobs_fixture))
    payloads[0]["attributes"]["title"] = MALICIOSO
    with conn:
        for payload in payloads:
            store_job(
                conn, parse_job(payload, "programacion"),
                snapshot_id=1, now="2026-08-01T00:00:00+00:00", aliases={}, keywords=[],
            )
    conn.close()

    stack = tmp_path / "mi_stack.yml"
    stack.write_text("- React\n", encoding="utf-8")
    perfiles = tmp_path / "perfiles"
    perfiles.mkdir()
    (perfiles / "front.yml").write_text("nombre: Front\ncategorias: [programacion]\n", encoding="utf-8")
    monkeypatch.setattr(web.config, "MI_STACK_PATH", stack)
    monkeypatch.setattr(web.config, "PERFILES_DIR", perfiles)
    monkeypatch.setattr(web, "store", web.store)      # exportar() lo reemplaza: que se restaure

    salida = exportar_estatico.exportar(
        db, tmp_path / "dist" / "dashboard.html", ahora=datetime(2026, 11, 26, 22, 0, tzinfo=timezone.utc)
    )
    return salida.read_text(encoding="utf-8")


def _datos(html: str) -> dict:
    m = re.search(r"window\.GOB_ESTATICO = (\{.*?\});</script>", html, re.S)
    assert m, "no está el bloque de datos"
    return json.loads(m.group(1))["respuestas"]


def test_trae_todo_lo_que_pide_la_pagina(pagina):
    r = _datos(pagina)
    for url in exportar_estatico.FIJAS:
        assert url in r
    top = [t["slug"] for t in r["/api/top-tags?limit=25"]]
    assert top and all(f"/api/co-ocurrencia?tag={t}&limit=12" in r for t in top)
    assert f"/api/tendencia?tags={top[0]}" in r
    activas = [t["slug"] for t in r["/api/top-tags?limit=25&solo_activas=1"]]
    assert activas and all(f"/api/co-ocurrencia?tag={t}&limit=12&solo_activas=1" in r for t in activas)
    assert r["/api/jobs?limit=50&offset=0"]["total"] == 3
    assert r["/api/calce?perfil=front&limit=25&offset=0"]["total"] == 3


CONSULTAS = [
    "limit=50&offset=0",
    "limit=2&offset=1",
    "solo_activas=1",
    "categoria=programacion",
    "categoria=no-existe",
    "seniority=senior",
    "remoto=si",
    "remoto=no",
    "pais=Peru",
    "pais=Chile&remoto=si",
    "desde=2026-08-09&hasta=2026-08-09",
    "hasta=2020-01-01",
    "texto=DEVOPS",
    "texto=d%C3%A9vops",
    "texto=devops+zzz",
]


@pytest.mark.skipif(shutil.which("node") is None, reason="hace falta Node para correr estatico.js")
def test_la_lista_filtra_igual_con_y_sin_servidor(pagina, tmp_path):
    """Las reglas están escritas dos veces, en Python y en JavaScript."""
    urls = [f"/api/jobs?{q}" for q in CONSULTAS]
    guion = tmp_path / "filtrar.js"
    guion.write_text(
        "globalThis.window = globalThis;\n"
        f"window.GOB_ESTATICO = {json.dumps({'respuestas': _datos(pagina)})};\n"
        + (RAIZ / "static" / "estatico.js").read_text(encoding="utf-8")
        + f"\nPromise.all({json.dumps(urls)}.map((u) => fetch(u).then((r) => r.json())))"
        ".then((r) => console.log(JSON.stringify(r)));\n",
        encoding="utf-8",
    )
    salida = subprocess.run(["node", str(guion)], capture_output=True, check=True, timeout=30).stdout
    con_js = json.loads(salida.decode("utf-8"))

    cliente = TestClient(web.app)
    con_python = [cliente.get(u).json() for u in urls]
    for url, js, py in zip(urls, con_js, con_python, strict=True):
        assert js == py, url
    # Que el ejemplo ejercite los filtros: si todos dieran lo mismo, no probaría nada.
    assert {0, 1, 3} <= {d["total"] for d in con_python}


def test_es_un_solo_archivo_sin_servidor(pagina):
    assert "/static/" not in pagina                      # CSS y JS van dentro
    assert '<form class="filtros"' not in pagina        # la barra general necesita servidor
    assert 'id="filtros-ofertas"' in pagina             # la lista se filtra en el navegador
    assert "Versión estática" in pagina and "2026-11-26 22:00" in pagina
    assert "window.fetch = function" in pagina          # el reemplazo de fetch


def test_un_titulo_malicioso_no_rompe_el_html(pagina):
    assert MALICIOSO not in pagina
    # el título viaja escapado en el JSON y vuelve intacto al leerlo
    titulos = {j["title"] for j in _datos(pagina)["/api/jobs?limit=50&offset=0"]["items"]}
    assert MALICIOSO in titulos


def test_sin_bd_avisa_y_sale_con_error(tmp_path, capsys):
    assert exportar_estatico.main(["--db", str(tmp_path / "no.db")]) == 1
    assert "ingest" in capsys.readouterr().err
