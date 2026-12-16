// ¿A qué playa voy? Cruza el pronóstico de viento con la orientación de cada playa
// y la sombra de los edificios, y arma un ranking para la hora elegida.
// Reutiliza los datos y la geometría de la página de sombras (../sombras/).

const { CENTRO, ZONA, AJUSTES, prepararPlayas, hhmm, aMinutos, fechaHora, hoyISO, sumarDias } = window.OsmMdp;
const S = window.Sombras;
const proy = S.proyeccion(CENTRO[0], CENTRO[1]);
const $ = (id) => document.getElementById(id);
const DATOS_SOMBRAS = "../sombras/data/";

// --- Supuestos del modelo (calibrables) ---------------------------------------
// Fracción del viento que se siente según de dónde viene respecto de la playa:
// 1 si viene del mar de frente, F_TIERRA si viene de tierra, intermedio de costado.
const F_TIERRA = 0.45;
const VIENTO_COMODO = 8;      // km/h efectivos que no molestan
const PUNTOS_POR_KMH = 3;     // cuánto resta cada km/h por encima de eso
const PESO_RAFAGAS = 0.6;     // el viento que cuenta es máx(promedio, PESO_RAFAGAS × ráfagas)
const CALOR_DESDE = 26;       // sensación térmica (°C) desde la que la brisa del mar se agradece
const KMH_POR_GRADO = 1.5;    // cuánto sube VIENTO_COMODO por grado sobre CALOR_DESDE, con viento del mar
const CALOR_MAX_KMH = 6;      // tope de esa suba (el viento de tierra no refresca: no suma)
const SOL_SUFICIENTE = 50;    // % de arena al sol que alcanza: con más, la sombra no resta
// Avisos
const UV_ALTO = 8;
const RAFAGAS_FUERTES = 45;   // km/h
const LLUVIA_PROBABLE = 50;   // %
const DIAS_PRONOSTICO = 7;
const DIAS_CONFIABLES = 3;    // desde el cuarto día, el viento pronosticado cambia bastante
const HORAS_GRAFICO = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
const DIAS_SEMANA = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const COLORES_PLAYA = ["#185fa5", "#d85a30", "#1d9e75", "#7f77dd", "#ba7517", "#d4537e"];
// Viento de varios modelos: cuando no se ponen de acuerdo, el promedio esconde que
// alguno rota el viento al mar. Se usan todos para el puntaje y para avisar el riesgo.
const MODELOS = [
  ["ecmwf_ifs025", "ECMWF"], ["gfs_seamless", "GFS"], ["icon_seamless", "ICON"],
  ["ukmo_seamless", "UKMO"], ["meteofrance_seamless", "Météo-France"], ["gem_seamless", "GEM"],
];
const MOLESTA_PUNTOS = 85;    // un modelo "trae viento del mar" a una playa si viene del mar y su puntaje de viento baja de esto
const HORAS_ADELANTE = 4;     // cuánto mira hacia adelante el aviso de cambio de viento
const BAJA_SENSACION = 3;     // °C de caída de la sensación térmica que también avisa
const PLAYAS_EN_GRAFICO = 5;  // las de mejor puntaje promedio del día (más la elegida)
const ETIQUETAS_FIJAS = 5;    // en el mapa, las primeras del ranking llevan el nombre siempre visible

const PUNTOS_CARDINALES = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
const cardinal = (g) => PUNTOS_CARDINALES[Math.round((((g % 360) + 360) % 360) / 22.5) % 16];
const clase = (p) => (p >= 70 ? "bueno" : p >= 45 ? "regular" : "malo");
// Colores vivos y borde del mismo color: sobre la foto satelital, un borde oscuro no se ve
const COLOR_CLASE = {
  bueno: { borde: "#5ee02b", relleno: "#7cf04a" },
  regular: { borde: "#ffab00", relleno: "#ffc233" },
  malo: { borde: "#ff4d2e", relleno: "#ff7a5c" },
};

