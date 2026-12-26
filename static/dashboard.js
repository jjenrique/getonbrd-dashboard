/* Dashboard: pide JSON a /api/* y dibuja. Sin build step, sin framework.
 *
 * Convenciones de la guía de dataviz que sí importan y por qué:
 *  - Los colores salen de las variables CSS, así el modo oscuro es un juego de
 *    pasos elegido para su fondo, no una inversión automática.
 *  - Marcas finas: barras <=24px, líneas de 2px, punta redondeada de 4px,
 *    hueco de 2px del color de la superficie entre segmentos apilados.
 *  - Rejilla y ejes discretos, sólidos, de una tinta por encima del fondo.
 *  - El texto nunca lleva el color de la serie: la identidad la da la marca
 *    de color que va al lado.
 *  - Cada gráfico tiene su tabla alterna: es el alivio obligatorio para los
 *    tonos que en claro quedan por debajo de 3:1 contra la superficie.
 */

const Q = window.GOB_QUERY || "";
const MONEDA = document.documentElement.dataset.moneda || "USD";

const css = (nombre) => getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();

const T = {
  get superficie() { return css("--superficie"); },
  get tinta() { return css("--tinta"); },
  get tinta2() { return css("--tinta-2"); },
  get apagada() { return css("--tinta-apagada"); },
  get rejilla() { return css("--rejilla"); },
  get eje() { return css("--eje"); },
};

const SERIES = () => [css("--serie-1"), css("--serie-2"), css("--serie-3"), css("--serie-4"), css("--serie-5")];
const NIVELES = () => [css("--nivel-1"), css("--nivel-2"), css("--nivel-3"), css("--nivel-4"), css("--nivel-5")];

const nf = new Intl.NumberFormat("es-CL");
const num = (n) => (n === null || n === undefined ? "—" : nf.format(Math.round(n)));
const pct = (n) => (n === null || n === undefined ? "—" : `${Math.round(n)}%`);

/* Lo que viene de las ofertas (títulos, empresas) entra como texto, nunca como
   HTML: es contenido de terceros. */
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/* Qué ofertas se cuentan: las activas o todas las vistas. Lo cambia el selector
   de la barra. Estas rutas no dependen de él: los perfiles son para postular
   (siempre activas) y la tendencia necesita el histórico. */
let soloActivas = true;
const SIN_ALCANCE = ["/api/perfiles", "/api/calce", "/api/tendencia"];

async function traer(ruta, extra = "", activas = soloActivas) {
  const alcance = activas && !SIN_ALCANCE.includes(ruta) ? "solo_activas=1" : "";
  const qs = [Q, extra, alcance].filter(Boolean).join("&");
  const r = await fetch(`${ruta}${qs ? "?" + qs : ""}`);
  if (!r.ok) throw new Error(`${ruta} devolvió ${r.status}`);
  return r.json();
}

const $ = (sel) => document.querySelector(sel);

/** Dibuja en un canvas, quitando antes el gráfico que tuviera. */
function graficar(sel, config) {
  Chart.getChart($(sel))?.destroy();
  return new Chart($(sel), config);
}

