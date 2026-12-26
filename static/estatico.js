/* Versión estática: contesta los fetch() a /api/* desde las respuestas que
 * scripts/exportar_estatico.py dejó congeladas en window.GOB_ESTATICO.
 *
 * Así dashboard.js no sabe que no hay servidor: pide lo mismo de siempre y
 * recibe exactamente lo que habría devuelto la app.
 *
 * Rutas que se arman aquí:
 *  - /api/tendencia con varias tecnologías elegidas a mano. Cada serie se
 *    calcula sola en el servidor, así que el exportador guarda una por
 *    tecnología y aquí se juntan en el orden pedido.
 *  - /api/jobs con filtros. La página ya trae todas las ofertas: se filtran con
 *    las mismas reglas que `filtrar` y `buscar` de src/gob/analytics.py.
 *    tests/test_exportar.py comprueba que las dos versiones den lo mismo.
 */
(function () {
  const D = window.GOB_ESTATICO || { respuestas: {} };
  const R = D.respuestas;
  const fetchReal = window.fetch ? window.fetch.bind(window) : null;

  const responder = (cuerpo, status) =>
    Promise.resolve(
      new Response(JSON.stringify(cuerpo), { status: status || 200, headers: { "Content-Type": "application/json" } })
    );

  function tendencia(qs) {
    const tags = (new URLSearchParams(qs).get("tags") || "").split(",").filter(Boolean);
    const series = [];
    let base = null;
    for (const tag of tags) {
      const una = R[`/api/tendencia?tags=${encodeURIComponent(tag)}`];
      if (!una) return null;
      base = base || una;
      series.push(...una.series);
    }
    return base ? { ...base, series } : null;
  }

  const plano = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  let todas = null;
  function ofertas(qs) {
    // Las páginas congeladas, unidas de nuevo en una lista ya ordenada por fecha.
    todas = todas || Object.keys(R)
      .filter((u) => u.startsWith("/api/jobs?"))
      .map((u) => R[u])
      .sort((a, b) => a.offset - b.offset)
      .flatMap((p) => p.items);

    const q = new URLSearchParams(qs);
    const remoto = { si: true, no: false }[q.get("remoto")];
    const desde = q.get("desde") ? Date.parse(`${q.get("desde")}T00:00:00Z`) / 1000 : NaN;
    const hasta = q.get("hasta") ? Date.parse(`${q.get("hasta")}T23:59:59Z`) / 1000 : NaN;
    const palabras = plano(q.get("texto") || "").split(/\s+/).filter(Boolean);

    const quedan = todas.filter((j) => {
      if (q.get("solo_activas") && !j.activa) return false;
      if (q.get("categoria") && j.claves.categoria !== q.get("categoria")) return false;
      if (q.get("seniority") && j.claves.seniority !== q.get("seniority")) return false;
      if (remoto !== undefined && j.claves.remoto !== remoto) return false;
      if (q.get("pais") && !j.paises.includes(q.get("pais"))) return false;
      if (!Number.isNaN(desde) && (j.published_at === null || j.published_at < desde)) return false;
      if (!Number.isNaN(hasta) && (j.published_at === null || j.published_at > hasta)) return false;
      if (!palabras.length) return true;
      const pajar = plano([j.title, j.empresa || "", ...j.tags].join(" "));
      return palabras.every((p) => pajar.includes(p));
    });
    const offset = Number(q.get("offset") || 0);
    return { total: quedan.length, offset, items: quedan.slice(offset, offset + Number(q.get("limit") || 200)) };
  }

  window.fetch = function (recurso, opciones) {
    const url = typeof recurso === "string" ? recurso : recurso.url;
    if (!url.startsWith("/api/")) {
      return fetchReal ? fetchReal(recurso, opciones) : Promise.reject(new Error("sin red"));
    }
    if (Object.prototype.hasOwnProperty.call(R, url)) return responder(R[url]);

    const [ruta, qs] = url.split("?");
    if (ruta === "/api/tendencia") {
      const armada = tendencia(qs || "");
      if (armada) return responder(armada);
    }
    if (ruta === "/api/jobs") return responder(ofertas(qs || ""));
    return responder({ error: `${url} no está en la versión estática` }, 404);
  };
})();