// --- Pronóstico -------------------------------------------------------------------

async function pedirJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${new URL(url).hostname} respondió ${r.status}`);
  return r.json();
}

async function cargarPronostico() {
  const comun = { timezone: "America/Argentina/Buenos_Aires", forecast_days: DIAS_PRONOSTICO };
  const punto = { latitude: CENTRO[0], longitude: CENTRO[1], wind_speed_unit: "kmh" };
  const [tiempo, modelos] = await Promise.all([
    pedirJSON("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
      ...comun, ...punto,
      hourly: "temperature_2m,apparent_temperature,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,precipitation_probability,uv_index",
    })),
    // Si esta falla, la página sigue con el viento de la mezcla de Open-Meteo
    pedirJSON("https://api.open-meteo.com/v1/forecast?" + new URLSearchParams({
      ...comun, ...punto,
      models: MODELOS.map(([id]) => id).join(","),
      hourly: "wind_speed_10m,wind_direction_10m,wind_gusts_10m",
    })).then((r) => r.hourly).catch(() => null),
  ]);
  // El modelo marino necesita un punto en el agua: un poco al este de la costa
  const puntoMar = { latitude: CENTRO[0], longitude: ZONA.este + 0.03 };
  let mar = null;
  // sea_level_height_msl: nivel del mar con marea (modelo; Open-Meteo aclara que no sirve para navegar)
  for (const variables of [
    "wave_height,sea_surface_temperature,sea_level_height_msl", "wave_height,sea_surface_temperature", "wave_height",
  ]) {
    try {
      mar = await pedirJSON("https://marine-api.open-meteo.com/v1/marine?" +
        new URLSearchParams({ ...comun, ...puntoMar, hourly: variables }));
      break;
    } catch {
      /* se prueba con menos variables; si falla todo, se sigue sin datos del mar */
    }
  }
  return { tiempo: tiempo.hourly, modelos, mar: mar ? mar.hourly : null };
}

function datosHora(pron, fecha, hora) {
  const clave = `${fecha}T${String(hora).padStart(2, "0")}:00`;
  const i = pron.tiempo.time.indexOf(clave);
  if (i < 0) return null;
  const t = pron.tiempo;
  const j = pron.mar ? pron.mar.time.indexOf(clave) : -1;
  const k = pron.modelos ? pron.modelos.time.indexOf(clave) : -1;
  const m = pron.modelos;
  return {
    temp: t.temperature_2m[i],
    sensacion: t.apparent_temperature[i],
    viento: t.wind_speed_10m[i],
    vientoDesde: t.wind_direction_10m[i],
    rafagas: t.wind_gusts_10m[i],
    nubes: t.cloud_cover[i],
    lluvia: t.precipitation_probability[i],
    uv: t.uv_index?.[i] ?? null,
    olas: j >= 0 ? pron.mar.wave_height?.[j] : null,
    agua: j >= 0 ? pron.mar.sea_surface_temperature?.[j] ?? null : null,
    marea: j >= 0 ? marea(pron.mar, j) : null,
    // Viento de cada modelo (sin los que no llegan a ese día)
    modelos: k < 0 ? [] : MODELOS.map(([id, nombre]) => ({
      nombre,
      viento: m[`wind_speed_10m_${id}`]?.[k],
      vientoDesde: m[`wind_direction_10m_${id}`]?.[k],
      rafagas: m[`wind_gusts_10m_${id}`]?.[k],
    })).filter((x) => x.viento != null && x.vientoDesde != null),
  };
}

// Marea a partir de la serie horaria del nivel del mar: si sube o baja, y el próximo
// extremo (pleamar o bajamar) con la hora afinada por una parábola entre tres horas.
function marea(mar, j) {
  const y = mar.sea_level_height_msl;
  if (!y || y[j] == null || y[j - 1] == null || y[j + 1] == null) return null;
  for (let i = j; i < y.length - 1; i++) {
    const [a, b, c] = [y[i - 1], y[i], y[i + 1]];
    if (a == null || b == null || c == null) break;
    const alta = b > a && b >= c;
    if (!alta && !(b < a && b <= c)) continue;
    const curvatura = a - 2 * b + c;
    const desplazamiento = curvatura ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / curvatura)) : 0;
    const [fecha, hora] = mar.time[i].split("T");
    const minutos = (Math.round((Number(hora.slice(0, 2)) + desplazamiento) * 60) + 1440) % 1440;
    return { sube: y[j + 1] > y[j - 1], extremo: alta ? "pleamar" : "bajamar", hora: hhmm(minutos), fecha };
  }
  return { sube: y[j + 1] > y[j - 1], extremo: null };
}

// --- Modelo ----------------------------------------------------------------------

// Cuánto molesta un viento (velocidad, de dónde viene, ráfagas) en una playa
function vientoEn(playa, viento, desde, rafagas, sensacion) {
  const exp = S.exposicion(playa.rumboMar, desde);
  const delMar = (1 + exp.coseno) / 2;   // 1 de frente desde el mar, 0 desde tierra
  const sentido = Math.max(viento, PESO_RAFAGAS * (rafagas ?? 0));
  const efectivo = sentido * (F_TIERRA + (1 - F_TIERRA) * delMar);
  const calor = Math.min(CALOR_MAX_KMH, Math.max(0, sensacion - CALOR_DESDE) * KMH_POR_GRADO);
  const comodo = VIENTO_COMODO + calor * delMar;
  const puntos = Math.max(0, Math.min(100, 100 - Math.max(0, efectivo - comodo) * PUNTOS_POR_KMH));
  return { exp, efectivo, puntos };
}

function evaluar(playa, cond, sombra, prioridad) {
  // Lo que se muestra (tipo de viento, km/h efectivos) sale de la mezcla de Open-Meteo;
  // el puntaje de viento es el promedio de los modelos, así pesa si alguno rota al mar.
  const { exp, efectivo, puntos } = vientoEn(playa, cond.viento, cond.vientoDesde, cond.rafagas, cond.sensacion);
  const porModelo = cond.modelos.map((m) => {
    const v = vientoEn(playa, m.viento, m.vientoDesde, m.rafagas, cond.sensacion);
    return { ...m, molesta: v.exp.tipo === "del mar" && v.puntos < MOLESTA_PUNTOS, puntos: v.puntos };
  });
  const puntosViento = porModelo.length ? porModelo.reduce((a, m) => a + m.puntos, 0) / porModelo.length : puntos;
  const delMar = porModelo.filter((m) => m.molesta);
  const riesgo = { n: delMar.length, total: porModelo.length, modelos: delMar };
  // Mientras quede SOL_SUFICIENTE % de arena al sol hay lugar: recién ahí la sombra empieza a restar
  const puntosSol = sombra === null ? 0 : Math.min(100, (100 * (100 - sombra)) / SOL_SUFICIENTE);
  const w = prioridad / 100;
  const pesoSol = (1 - w) * (1 - (cond.nubes ?? 0) / 100);   // con cielo cubierto la sombra importa menos
  const puntaje = (w + pesoSol) > 0 ? (w * puntosViento + pesoSol * puntosSol) / (w + pesoSol) : puntosViento;
  return { exp, efectivo, puntosViento, puntosSol, sombra, riesgo, puntaje: Math.round(puntaje) };
}

async function iniciar() {
  const avisar = (t) => ($("estado").textContent = t);
  avisar("Cargando pronóstico y datos de las playas…");
  const [{ osm }, alturas, pron] = await Promise.all([
    window.OsmMdp.cargarOSM(DATOS_SOMBRAS, avisar),
    window.OsmMdp.cargarAlturas(DATOS_SOMBRAS),
    cargarPronostico(),
  ]);
  const { edificios, playas: todas, costas } = S.parsearOSM(osm);
  const playas = prepararPlayas(todas).sort((a, b) => b.lat - a.lat);
  if (!playas.length) throw new Error("no hay playas en los datos de OpenStreetMap");

  const costasXY = costas.map((c) => c.ll.map(proy.aXY));
  edificios.forEach((e) => {
    e.xy = e.ll.map(proy.aXY);
    e.h = S.altura(e.tags, alturas.manual[e.id], AJUSTES.alturaDefecto, alturas.satelite[e.id]).h;
  });
  playas.forEach((p) => {
    p.xy = p.ll.map(proy.aXY);
    p.puntos = S.muestrear(p.xy, 1500);
    const o = S.orientacionPlaya(p.xy, costasXY);
    p.rumboMar = o.rumbo;
    p.fuenteRumbo = o.fuente;
    p.borde = S.bordeTierra(p.xy, p.rumboMar);   // muro de la costanera
  });
  avisar(`${playas.length} playas · pronóstico actualizado ${new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Argentina/Buenos_Aires" })}`);

  // --- Mapa
  const mapa = L.map("mapa", { zoomSnap: 0.5 });
  const satelite = L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    { maxZoom: 20, maxNativeZoom: 19, attribution: "Imágenes © Esri, Maxar, Earthstar Geographics" }
  ).addTo(mapa);
  const calles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 20, maxNativeZoom: 19, attribution: "© OpenStreetMap",
  });
  L.control.layers({ "Satélite": satelite, "Calles": calles }, null, { position: "topleft" }).addTo(mapa);

  mapa.createPane("sombras").style.zIndex = 390;
  mapa.getPane("sombras").style.opacity = 0.4;
  const rendererSombras = L.canvas({ pane: "sombras" });
  const capaSombras = L.layerGroup().addTo(mapa);

  playas.forEach((p) => {
    p.capa = L.polygon(p.ll.map(([lon, lat]) => [lat, lon]), { weight: 5, fillOpacity: 0.85 }).addTo(mapa);
    p.capa.on("click", () => { estado.elegida = p; dibujar(); });
  });
  mapa.fitBounds(L.featureGroup(playas.map((p) => p.capa)).getBounds(), { padding: [40, 40] });

  const controlViento = L.control({ position: "topright" });
  controlViento.onAdd = () => L.DomUtil.create("div", "viento");
  controlViento.addTo(mapa);

  // --- Estado: arranca en la próxima media hora; de noche, mañana a las 11
  const ahora = aMinutos(new Date());
  const estado = {
    fecha: hoyISO(),
    minutos: Math.min(Math.max(Math.ceil(ahora / 30) * 30, 8 * 60), 21 * 60),
    prioridad: 60,
    elegida: null,
    verSombras: true,
  };
  if (ahora > 21 * 60) {
    estado.fecha = sumarDias(estado.fecha, 1);
    estado.minutos = 11 * 60;
  }
  // ?fecha=2027-01-10&hora=17 abre en ese día y hora (para compartir el link)
  const pedido = new URLSearchParams(location.search);
  if (/^\d{4}-\d{2}-\d{2}$/.test(pedido.get("fecha") || "")) estado.fecha = pedido.get("fecha");
  const horaPedida = Number(pedido.get("hora"));
  if (horaPedida >= 8 && horaPedida <= 21) estado.minutos = Math.round(horaPedida * 2) * 30;

  // Sombra por playa, con caché por fecha y minuto
  const cacheSombras = new Map();
  function sombrasEn(fecha, min) {
    const clave = `${fecha} ${min}`;
    if (cacheSombras.has(clave)) return cacheSombras.get(clave);
    const s = S.sol(SunCalc, fechaHora(fecha, min), CENTRO[0], CENTRO[1]);
    let poligonos = null;
    let porPlaya = playas.map(() => null);
    if (s.altura > 0) {
      poligonos = edificios.map((e) => S.sombraEdificio(e.xy, e.h, s, AJUSTES.desnivel)).filter(Boolean);
      if (AJUSTES.desnivel > 0) {
        playas.forEach((p) => p.borde.forEach((t) => poligonos.push(S.sombraMuro(t, AJUSTES.desnivel, s))));
      }
      const indice = S.indexar(poligonos);
      porPlaya = playas.map((p) => S.porcentajeSombra(p.puntos, indice));
    }
    const r = { s, poligonos, porPlaya };
    cacheSombras.set(clave, r);
    return r;
  }

  function evaluarTodas(fecha, min) {
    const cond = datosHora(pron, fecha, Math.min(23, Math.round(min / 60)));
    if (!cond) return null;
    const { porPlaya, poligonos, s } = sombrasEn(fecha, min);
    const res = playas.map((p, i) => ({ playa: p, ...evaluar(p, cond, porPlaya[i], estado.prioridad) }));
    return { cond, res, poligonos, s };
  }

  // --- Dibujo
  function dibujarDias() {
    const hoy = hoyISO();
    const opciones = Array.from({ length: DIAS_PRONOSTICO }, (_, n) => {
      const f = sumarDias(hoy, n);
      const d = new Date(`${f}T12:00:00Z`);
      return [n === 0 ? "Hoy" : n === 1 ? "Mañana" : `${DIAS_SEMANA[d.getUTCDay()]} ${d.getUTCDate()}`, f, n];
    });
    $("dias").innerHTML = opciones.map(([t, f]) =>
      `<button type="button" data-f="${f}" aria-pressed="${f === estado.fecha}">${t}</button>`).join("");
    const lejos = opciones.find(([, f]) => f === estado.fecha)?.[2] >= DIAS_CONFIABLES;
    $("nota-dias").hidden = !lejos;
    $("dias").querySelectorAll("button").forEach((b) => (b.onclick = () => {
      estado.fecha = b.dataset.f;
      dibujarDias();
      dibujar();
      dibujarGrafico();
    }));
  }

  function dibujar() {
    $("hora-valor").textContent = hhmm(estado.minutos);
    const ev = evaluarTodas(estado.fecha, estado.minutos);
    if (!ev) {
      $("recomendacion").innerHTML = `<p class="porque">No hay pronóstico para ese día y hora.</p>`;
      return;
    }
    const { cond, res, poligonos, s } = ev;
    // A igual puntaje (pasa en días buenos), gana la de menos viento y después la de menos sombra
    const orden = res.slice().sort((a, b) =>
      b.puntaje - a.puntaje || a.efectivo - b.efectivo || (a.sombra ?? 100) - (b.sombra ?? 100));
    const mejor = orden[0];
    const empatadas = orden.filter((r) => r.puntaje === mejor.puntaje).length - 1;
    if (!estado.elegida) estado.elegida = mejor.playa;

    const sinSol = s.altura <= 0;
    $("recomendacion").innerHTML = `
      <p class="titulo">${sinSol ? "Ya no hay sol a esa hora" : "Mejor opción"}${
        empatadas ? ` · empatada con ${empatadas} más, todas andan bien` : ""}</p>
      <p class="playa">${mejor.playa.etiqueta}</p>
      <p class="porque">${razon(mejor, cond)}</p>`;

    $("condiciones").innerHTML =
      `<dt>Viento</dt><dd>${Math.round(cond.viento)} km/h del ${cardinal(cond.vientoDesde)}, ráfagas de ${Math.round(cond.rafagas)}</dd>` +
      `<dt>Temperatura</dt><dd>${Math.round(cond.temp)}° (sensación ${Math.round(cond.sensacion)}°)</dd>` +
      `<dt>Nubes</dt><dd>${cond.nubes}%</dd>` +
      (cond.olas !== null && cond.olas !== undefined ? `<dt>Olas</dt><dd>${cond.olas.toFixed(1)} m</dd>` : "") +
      (cond.agua !== null && cond.agua !== undefined ? `<dt>Agua</dt><dd>${Math.round(cond.agua)}°</dd>` : "") +
      (cond.uv !== null && !sinSol ? `<dt>UV</dt><dd>${Math.round(cond.uv)}${cond.uv >= UV_ALTO ? " (muy alto)" : ""}</dd>` : "") +
      (cond.marea ? `<dt>Marea</dt><dd>${textoMarea(cond.marea)}</dd>` : "") +
      (cond.modelos.length ? `<dt>Modelos</dt><dd class="modelos">${cond.modelos.map((m) =>
        `${m.nombre} ${Math.round(m.viento)} ${cardinal(m.vientoDesde)}`).join(" · ")}</dd>` : "");
    const alertas = [
      loQueViene(estado.elegida),
      cond.lluvia >= LLUVIA_PROBABLE && `${cond.lluvia}% de probabilidad de lluvia a esa hora.`,
      cond.rafagas >= RAFAGAS_FUERTES && `Ráfagas de ${Math.round(cond.rafagas)} km/h: ojo con las sombrillas.`,
      !sinSol && cond.uv >= UV_ALTO && `UV ${Math.round(cond.uv)}: protector y sombrilla.`,
    ].filter(Boolean);
    $("alertas").innerHTML = alertas.map((t) => `<p class="aviso">${t}</p>`).join("");

    $("ranking").innerHTML = orden.map((r) => `
      <li data-id="${r.playa.id}" class="${r.playa === estado.elegida ? "activa" : ""}">
        <span class="puntaje p-${clase(r.puntaje)}">${r.puntaje}</span>
        <span class="nombre">${r.playa.etiqueta}</span>
        <span class="detalle">Viento ${r.exp.tipo} · ${Math.round(r.efectivo)} km/h efectivos ·
          ${r.sombra === null ? "sin sol" : Math.round(r.sombra) + "% en sombra"}${
          r.riesgo.n ? ` · <span class="riesgo">viento del mar en ${r.riesgo.n} de ${r.riesgo.total} modelos</span>` : ""}</span>
      </li>`).join("");
    $("ranking").querySelectorAll("li").forEach((li) => (li.onclick = () => {
      estado.elegida = playas.find((p) => p.id === li.dataset.id);
      dibujar();
      dibujarGrafico();
    }));

    const conEtiqueta = new Set([...orden.slice(0, ETIQUETAS_FIJAS).map((r) => r.playa), estado.elegida]);
    res.forEach((r) => {
      const c = COLOR_CLASE[clase(r.puntaje)];
      r.playa.capa.setStyle({
        color: c.borde, fillColor: c.relleno, weight: r.playa === estado.elegida ? 8 : 5,
      });
      r.playa.capa.unbindTooltip().bindTooltip(`${r.playa.etiqueta} · ${r.puntaje}`, {
        permanent: conEtiqueta.has(r.playa), direction: "right", className: "etiqueta-playa", offset: [8, 0],
      });
    });

    capaSombras.clearLayers();
    if (estado.verSombras && poligonos) {
      poligonos.forEach((pol) => L.polygon(pol.map(proy.aLatLon), {
        renderer: rendererSombras, pane: "sombras", stroke: false, fillColor: "#000", fillOpacity: 1, interactive: false,
      }).addTo(capaSombras));
    }

    const hacia = (cond.vientoDesde + 180) % 360;
    document.querySelector(".viento").innerHTML = `
      <svg width="36" height="36" viewBox="-18 -18 36 36" aria-hidden="true">
        <g transform="rotate(${hacia})"><path d="M0,13 L0,-5" stroke="#185fa5" stroke-width="2.5"/><path d="M0,-14 L6,-4 L-6,-4 Z" fill="#185fa5"/></g>
      </svg>${Math.round(cond.viento)} km/h<br>del ${cardinal(cond.vientoDesde)}`;
    actualizarMarcaGrafico();
  }

  // Mira las horas siguientes en la playa elegida: si la mayoría de los modelos rota
  // el viento al mar (y ahora no), o si la sensación térmica cae, avisa a qué hora
  // y qué playas quedan más reparadas.
  function loQueViene(playa) {
    if (!playa) return null;
    const h0 = Math.round(estado.minutos / 60);
    const ahora = evaluarTodas(estado.fecha, h0 * 60);
    if (!ahora) return null;
    const r0 = ahora.res.find((r) => r.playa === playa);
    const mayoria = (r) => r.riesgo.total > 0 && 2 * r.riesgo.n >= r.riesgo.total;
    for (let h = h0 + 1; h <= Math.min(21, h0 + HORAS_ADELANTE); h++) {
      const ev = evaluarTodas(estado.fecha, h * 60);
      if (!ev) break;
      const r = ev.res.find((x) => x.playa === playa);
      const rota = mayoria(r) && !mayoria(r0);
      const enfria = ahora.cond.sensacion - ev.cond.sensacion >= BAJA_SENSACION;
      if (!rota && !enfria) continue;
      const partes = [];
      if (rota) {
        const desde = direccionMedia(r.riesgo.modelos.map((m) => m.vientoDesde));
        const kmh = Math.round(r.riesgo.modelos.reduce((a, m) => a + m.viento, 0) / r.riesgo.n);
        partes.push(`${r.riesgo.n} de ${r.riesgo.total} modelos rotan el viento al ${cardinal(desde)} (~${kmh} km/h), ` +
          `que en ${playa.etiqueta} viene del mar`);
      }
      if (enfria) partes.push(`la sensación baja de ${Math.round(ahora.cond.sensacion)}° a ${Math.round(ev.cond.sensacion)}°`);
      const reparadas = ev.res.filter((x) => x.playa !== playa && !mayoria(x) && x.puntaje >= r.puntaje + 10)
        .sort((a, b) => b.puntaje - a.puntaje).slice(0, 2).map((x) => x.playa.etiqueta);
      return `Ojo, a eso de las ${h} h: ${partes.join(" y ")}.` +
        (reparadas.length ? ` Si te quedás, ${reparadas.join(" o ")} ${reparadas.length > 1 ? "quedan" : "queda"} más reparada${reparadas.length > 1 ? "s" : ""}.` : "");
    }
    return null;
  }

  // Promedio de direcciones (en grados), como vectores: el de 350° y 10° es 0°, no 180°
  function direccionMedia(grados) {
    const x = grados.reduce((a, g) => a + Math.sin((g * Math.PI) / 180), 0);
    const y = grados.reduce((a, g) => a + Math.cos((g * Math.PI) / 180), 0);
    return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
  }

  function textoMarea(m) {
    const tendencia = m.sube ? "subiendo" : "bajando";
    if (!m.extremo) return tendencia;
    const dia = m.fecha === estado.fecha ? "" : " (al día siguiente)";
    return `${tendencia}, ${m.extremo} ~${m.hora}${dia}`;
  }

  function razon(r, cond) {
    const partes = [];
    if (r.exp.tipo === "de tierra") partes.push(`el viento del ${cardinal(cond.vientoDesde)} le llega desde tierra, queda más reparada`);
    else if (r.exp.tipo === "de costado") partes.push(`el viento le pega de costado (${Math.round(r.efectivo)} km/h efectivos)`);
    else partes.push(`el viento le llega del mar (${Math.round(r.efectivo)} km/h efectivos), pero es la mejor combinación`);
    if (r.sombra !== null) {
      partes.push(r.sombra < 10 ? "sin sombra de edificios" : `${Math.round(r.sombra)}% de la playa en sombra`);
    }
    if (cond.sensacion > CALOR_DESDE && r.exp.tipo !== "de tierra") partes.push("hace calor, así que la brisa del mar se agradece");
    if (PESO_RAFAGAS * cond.rafagas > cond.viento) partes.push(`las ráfagas de ${Math.round(cond.rafagas)} km/h pesan más que el promedio`);
    if (cond.nubes >= 70) partes.push("cielo cubierto, así que la sombra pesa poco");
    if (r.riesgo.n) partes.push(`ojo: ${r.riesgo.n} de ${r.riesgo.total} modelos le traen viento del mar a esa hora`);
    const texto = partes.join("; ");
    return texto.charAt(0).toUpperCase() + texto.slice(1) + ".";
  }

  // --- Gráfico: puntaje por hora para cada playa
  let grafico = null;
  function dibujarGrafico() {
    const series = playas.map(() => []);
    HORAS_GRAFICO.forEach((h) => {
      const ev = evaluarTodas(estado.fecha, h * 60);
      playas.forEach((_, i) => series[i].push(ev ? ev.res[i].puntaje : null));
    });
    // Solo las mejores del día y la elegida: con todas, el gráfico es ilegible
    const promedio = (v) => { const ok = v.filter((x) => x !== null); return ok.length ? ok.reduce((a, b) => a + b) / ok.length : -1; };
    const indices = playas.map((_, i) => i).sort((a, b) => promedio(series[b]) - promedio(series[a]))
      .slice(0, PLAYAS_EN_GRAFICO);
    const elegida = playas.indexOf(estado.elegida);
    if (elegida >= 0 && !indices.includes(elegida)) indices.push(elegida);
    const datos = {
      labels: HORAS_GRAFICO.map((h) => `${h}h`),
      datasets: indices.map((i, k) => ({
        label: playas[i].etiqueta, data: series[i],
        borderColor: COLORES_PLAYA[k % COLORES_PLAYA.length], backgroundColor: COLORES_PLAYA[k % COLORES_PLAYA.length],
        borderWidth: playas[i] === estado.elegida ? 3 : 1.5, pointRadius: 0, tension: 0.25,
      })),
    };
    if (grafico) {
      grafico.data = datos;
      grafico.update();
    } else {
      grafico = new Chart($("grafico"), {
        type: "line",
        data: datos,
        options: {
          maintainAspectRatio: false, animation: false,
          interaction: { mode: "index", intersect: false },
          plugins: { legend: { labels: { boxWidth: 10, font: { size: 11 } } } },
          scales: { y: { min: 0, max: 100, title: { display: true, text: "puntaje" } } },
          onClick: (_, el) => {
            if (!el.length) return;
            estado.minutos = HORAS_GRAFICO[el[0].index] * 60;
            $("hora").value = estado.minutos;
            dibujar();
          },
        },
      });
    }
    actualizarMarcaGrafico();
  }

  function actualizarMarcaGrafico() {
    if (!grafico) return;
    const h = estado.minutos / 60;
    grafico.data.datasets.forEach((ds) => {
      ds.pointRadius = HORAS_GRAFICO.map((x) => (Math.abs(x - h) < 0.5 ? 4 : 0));
    });
    grafico.update();
  }

  // --- Controles
  $("hora").value = estado.minutos;
  $("hora").addEventListener("input", () => {
    estado.minutos = Number($("hora").value);
    dibujar();
  });
  const mostrarPrioridad = () => {
    const v = Number($("prioridad").value);
    $("prioridad-valor").textContent = v >= 70 ? "el viento" : v <= 30 ? "el sol" : "las dos cosas";
  };
  $("prioridad").addEventListener("input", mostrarPrioridad);
  $("prioridad").addEventListener("change", () => {
    estado.prioridad = Number($("prioridad").value);
    dibujar();
    dibujarGrafico();
  });
  $("ver-sombras").addEventListener("change", () => {
    estado.verSombras = $("ver-sombras").checked;
    dibujar();
  });
  mostrarPrioridad();
  dibujarDias();
  dibujar();
  dibujarGrafico();
}

iniciar().catch((e) => {
  $("estado").innerHTML = `<span class="aviso">No se pudo cargar: ${e.message}. Probá de nuevo en unos minutos.</span>`;
  console.error(e);
});