function tabla(destino, columnas, filas) {
  if (!filas.length) {
    destino.innerHTML = '<p class="vacio">Sin datos para estos filtros.</p>';
    return;
  }
  const th = columnas.map((c) => `<th class="${c.num ? "num" : ""}">${c.titulo}</th>`).join("");
  const tr = filas
    .map((f) => "<tr>" + columnas.map((c) => `<td class="${c.num ? "num" : ""}">${c.valor(f)}</td>`).join("") + "</tr>")
    .join("");
  destino.innerHTML = `<div class="desplazable"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
}

function leyenda(destino, items) {
  destino.innerHTML = items
    .map(
      (i) =>
        `<span class="leyenda__item"><span class="leyenda__marca" style="background:${i.color}"></span>${i.texto}</span>`
    )
    .join("");
}

/* Opciones comunes: rejilla fina y sólida, ejes discretos, tooltip siempre.
 *
 * `plugins` se saca de `extra` antes de mezclar: si se dejara dentro, el spread
 * final lo reemplazaría entero y los gráficos que personalizan el tooltip
 * perderían `legend: {display:false}` — Chart.js pintaría su propia leyenda
 * encima de la nuestra. */
function base({ plugins: pluginsExtra, ...extra } = {}) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 220 },
    interaction: { mode: "nearest", intersect: false },
    ...extra,
    plugins: {
      legend: { display: false },          // las leyendas van en HTML, con tokens de texto
      ...pluginsExtra,
      tooltip: {
        backgroundColor: T.superficie,
        titleColor: T.tinta,
        bodyColor: T.tinta2,
        borderColor: T.eje,
        borderWidth: 1,
        padding: 10,
        cornerRadius: 6,
        displayColors: true,
        boxWidth: 10,
        boxHeight: 10,
        boxPadding: 4,
        ...pluginsExtra?.tooltip,
      },
    },
  };
}

const ejeValor = (titulo) => ({
  grid: { color: T.rejilla, drawTicks: false, lineWidth: 1 },
  border: { display: false },
  ticks: { color: T.apagada, font: { size: 11 }, callback: (v) => nf.format(v) },
  title: titulo ? { display: true, text: titulo, color: T.tinta2, font: { size: 11 } } : undefined,
});

const ejeCategoria = () => ({
  grid: { display: false },
  border: { color: T.eje },
  ticks: { color: T.tinta2, font: { size: 11 }, autoSkip: false },
});

/* ------------------------------------------------------------------ KPIs */

async function pintarKpis() {
  const d = await traer("/api/resumen");
  const desde = d.vistas === d.total_sin_filtrar ? "desde el inicio" : "con estos filtros";
  const tarjetas = [
    // La BD guarda también las vencidas: sin separarlas, el histórico se lee como oferta vigente.
    soloActivas
      ? { valor: num(d.activas), etiqueta: "ofertas activas", nota: `de ${num(d.vistas)} vistas ${desde}` }
      : { valor: num(d.vistas), etiqueta: `ofertas vistas ${desde}`, nota: `${num(d.activas)} siguen activas` },
    { valor: num(d.empresas), etiqueta: "empresas" },
    { valor: num(d.tags), etiqueta: "tecnologías distintas" },
    { valor: pct(d.ofertas ? (100 * d.remotas) / d.ofertas : 0), etiqueta: "remotas", nota: `${num(d.remotas)} de ${num(d.ofertas)}` },
    {
      valor: d.mediana_salario ? num(d.mediana_salario) : "—",
      etiqueta: `mediana ${d.moneda}/mes`,
      nota: `solo ${d.pct_con_salario}% publica sueldo (${num(d.con_salario)} de ${num(d.ofertas)})`,
    },
  ];
  $("#kpis").innerHTML = tarjetas
    .map(
      (t) => `<div class="kpi">
        <div class="kpi__valor">${t.valor}</div>
        <div class="kpi__etiqueta">${t.etiqueta}</div>
        ${t.nota ? `<div class="kpi__nota">${t.nota}</div>` : ""}
      </div>`
    )
    .join("");
  return d;
}

/* ------------------------------------------------------------- top tags */

async function pintarTop() {
  const datos = await traer("/api/top-tags", "limit=25");
  const [oficial, texto] = SERIES();

  leyenda($("#leyenda-top"), [
    { color: oficial, texto: "Tag oficial de la oferta" },
    { color: texto, texto: "Deducido de la descripción" },
  ]);

  graficar("#grafico-top", {
    type: "bar",
    data: {
      labels: datos.map((d) => d.slug),
      datasets: [
        {
          label: "Tag oficial",
          data: datos.map((d) => d.api),
          backgroundColor: oficial,
          borderColor: T.superficie,
          borderWidth: { right: 2 },       // el hueco de 2px que separa los segmentos
          borderSkipped: false,
          borderRadius: { topLeft: 0, bottomLeft: 0, topRight: 4, bottomRight: 4 },
          maxBarThickness: 18,
        },
        {
          label: "Deducido del texto",
          data: datos.map((d) => d.texto),
          backgroundColor: texto,
          borderColor: T.superficie,
          borderWidth: { right: 2 },
          borderSkipped: false,
          borderRadius: { topLeft: 0, bottomLeft: 0, topRight: 4, bottomRight: 4 },
          maxBarThickness: 18,
        },
      ],
    },
    options: base({
      indexAxis: "y",
      scales: { x: { stacked: true, ...ejeValor("ofertas") }, y: { stacked: true, ...ejeCategoria() } },
      plugins: {
        tooltip: {
          callbacks: {
            afterTitle: (ctx) => {
              const d = datos[ctx[0].dataIndex];
              return `${num(d.ofertas)} ofertas en total` + (d.solo_texto ? " · ningún tag oficial" : "");
            },
          },
        },
      },
    }),
  });

  tabla($("#tabla-top"), [
    { titulo: "Tecnología", valor: (d) => esc(d.slug) + (d.solo_texto ? ' <span class="marca-texto">solo texto</span>' : "") },
    { titulo: "Ofertas", num: true, valor: (d) => num(d.ofertas) },
    { titulo: "Tag oficial", num: true, valor: (d) => num(d.api) },
    { titulo: "Del texto", num: true, valor: (d) => num(d.texto) },
  ], datos);

  return datos;
}

/* ---------------------------------------------------------- por seniority */

async function pintarSeniority() {
  const d = await traer("/api/tags-seniority", "limit=12");
  const paleta = NIVELES();
  const colorDe = (clave, i) => (clave === "sin_dato" ? css("--nivel-sin-dato") : paleta[i] || paleta[paleta.length - 1]);

  leyenda(
    $("#leyenda-seniority"),
    d.seniorities.map((s, i) => ({ color: colorDe(s.clave, i), texto: s.nombre }))
  );

  graficar("#grafico-seniority", {
    type: "bar",
    data: {
      labels: d.filas.map((f) => f.slug),
      datasets: d.seniorities.map((s, i) => ({
        label: s.nombre,
        data: d.filas.map((f) => f.conteos[i]),
        backgroundColor: colorDe(s.clave, i),
        borderColor: T.superficie,
        borderWidth: { top: 2 },
        borderSkipped: false,
        borderRadius: { topLeft: 4, topRight: 4 },
        maxBarThickness: 24,
      })),
    },
    options: base({
      scales: { x: { stacked: true, ...ejeCategoria() }, y: { stacked: true, ...ejeValor("ofertas") } },
    }),
  });

  tabla(
    $("#tabla-seniority"),
    [
      { titulo: "Tecnología", valor: (f) => esc(f.slug) },
      ...d.seniorities.map((s, i) => ({ titulo: s.nombre, num: true, valor: (f) => num(f.conteos[i]) })),
      { titulo: "Total", num: true, valor: (f) => num(f.conteos.reduce((a, b) => a + b, 0)) },
    ],
    d.filas
  );
}

/* ---------------------------------------------------------------- tendencia */

let tagsTendencia = [];

/* Etiqueta directa al final de cada línea: es lo que permite leer las series
   sin depender solo del color (3 de los 5 tonos quedan bajo 3:1 en modo claro).
   Las etiquetas se separan si dos líneas acaban a la misma altura — con valores
   pegados (git 248, aws 236, python 235) se solaparían y no se leería ninguna. */
const ALTO_ETIQUETA = 14;

const etiquetasFinales = {
  id: "etiquetasFinales",
  afterDatasetsDraw(chart) {
    const { ctx, chartArea } = chart;
    const puntos = chart.data.datasets
      .map((ds, i) => {
        const meta = chart.getDatasetMeta(i);
        const ultimo = meta.data[meta.data.length - 1];
        return ultimo ? { texto: ds.label, x: ultimo.x, y: ultimo.y } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.y - b.y);

    // Empuja hacia abajo lo justo para que ninguna pise a la anterior.
    let minimo = chartArea.top;
    for (const p of puntos) {
      p.yEtiqueta = Math.max(p.y, minimo);
      minimo = p.yEtiqueta + ALTO_ETIQUETA;
    }
    // Si se salieron por abajo, se recolocan hacia arriba desde el borde.
    const exceso = minimo - ALTO_ETIQUETA - chartArea.bottom;
    if (exceso > 0) puntos.forEach((p) => (p.yEtiqueta -= exceso));

    ctx.save();
    ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = "middle";
    for (const p of puntos) {
      // Guía cuando la etiqueta se ha tenido que separar de su punto.
      if (Math.abs(p.yEtiqueta - p.y) > 1) {
        ctx.strokeStyle = T.rejilla;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x + 3, p.y);
        ctx.lineTo(p.x + 9, p.yEtiqueta);
        ctx.stroke();
      }
      ctx.fillStyle = T.tinta2;              // texto en tinta, nunca en color de serie
      ctx.fillText(p.texto, p.x + 11, p.yEtiqueta);
    }
    ctx.restore();
  },
};

/* El eje X es tiempo real: la distancia entre dos puntos es la que hubo entre
   las dos lecturas. Chart.js pide una librería de fechas para su escala "time";
   con una lineal en milisegundos y estas marcas de calendario no hace falta. */
const DIA = 86400000;
const HUECO = 14 * DIA;      // sin lecturas por más tiempo, la línea va punteada

const fechaCorta = (ms) => new Date(ms).toLocaleDateString("es-CL", { day: "numeric", month: "short", timeZone: "UTC" });

/** Fechas redondas entre dos instantes: días o semanas y, si no caben, inicios de mes. */
function marcasDeTiempo(min, max, caben) {
  const inicio = Math.ceil(min / DIA) * DIA;
  const paso = [1, 2, 7, 14].map((d) => d * DIA).find((p) => (max - min) / p <= caben);
  const marcas = [];
  if (paso) {
    for (let t = inicio; t <= max; t += paso) marcas.push(t);
    return marcas;
  }
  const d = new Date(min);
  const meses = (max - min) / (30.4 * DIA);
  const salto = [1, 2, 3, 6, 12].find((s) => meses / s <= caben) || Math.ceil(meses / caben / 12) * 12;
  // Contados desde enero, para que un salto de 3 caiga en ene, abr, jul y oct.
  for (let m = Math.ceil((d.getUTCMonth() + (d.getUTCDate() > 1 ? 1 : 0)) / salto) * salto; ; m += salto) {
    const t = Date.UTC(d.getUTCFullYear(), m, 1);
    if (t > max) return marcas;
    marcas.push(t);
  }
}

function ejeTiempo(min, max) {
  if (min === max) { min -= DIA; max += DIA; }
  return {
    type: "linear",
    min,
    max,
    grid: { color: T.rejilla, drawTicks: false, lineWidth: 1 },
    border: { color: T.eje },
    afterBuildTicks: (eje) => {
      const caben = Math.max(2, Math.floor(eje.chart.width / 90));
      eje.ticks = marcasDeTiempo(min, max, caben).map((value) => ({ value }));
    },
    ticks: {
      color: T.tinta2,
      font: { size: 11 },
      autoSkip: false,
      maxRotation: 0,
      // El año va solo en la primera marca y cuando cambia.
      callback: (v, i, marcas) => {
        const anio = new Date(v).getUTCFullYear();
        const cambia = i === 0 || new Date(marcas[i - 1].value).getUTCFullYear() !== anio;
        return cambia ? [fechaCorta(v), String(anio)] : fechaCorta(v);
      },
    },
  };
}

async function pintarTendencia() {
  const d = await traer("/api/tendencia", tagsTendencia.length ? `tags=${tagsTendencia.join(",")}` : "");
  const paleta = SERIES();

  const aviso = $("#aviso-tendencia");
  aviso.innerHTML = d.historico_insuficiente
    ? `<div class="aviso aviso--serio"><strong>Histórico insuficiente.</strong>
         Solo hay lecturas de un día. La API únicamente devuelve ofertas activas, así que
         la serie empieza a existir desde la primera ingesta y crece hacia adelante:
         corre <code>python -m gob.ingest --full</code> otro día para tener con qué comparar.</div>`
    : "";

  leyenda(
    $("#leyenda-tendencia"),
    d.series.map((s, i) => ({ color: paleta[i % paleta.length], texto: s.slug }))
  );

  const lecturas = d.series[0]?.puntos || [];
  const instantes = lecturas.map((p) => Date.parse(p.run_at));
  const radio = lecturas.length > 30 ? 2 : 4;       // con lecturas diarias se tocarían
  graficar("#grafico-tendencia", {
    type: "line",
    data: {
      datasets: d.series.map((s, i) => ({
        label: s.slug,
        data: s.puntos.map((p, j) => ({ x: instantes[j], y: p.ofertas })),
        segment: { borderDash: (c) => (c.p1.parsed.x - c.p0.parsed.x > HUECO ? [5, 5] : undefined) },
        borderColor: paleta[i % paleta.length],
        backgroundColor: paleta[i % paleta.length],
        borderWidth: 2,
        pointRadius: radio,
        pointHoverRadius: 6,
        pointBorderColor: T.superficie,     // anillo de 2px del color de la superficie
        pointBorderWidth: radio > 2 ? 2 : 0,
        pointHitRadius: 14,
      })),
    },
    options: base({
      layout: { padding: { right: 96 } },   // sitio para las etiquetas finales
      interaction: { mode: "index", intersect: false },
      scales: {
        x: ejeTiempo(instantes[0] ?? Date.now(), instantes[instantes.length - 1] ?? Date.now()),
        y: { beginAtZero: true, ...ejeValor("ofertas activas") },
      },
      plugins: { tooltip: { callbacks: { title: (ctx) => lecturas[ctx[0].dataIndex].run_at.slice(0, 10) } } },
    }),
    plugins: [etiquetasFinales],
  });

  tabla(
    $("#tabla-tendencia"),
    [
      { titulo: "Fecha", valor: (f) => f.fecha },
      ...d.series.map((s, i) => ({ titulo: esc(s.slug), num: true, valor: (f) => f.valores[i] })),
    ],
    // Una fila por fecha, la más nueva arriba: con lecturas diarias, una columna por fecha no cabría.
    lecturas.length
      ? [
          { fecha: "Variación total", valores: d.series.map((s) => (s.variacion === null ? "—" : (s.variacion > 0 ? "+" : "") + s.variacion)) },
          ...lecturas.map((p, j) => ({ fecha: p.run_at.slice(0, 10), valores: d.series.map((s) => num(s.puntos[j].ofertas)) })).reverse(),
        ]
      : []
  );
}

function montarSelectorTendencia(top) {
  const paleta = SERIES();
  const contenedor = $("#selector-tendencia");
  const candidatos = top.slice(0, 14).map((t) => t.slug);
  tagsTendencia = candidatos.slice(0, 4);

  const pintar = () => {
    contenedor.innerHTML = candidatos
      .map((slug) => {
        const activo = tagsTendencia.includes(slug);
        const color = activo ? paleta[tagsTendencia.indexOf(slug) % paleta.length] : "transparent";
        return `<button type="button" class="pastilla" aria-pressed="${activo}" data-tag="${slug}">
          <span class="pastilla__marca" style="background:${color};${activo ? "" : "border:1px solid var(--eje)"}"></span>${slug}
        </button>`;
      })
      .join("");
  };

  contenedor.addEventListener("click", (ev) => {
    const boton = ev.target.closest("[data-tag]");
    if (!boton) return;
    const slug = boton.dataset.tag;
    if (tagsTendencia.includes(slug)) {
      tagsTendencia = tagsTendencia.filter((t) => t !== slug);
    } else if (tagsTendencia.length < 5) {
      // Tope de 5: por encima, los colores dejan de distinguirse y una línea más
      // no aporta nada que no diga mejor la tabla.
      tagsTendencia.push(slug);
    } else {
      return;
    }
    pintar();
    pintarTendencia();
  });

  pintar();
}

/* ------------------------------------------------------------ co-ocurrencia */

async function pintarCoocurrencia(tag) {
  const d = tag ? await traer("/api/co-ocurrencia", `tag=${encodeURIComponent(tag)}&limit=12`) : { items: [] };
  const color = SERIES()[0];

  graficar("#grafico-coocurrencia", {
    type: "bar",
    data: {
      labels: d.items.map((c) => c.slug),
      datasets: [{
        label: `Ofertas junto a ${tag}`,
        data: d.items.map((c) => c.juntas),
        backgroundColor: color,
        borderRadius: { topRight: 4, bottomRight: 4 },
        maxBarThickness: 16,
      }],
    },
    options: base({
      indexAxis: "y",
      scales: { x: ejeValor(`ofertas junto a ${tag}`), y: ejeCategoria() },
      plugins: {
        tooltip: {
          callbacks: {
            afterLabel: (ctx) => {
              const c = d.items[ctx.dataIndex];
              return [`${pct(c.pct)} de las ofertas de ${tag}`, `lift ${c.lift.toFixed(2)}`];
            },
          },
        },
      },
    }),
  });

  tabla($("#tabla-coocurrencia"), [
    { titulo: "Tecnología", valor: (c) => esc(c.slug) },
    { titulo: "Juntas", num: true, valor: (c) => num(c.juntas) },
    { titulo: `% de ${tag}`, num: true, valor: (c) => pct(c.pct) },
    { titulo: "Lift", num: true, valor: (c) => c.lift.toFixed(2) },
  ], d.items);
}

function montarSelectorCoocurrencia(top) {
  const sel = $("#selector-coocurrencia");
  const elegido = sel.value;
  sel.innerHTML = top.slice(0, 30).map((t) => `<option value="${esc(t.slug)}">${esc(t.slug)}</option>`).join("");
  if (!top.length) return pintarCoocurrencia("");
  // Al cambiar de alcance se conserva la tecnología que se estaba mirando.
  sel.value = top.some((t) => t.slug === elegido) ? elegido : top[0].slug;
  return pintarCoocurrencia(sel.value);
}

/* ------------------------------------------------------------------ sueldos */

async function pintarSalarios() {
  const d = await traer("/api/salarios", "limit=15");
  const color = SERIES()[0];

  $("#nota-salarios").innerHTML = `Mediana del punto medio del rango, en <strong>${d.moneda}/mes</strong>
    (supuesto: la API no expone moneda). Solo se listan las tecnologías con al menos
    ${d.min_muestra} ofertas que publiquen sueldo — el <em>n</em> va siempre a la vista.
    Mediana del conjunto: <strong>${num(d.global.mediana)}</strong> sobre ${num(d.global.n_con_salario)}
    de ${num(d.global.n_total)} ofertas (${d.global.cobertura}%).`;

  graficar("#grafico-salarios", {
    type: "bar",
    data: {
      labels: d.items.map((s) => s.slug),
      datasets: [{
        label: `Mediana ${d.moneda}/mes`,
        data: d.items.map((s) => s.mediana),
        backgroundColor: color,
        borderRadius: { topRight: 4, bottomRight: 4 },
        maxBarThickness: 16,
      }],
    },
    options: base({
      indexAxis: "y",
      scales: { x: ejeValor(`mediana ${d.moneda}/mes`), y: ejeCategoria() },
      plugins: {
        tooltip: {
          callbacks: {
            afterLabel: (ctx) => {
              const s = d.items[ctx.dataIndex];
              return [
                `p25 ${num(s.p25)} · p75 ${num(s.p75)}`,
                `${s.n_con_salario} de ${s.n_total} ofertas publican sueldo (${s.cobertura}%)`,
              ];
            },
          },
        },
      },
    }),
  });

  tabla($("#tabla-salarios"), [
    { titulo: "Tecnología", valor: (s) => esc(s.slug) },
    { titulo: "Mediana", num: true, valor: (s) => num(s.mediana) },
    { titulo: "p25", num: true, valor: (s) => num(s.p25) },
    { titulo: "p75", num: true, valor: (s) => num(s.p75) },
    { titulo: "Con sueldo", num: true, valor: (s) => `${s.n_con_salario}/${s.n_total}` },
  ], d.items);
}

/* ------------------------------------------------------------------ brechas */

async function pintarBrechas() {
  const d = await traer("/api/brechas", "limit=20");
  const panel = $("#panel-brechas");

  if (d.stack_vacio) {
    panel.innerHTML = `<p class="vacio">Rellena <code>data/mi_stack.yml</code> con lo que ya manejas
      y recarga: sin eso, todo el mercado sale como brecha.</p>`;
    return;
  }

  const maximo = Math.max(...d.items.map((b) => b.ofertas), 1);
  const encabezado = `<p class="sub" style="margin-bottom:12px">
      Tu stack cubre de media el <strong>${d.cobertura_media}%</strong> de los tags de cada oferta,
      sobre ${num(d.total_ofertas)} con los filtros actuales.
      Ninguna oferta se cubre al 100%: la lista de tags es una carta a los Reyes, no un requisito.
    </p>`;

  const cuerpo = d.items
    .map(
      (b) => `<tr>
        <td>${esc(b.slug)}${b.solo_texto ? ' <span class="marca-texto">solo texto</span>' : ""}</td>
        <td class="num">${num(b.ofertas)}</td>
        <td style="width:34%"><span class="barra-mini" style="width:${(100 * b.ofertas) / maximo}%"></span></td>
        <td class="num">${pct(b.afinidad)}</td>
      </tr>`
    )
    .join("");

  const cola = d.sin_demanda.length
    ? `<p class="sub" style="margin-top:12px">
         <strong>En tu stack pero sin demanda aquí (${d.sin_demanda.length}):</strong>
         ${d.sin_demanda.map(esc).join(", ")}.
         O el mercado no lo pide, o el nombre no casa con ningún tag — en ese segundo caso
         se arregla con un alias en <code>data/tag_aliases.yml</code>.
       </p>`
    : "";

  panel.innerHTML = `${encabezado}
    <div class="desplazable"><table>
      <thead><tr>
        <th>Tecnología</th><th class="num">Ofertas</th><th></th><th class="num">Afinidad</th>
      </tr></thead>
      <tbody>${cuerpo}</tbody>
    </table></div>${cola}`;
}

/* ----------------------------------------------------------------- empresas */

async function pintarEmpresas() {
  const d = await traer("/api/empresas", "limit=15");
  tabla($("#tabla-empresas"), [
    { titulo: "Empresa", valor: (e) => esc(e.name) },
    { titulo: "Ofertas", num: true, valor: (e) => num(e.ofertas) },
    { titulo: "Con sueldo", num: true, valor: (e) => num(e.con_salario) },
    { titulo: "Stack dominante", valor: (e) => `<span class="tags-oferta">${e.stack.map((s) => esc(s.slug)).join(", ")}</span>` },
  ], d);
}

/* ------------------------------------------------------------------ ofertas */

let offsetOfertas = 0;
const PASO_OFERTAS = 50;
let filasOfertas = [];

const COLUMNAS_OFERTAS = [
  { titulo: "Oferta", valor: (j) => `<a href="${esc(j.url)}" target="_blank" rel="noopener">${esc(j.title)}</a>${j.activa ? "" : ' <span class="marca-fuera" title="No apareció en la última ingesta">vencida</span>'}` },
  { titulo: "Empresa", valor: (j) => esc(j.empresa) || "—" },
  { titulo: "Seniority", valor: (j) => esc(j.seniority) || "—" },
  { titulo: "Modalidad", valor: (j) => esc(j.remote_modality) || "—" },
  { titulo: "Dónde", valor: (j) => (j.paises.map(esc).join(", ") || "—") + (j.ciudades.length ? ` · ${j.ciudades.map(esc).join(", ")}` : "") },
  {
    titulo: `Sueldo ${MONEDA}`,
    num: true,
    valor: (j) => (j.min_salary || j.max_salary ? `${num(j.min_salary)}–${num(j.max_salary)}` : "—"),
  },
  { titulo: "Publicada", valor: (j) => (j.published_at ? new Date(j.published_at * 1000).toISOString().slice(0, 10) : "—") },
  { titulo: "Tecnologías", valor: (j) => `<span class="tags-oferta">${j.tags.slice(0, 8).map(esc).join(", ")}</span>` },
];

/** Lo elegido en los filtros de la lista, sin los campos vacíos. */
function filtrosOfertas() {
  const datos = new FormData($("#filtros-ofertas"));
  return new URLSearchParams([...datos].filter(([, v]) => v.trim())).toString();
}

function montarFiltrosOfertas() {
  const form = $("#filtros-ofertas");
  const aplicar = () => { offsetOfertas = 0; pintarOfertas(); };
  let espera = null;
  form.addEventListener("input", () => {
    clearTimeout(espera);
    espera = setTimeout(aplicar, 200);     // no redibujar con cada tecla
  });
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("reset", () => setTimeout(aplicar));   // el form se vacía después del evento
}

let pedidoOfertas = 0;

async function pintarOfertas(acumular = false) {
  const pedido = ++pedidoOfertas;
  const extra = [filtrosOfertas(), `limit=${PASO_OFERTAS}&offset=${offsetOfertas}`].filter(Boolean).join("&");
  const d = await traer("/api/jobs", extra);
  if (pedido !== pedidoOfertas) return;    // llegó tarde: ya se pidió otra cosa
  filasOfertas = acumular ? filasOfertas.concat(d.items) : d.items;
  tabla($("#tabla-ofertas"), COLUMNAS_OFERTAS, filasOfertas);
  $("#nota-ofertas").textContent = `${num(filasOfertas.length)} de ${num(d.total)} con los filtros actuales, de la más reciente a la más antigua.`;
  const boton = $("#mas-ofertas");
  boton.disabled = filasOfertas.length >= d.total;
  boton.textContent = boton.disabled ? "No hay más" : `Ver ${Math.min(PASO_OFERTAS, d.total - filasOfertas.length)} más`;
}

/* ------------------------------------------------------- ofertas para ti */

const REMOTO_ES = {
  fully_remote: "100% remoto",
  remote_local: "remoto local",
  hybrid: "híbrido",
  temporarily_remote: "remoto temporal",
  no_remote: "presencial",
};
const JORNADA_ES = { full_time: "full time", part_time: "part time", freelance: "freelance", internship: "práctica" };
const CONDICION_ES = { remoto: "modalidad", sueldo_minimo: "sueldo", paises: "país", jornada: "jornada" };

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const unirO = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} o ${xs[xs.length - 1]}`);

