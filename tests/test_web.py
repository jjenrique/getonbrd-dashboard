"""Rutas del dashboard, contra una BD temporal.

Sigue sin haber red: `TestClient` habla ASGI en proceso y el fixture `sin_red`
de conftest.py deja los sockets cortados. Que estos tests pasen es también la
prueba de que **ninguna ruta llama a la API de Get on Board**: si alguna lo
intentara, reventaría en el acto.
"""

from __future__ import annotations

import json
import re

import pytest
from fastapi.testclient import TestClient

from gob import web
from gob.ingest import parse_job, store_job
from gob.models import connect, init_db

ALIASES = {"cloud-gcp": "gcp"}


@pytest.fixture
def cliente(tmp_path, api_jobs_fixture, monkeypatch):
    """App apuntando a una BD recién construida desde la fixture de la API."""
    db = tmp_path / "web.db"
    conn = connect(db)
    init_db(conn)
    conn.execute("INSERT INTO snapshots (id, run_at) VALUES (1, '2026-08-01T00:00:00+00:00')")
    with conn:
        for payload in api_jobs_fixture:
            store_job(
                conn, parse_job(payload, "programacion"),
                snapshot_id=1, now="2026-08-01T00:00:00+00:00", aliases=ALIASES, keywords=[],
            )
    conn.close()

    stack = tmp_path / "mi_stack.yml"
    stack.write_text("- React\n- TypeScript\n", encoding="utf-8")
    monkeypatch.setattr(web.config, "MI_STACK_PATH", stack)

    perfiles = tmp_path / "perfiles"
    perfiles.mkdir()
    (perfiles / "front.yml").write_text(PERFIL_FRONT, encoding="utf-8")
    monkeypatch.setattr(web.config, "PERFILES_DIR", perfiles)

    monkeypatch.setattr(web, "store", web.Store(db))
    return TestClient(web.app)


PERFIL_FRONT = """
nombre: Front
descripcion: Prueba.
categorias: [programacion]
fuerte: [React]
condiciones:
  sueldo_minimo:
    usd: 1000
"""


RUTAS = [
    "/api/resumen",
    "/api/top-tags",
    "/api/tags-seniority",
    "/api/tendencia",
    "/api/salarios",
    "/api/empresas",
    "/api/brechas",
    "/api/jobs",
    "/api/perfiles",
    "/api/calce?perfil=front",
    "/health",
]


@pytest.mark.parametrize("ruta", RUTAS)
def test_las_rutas_responden(cliente, ruta):
    assert cliente.get(ruta).status_code == 200


def test_la_pagina_se_renderiza(cliente):
    r = cliente.get("/")
    assert r.status_code == 200
    assert "Demanda técnica" in r.text
    assert "dashboard.js" in r.text


def test_la_barra_de_navegacion_lleva_a_secciones_que_existen(cliente):
    """Un enlace a un id que no está no da error: simplemente no hace nada."""
    html = cliente.get("/").text
    nav = re.search(r'<nav class="navegacion".*?</nav>', html, re.S).group()
    destinos = re.findall(r'href="#([^"]+)"', nav)
    assert len(destinos) == 10
    assert [d for d in destinos if html.count(f'id="{d}"') != 1] == []
    # y ninguna tarjeta queda fuera de la barra
    assert set(re.findall(r'<section class="tarjeta[^>]*id="([^"]+)"', html)) <= set(destinos)
    assert html.count('<section class="tarjeta') == 9


def test_resumen(cliente):
    d = cliente.get("/api/resumen").json()
    assert d["ofertas"] == 3
    assert d["moneda"] == "USD"


def test_las_vencidas_no_cuentan_como_activas(cliente):
    """Activa = vista en la última ingesta. El histórico se informa aparte."""
    ids = [j["id"] for j in cliente.get("/api/jobs").json()["items"]]
    conn = connect(web.store.db_path)
    with conn:
        conn.execute("INSERT INTO snapshots (id, run_at) VALUES (2, '2026-08-02T00:00:00+00:00')")
        conn.execute("INSERT INTO job_snapshots (snapshot_id, job_id) VALUES (2, ?)", (ids[0],))
    conn.close()
    web.store = web.Store(web.store.db_path)      # el monkeypatch de `cliente` lo restaura

    resumen = cliente.get("/api/resumen").json()
    assert (resumen["activas"], resumen["ofertas"]) == (1, 3)
    assert [j["id"] for j in cliente.get("/api/jobs?solo_activas=1").json()["items"]] == [ids[0]]
    # El selector de la página llega a todos los paneles, no solo a la lista.
    assert cliente.get("/api/resumen?solo_activas=1").json()["ofertas"] == 1
    assert cliente.get("/api/resumen?solo_activas=1").json()["vistas"] == 3
    assert cliente.get("/api/brechas?solo_activas=1").json()["total_ofertas"] == 1
    assert cliente.get("/api/salarios?solo_activas=1").json()["global"]["n_total"] == 1
    assert sum(e["ofertas"] for e in cliente.get("/api/empresas?solo_activas=1").json()) == 1
    for ruta in ("/api/top-tags", "/api/tags-seniority"):
        assert cliente.get(f"{ruta}?solo_activas=1").json() != cliente.get(ruta).json()
    # La evolución no: con solo activas, las fechas viejas saldrían vacías.
    assert cliente.get("/api/tendencia?solo_activas=1").json() == cliente.get("/api/tendencia").json()

    assert {j["id"]: j["activa"] for j in cliente.get("/api/jobs").json()["items"]} == {
        i: i == ids[0] for i in ids
    }