function describirCondicion(c) {
  if (c.clave === "sueldo_minimo") return `sueldo ≥ ${num(c.minimo)} ${MONEDA}`;
  if (c.clave === "remoto") return unirO(c.acepto.map((v) => REMOTO_ES[v] || v));
  if (c.clave === "jornada") return unirO(c.acepto.map((v) => JORNADA_ES[v] || v));
  return `país: ${unirO(c.acepto.map(capital))}`;
}

function textoChequeo(ch) {
  if (ch.cumple === null) return ch.clave === "sueldo_minimo" ? "sueldo no publicado" : `${CONDICION_ES[ch.clave]} sin dato`;
  if (ch.clave === "remoto") return REMOTO_ES[ch.detalle] || ch.detalle;
  if (ch.clave === "jornada") return JORNADA_ES[ch.detalle] || ch.detalle;
  if (ch.clave === "sueldo_minimo") return ch.detalle.split("–").map((n) => num(Number(n))).join("–");
  return ch.detalle;
}

function chequeo(ch) {
  const estado = ch.cumple === null ? "nd" : ch.cumple ? "si" : "no";
  const simbolo = { si: "✓", no: "✗", nd: "?" }[estado];
  const tipo = ch.obligatorio ? "obligatorio" : "deseable";
  return `<span class="chequeo chequeo--${estado}" title="${CONDICION_ES[ch.clave]} (${tipo})">${simbolo} ${esc(textoChequeo(ch))}</span>`;
}

let perfilElegido = null;
let offsetCalce = 0;
const PASO_CALCE = 25;
let filasCalce = [];

async function pintarPerfiles() {
  const d = await traer("/api/perfiles");
  const avisos = d.errores.map(
    (e) => `<div class="aviso"><strong>Perfil con errores, no se cargó:</strong> ${esc(e)}</div>`
  );
  if (!d.perfiles.length) {
    avisos.push(`<p class="vacio">No hay perfiles. Crea uno en <code>data/perfiles/</code>
      copiando cualquiera de los de ejemplo, y recarga.</p>`);
  }
  $("#avisos-perfiles").innerHTML = avisos.join("");
  if (!d.perfiles.length) return;

  let guardado = null;
  try { guardado = localStorage.getItem("gob-perfil"); } catch (_) { /* sin storage: da igual */ }
  const slugs = d.perfiles.map((r) => r.perfil.slug);
  perfilElegido = slugs.includes(guardado) ? guardado : slugs[0];

  const contenedor = $("#perfiles");
  contenedor.innerHTML = d.perfiles
    .map((r, i) => {
      const sueldo = r.mediana_salario_buen_calce
        ? `mediana ${num(r.mediana_salario_buen_calce)} ${d.moneda} <span class="apagado">(n=${r.n_salario_buen_calce})</span>`
        : `sin sueldos publicados`;
      const abriria = r.te_abriria.length
        ? `Lo que más te falta: ${r.te_abriria.slice(0, 3).map((t) => esc(t.slug)).join(", ")}`
        : "";
      const insignia = i === 0 && r.buen_calce > 0 ? '<span class="perfil__insignia">más oportunidad</span>' : "";
      return `<button type="button" class="perfil" data-slug="${esc(r.perfil.slug)}" aria-pressed="false">
        <span class="perfil__nombre">${esc(r.perfil.nombre)} ${insignia}</span>
        <span class="perfil__valor">${num(r.buen_calce)}</span>
        <span class="perfil__etiqueta">con buen calce, de ${num(r.evaluadas)} que cumplen lo obligatorio</span>
        <span class="perfil__nota">Mejor puntaje: ${r.mejor_puntaje ?? "—"} · Sueldo del buen calce: ${sueldo}</span>
        ${abriria ? `<span class="perfil__nota">${abriria}</span>` : ""}
      </button>`;
    })
    .join("");

  contenedor.querySelectorAll(".perfil").forEach((b) =>
    b.addEventListener("click", () => {
      perfilElegido = b.dataset.slug;
      try { localStorage.setItem("gob-perfil", perfilElegido); } catch (_) { /* idem */ }
      offsetCalce = 0;
      marcarPerfil();
      pintarCalce();
    })
  );
  marcarPerfil();
  await pintarCalce();
}