def test_los_filtros_se_aplican(cliente):
    """El filtro llega hasta el JSON, no solo hasta el formulario."""
    todas = cliente.get("/api/resumen").json()
    filtradas = cliente.get("/api/resumen?seniority=senior").json()
    assert filtradas["ofertas"] == 1
    assert filtradas["total_sin_filtrar"] == todas["ofertas"]


def test_filtro_de_pais_usa_la_tabla_puente(cliente):
    """La oferta multipaís tiene que salir con Chile y con Peru."""
    for pais in ("Chile", "Peru"):
        ids = {j["id"] for j in cliente.get(f"/api/jobs?pais={pais}").json()["items"]}
        assert "devops-multipais-ejemplo-remote" in ids


def test_filtro_de_fechas(cliente):
    """`hasta` apunta al final del día: un rango con la misma fecha en ambos
    extremos tiene que incluir ese día entero."""
    assert cliente.get("/api/resumen?desde=2027-01-01").json()["ofertas"] == 0
    assert cliente.get("/api/resumen?hasta=2020-01-01").json()["ofertas"] == 0
    assert cliente.get("/api/resumen?desde=2026-08-09&hasta=2026-08-09").json()["ofertas"] == 1


def test_una_fecha_ilegible_no_rompe_la_pagina(cliente):
    """Alguien edita la URL a mano: mejor ignorar el filtro que devolver un 500."""
    assert cliente.get("/api/resumen?desde=ayer").json()["ofertas"] == 3


def test_top_tags_marca_la_procedencia(cliente):
    tags = {t["slug"]: t for t in cliente.get("/api/top-tags").json()}
    assert tags["react"]["api"] == 1
    assert tags["gcp"]["slug"] == "gcp"     # "cloud-gcp" llega ya canonizado


def test_tendencia_avisa_con_un_solo_snapshot(cliente):
    d = cliente.get("/api/tendencia?tags=react").json()
    assert d["historico_insuficiente"] and d["n_snapshots"] == 1


def test_salarios_informa_la_muestra(cliente):
    """Con 3 ofertas no hay mediana, pero el n tiene que ir igual."""
    d = cliente.get("/api/salarios").json()
    assert d["global"]["mediana"] is None
    assert d["global"]["n_con_salario"] == 1 and d["global"]["n_total"] == 3
    assert d["moneda"] == "USD"


def test_brechas_usa_mi_stack(cliente):
    d = cliente.get("/api/brechas?limit=20").json()
    assert set(d["stack"]) == {"react", "typescript"}
    assert not d["stack_vacio"]
    assert {"react", "typescript"}.isdisjoint({b["slug"] for b in d["items"]})


def test_brechas_avisa_si_el_stack_esta_vacio(cliente, tmp_path, monkeypatch):
    vacio = tmp_path / "vacio.yml"
    vacio.write_text("", encoding="utf-8")
    monkeypatch.setattr(web.config, "MI_STACK_PATH", vacio)
    web.store._mtime = None
    assert cliente.get("/api/brechas").json()["stack_vacio"]


def test_jobs_pagina_y_ordena_por_fecha(cliente):
    d = cliente.get("/api/jobs?limit=2").json()
    assert d["total"] == 3 and len(d["items"]) == 2
    fechas = [j["published_at"] for j in d["items"]]
    assert fechas == sorted(fechas, reverse=True)
    assert all(j["url"] for j in d["items"])


def test_perfiles_compara_y_usa_el_stack(cliente):
    d = cliente.get("/api/perfiles").json()
    assert d["errores"] == [] and d["activas"] == 3
    (r,) = d["perfiles"]
    assert r["perfil"]["slug"] == "front" and r["perfil"]["fuerte"] == ["react"]
    assert r["candidatas"] == 3 and r["evaluadas"] == 3 and r["descartadas"] == 0