function marcarPerfil() {
  document.querySelectorAll(".perfil").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.slug === perfilElegido)));
}

const COLUMNAS_CALCE = [
  {
    titulo: "Puntaje",
    num: true,
    valor: (c) => `<span class="puntaje">${c.puntaje}</span><span class="barra-mini" style="width:${c.puntaje}%"></span>`,
  },
  {
    titulo: "Oferta",
    valor: (c) => `<a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.title)}</a>
      <div class="apagado">${[c.empresa, c.seniority, c.categoria].filter(Boolean).map(esc).join(" · ")}
      ${c.por_categoria ? "" : ' <span class="marca-fuera" title="Es de otra categoría, pero pide algo de tambien_si_pide">otra categoría</span>'}</div>`,
  },
  { titulo: "Calce técnico", num: true, valor: (c) => pct(c.tecnico) },
  {
    titulo: "Tienes",
    valor: (c) =>
      `<span class="tags-oferta">${c.tiene
        .slice(0, 7)
        .map((s) => (c.fuertes.includes(s) ? `<strong>${esc(s)}</strong>` : esc(s)))
        .join(", ")}</span>`,
  },
  { titulo: "Te falta", valor: (c) => `<span class="tags-oferta">${c.falta.slice(0, 5).map(esc).join(", ") || "—"}</span>` },
  { titulo: "Condiciones", valor: (c) => `<span class="chequeos">${c.chequeos.map(chequeo).join("")}</span>` },
  { titulo: "Publicada", valor: (c) => (c.published_at ? new Date(c.published_at * 1000).toISOString().slice(0, 10) : "—") },
];

async function pintarCalce(acumular = false) {
  if (!perfilElegido) return;
  const d = await traer("/api/calce", `perfil=${encodeURIComponent(perfilElegido)}&limit=${PASO_CALCE}&offset=${offsetCalce}`);
  filasCalce = acumular ? filasCalce.concat(d.items) : d.items;

  const obligatorias = d.perfil.condiciones.filter((c) => c.obligatorio).map(describirCondicion);
  const deseables = d.perfil.condiciones.filter((c) => !c.obligatorio).map(describirCondicion);
  const por = d.descartadas_por.map((x) => `${num(x.n)} por ${CONDICION_ES[x.clave]}`).join(", ");
  $("#detalle-perfil").innerHTML = `<div class="detalle-perfil">
      <p><strong>${esc(d.perfil.nombre)}</strong> — ${esc(d.perfil.descripcion)}</p>
      <p class="sub">
        ${obligatorias.length ? `<strong>Obligatorio:</strong> ${esc(obligatorias.join(" · "))}. ` : ""}
        ${deseables.length ? `<strong>Suma puntos:</strong> ${esc(deseables.join(" · "))}.` : ""}
      </p>
      <p class="sub">
        ${num(d.candidatas)} ofertas activas son de este perfil;
        ${d.descartadas ? `${num(d.descartadas)} quedan fuera por lo obligatorio (${por}); ` : ""}
        quedan <strong>${num(d.total)}</strong>, ${num(d.buen_calce)} con buen calce.
        En negrita, lo fuerte del perfil.
      </p>
    </div>`;

  tabla($("#tabla-calce"), COLUMNAS_CALCE, filasCalce);
  const boton = $("#mas-calce");
  boton.hidden = d.total <= PASO_CALCE;
  boton.disabled = filasCalce.length >= d.total;
  boton.textContent = boton.disabled ? "No hay más" : `Ver ${Math.min(PASO_CALCE, d.total - filasCalce.length)} más`;
}