def test_calce_ordena_y_explica(cliente):
    d = cliente.get("/api/calce?perfil=front").json()
    assert d["total"] == 3 and d["perfil"]["nombre"] == "Front"
    puntajes = [c["puntaje"] for c in d["items"]]
    assert puntajes == sorted(puntajes, reverse=True)
    con_react = [c for c in d["items"] if "react" in c["tiene"]]
    assert con_react and all(c["fuertes"] == ["react"] for c in con_react)
    # la condición de sueldo viaja con su resultado, también cuando no hay dato
    assert {ch["clave"] for c in d["items"] for ch in c["chequeos"]} == {"sueldo_minimo"}


def test_calce_pagina(cliente):
    d = cliente.get("/api/calce?perfil=front&limit=2&offset=2").json()
    assert d["total"] == 3 and len(d["items"]) == 1 and d["offset"] == 2


def test_calce_de_un_perfil_que_no_existe_es_404(cliente):
    assert cliente.get("/api/calce?perfil=nope").status_code == 404


def test_un_perfil_roto_se_avisa_sin_romper_nada(cliente):
    (web.config.PERFILES_DIR / "roto.yml").write_text("nombre: Roto\n", encoding="utf-8")
    d = cliente.get("/api/perfiles").json()
    assert [r["perfil"]["slug"] for r in d["perfiles"]] == ["front"]
    assert len(d["errores"]) == 1 and d["errores"][0].startswith("roto.yml")


def test_calce_solo_mira_las_ofertas_activas(cliente, tmp_path, api_jobs_fixture):
    """Una segunda corrida que solo ve una oferta deja a las otras dos como vencidas:
    siguen contando para tendencias, pero no para decidir a qué postular."""
    conn = connect(tmp_path / "web.db")
    with conn:
        conn.execute("INSERT INTO snapshots (id, run_at) VALUES (2, '2026-08-02T00:00:00+00:00')")
        store_job(
            conn, parse_job(api_jobs_fixture[0], "programacion"),
            snapshot_id=2, now="2026-08-02T00:00:00+00:00", aliases=ALIASES, keywords=[],
        )
    conn.close()

    assert cliente.get("/api/perfiles").json()["activas"] == 1
    assert cliente.get("/api/calce?perfil=front").json()["total"] == 1
    assert cliente.get("/api/resumen").json()["ofertas"] == 3     # el resto del dashboard no cambia


@pytest.mark.parametrize("archivo", ["dashboard.js", "dashboard.css"])
def test_los_estaticos_se_revalidan(cliente, archivo):
    """Sin esto, tras actualizar el código el navegador seguía usando el JS viejo."""
    r = cliente.get(f"/static/{archivo}")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-cache"
    # y si no cambió, la revalidación sale barata
    r2 = cliente.get(f"/static/{archivo}", headers={"If-None-Match": r.headers["etag"]})
    assert r2.status_code == 304


def test_la_pagina_versiona_los_estaticos(cliente, tmp_path, monkeypatch):
    """Una copia vieja ya guardada en caché no se revalida: la URL tiene que cambiar."""
    for archivo in ("dashboard.js", "dashboard.css"):
        (tmp_path / archivo).write_text("v1", encoding="utf-8")
    monkeypatch.setattr(web.config, "STATIC_DIR", tmp_path)

    antes = cliente.get("/").text
    assert "/static/dashboard.js?v=" in antes and "/static/dashboard.css?v=" in antes
    (tmp_path / "dashboard.js").write_text("v2", encoding="utf-8")
    despues = cliente.get("/").text
    assert web.url_estatico("dashboard.js") in despues
    assert web.url_estatico("dashboard.js") not in antes
    assert web.url_estatico("dashboard.css") in antes   # el que no cambió, igual


def test_health(cliente):
    d = cliente.get("/health").json()
    assert d["ok"] and d["jobs"] == 3


def test_la_bd_se_recarga_sola_al_reingerir(cliente, tmp_path, api_jobs_fixture):
    """El store cachea por mtime: una reingesta se ve sin reiniciar el servidor."""
    assert cliente.get("/api/resumen").json()["ofertas"] == 3

    conn = connect(tmp_path / "web.db")
    nuevo = json.loads(json.dumps(api_jobs_fixture[0]))
    nuevo["id"] = "oferta-nueva"
    with conn:
        store_job(
            conn, parse_job(nuevo, "programacion"),
            snapshot_id=1, now="2026-08-02T00:00:00+00:00", aliases=ALIASES, keywords=[],
        )
    conn.close()

    assert cliente.get("/api/resumen").json()["ofertas"] == 4


def test_una_bd_vacia_no_revienta(tmp_path, monkeypatch):
    """Antes de la primera ingesta la página tiene que cargar y decirlo."""
    monkeypatch.setattr(web, "store", web.Store(tmp_path / "no-existe.db"))
    cliente = TestClient(web.app)
    r = cliente.get("/")
    assert r.status_code == 200
    assert "No hay datos todavía" in r.text
    assert cliente.get("/health").json()["ok"] is False
    assert cliente.get("/api/top-tags").json() == []