/* ------------------------------------------------------------------- tema */

function montarTema() {
  const boton = $("#conmutador-tema");
  const oscuroAhora = () =>
    document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;

  const etiquetar = () => {
    const oscuro = oscuroAhora();
    boton.textContent = oscuro ? "Tema claro" : "Tema oscuro";
    boton.setAttribute("aria-pressed", String(oscuro));
  };

  boton.addEventListener("click", () => {
    try {
      localStorage.setItem("gob-tema", oscuroAhora() ? "claro" : "oscuro");
    } catch (_) {
      return;   // sin storage (p. ej. dentro de un iframe aislado) no hay cómo recordarlo
    }
    // Chart.js congela los colores al crear el gráfico: recargar es más honesto
    // (y más corto) que reconstruir los siete a mano.
    location.reload();
  });

  etiquetar();
}

/* ------------------------------------------------------------- navegación */

/** Marca en la barra la sección que se está mirando. */
function montarNavegacion() {
  const nav = $("#navegacion");
  const enlaces = [...nav.querySelectorAll("a")];
  const secciones = enlaces.map((a) => $(a.getAttribute("href")));
  let actual = null;

  const marcar = () => {
    const linea = nav.getBoundingClientRect().bottom + 24;
    const arriba = secciones.map((s) => Math.round(s.getBoundingClientRect().top));
    const alFinal = innerHeight + scrollY >= document.documentElement.scrollHeight - 2;

    // Las últimas secciones no alcanzan a subir hasta la barra: al final de la
    // página vale cualquiera de las que se ven. Y dos paneles en la misma fila
    // empatan. En ambos casos manda la que se eligió con un clic.
    const pasadas = arriba.filter((y) => y <= linea);
    const tope = pasadas.length ? Math.max(...pasadas) : arriba[0];
    const candidatas = enlaces.filter((_, i) => arriba[i] === tope || (alFinal && arriba[i] > tope));
    const elegida = candidatas.find((a) => a.hash === location.hash)
      || candidatas[alFinal ? candidatas.length - 1 : 0];

    if (elegida === actual) return;
    actual = elegida;
    enlaces.forEach((a) => (a === elegida ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
    // En el teléfono la barra no cabe entera: se corre para mostrar la marcada.
    nav.scrollLeft = elegida.offsetLeft - (nav.clientWidth - elegida.offsetWidth) / 2;
  };

  let pendiente = false;
  const pedir = () => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(() => { pendiente = false; marcar(); });
  };
  addEventListener("scroll", pedir, { passive: true });
  addEventListener("resize", pedir);
  addEventListener("hashchange", pedir);
  marcar();
}

/* --------------------------------------------------------------- arranque */

/** Todo lo que cambia con el selector Activas / Todas. */
async function pintarSegunAlcance() {
  document.querySelectorAll("#alcance button").forEach((b) =>
    b.setAttribute("aria-pressed", String((b.dataset.alcance === "activas") === soloActivas))
  );
  const resumen = await pintarKpis();
  document.body.classList.toggle("sin-ofertas", !resumen.ofertas);
  offsetOfertas = 0;
  await Promise.all([
    pintarTop().then(montarSelectorCoocurrencia),
    pintarSeniority(),
    pintarSalarios(),
    pintarBrechas(),
    pintarEmpresas(),
    pintarOfertas(),
  ]);
}

function montarAlcance() {
  let turno = Promise.resolve();      // de a uno: dos cambios seguidos no se mezclan
  $("#alcance").addEventListener("click", (ev) => {
    const boton = ev.target.closest("[data-alcance]");
    if (!boton) return;
    turno = turno.then(() => {
      soloActivas = boton.dataset.alcance === "activas";
      try { localStorage.setItem("gob-alcance", boton.dataset.alcance); } catch (_) { /* sin storage: da igual */ }
      return pintarSegunAlcance();
    }).catch(mostrarError);
  });
}

async function iniciar() {
  montarTema();
  montarNavegacion();
  try { soloActivas = localStorage.getItem("gob-alcance") !== "todas"; } catch (_) { /* idem */ }
  $("#selector-coocurrencia").addEventListener("change", (ev) => pintarCoocurrencia(ev.target.value));

  // Las tecnologías de la evolución salen del histórico, que es lo que dibuja.
  montarSelectorTendencia(await traer("/api/top-tags", "limit=25", false));
  await Promise.all([pintarSegunAlcance(), pintarPerfiles(), pintarTendencia()]);
  montarAlcance();

  // Al abrir un enlace con #seccion, el navegador saltó antes de que los paneles
  // tuvieran su alto definitivo: se repite el salto ya con todo pintado.
  if (location.hash.length > 1) {
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" });
  }

  montarFiltrosOfertas();
  $("#mas-ofertas").addEventListener("click", () => {
    offsetOfertas += PASO_OFERTAS;
    pintarOfertas(true);
  });
  $("#mas-calce").addEventListener("click", () => {
    offsetCalce += PASO_CALCE;
    pintarCalce(true);
  });
}

function mostrarError(err) {
  console.error(err);
  document.querySelector("main").insertAdjacentHTML(
    "afterbegin",
    `<div class="aviso aviso--serio"><strong>Error cargando los datos.</strong> ${err.message}</div>`
  );
}

iniciar().catch(mostrarError);
