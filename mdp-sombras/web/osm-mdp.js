// Datos compartidos por "Sombras en la playa" y "¿A qué playa ir hoy?":
// zona, consulta a OpenStreetMap, playas, alturas cargadas a mano y utilidades de fecha.
// Las dos páginas leen el mismo snapshot (sombras/data/osm.json) y las mismas alturas.

(function (raiz) {
  // De Constitución (un poco al norte de La Perla) a las playas del Faro (Alfar).
  // Una playa entra si su centro cae en la zona; los edificios, si están a menos
  // de RADIO_EDIFICIOS_M de alguna playa (más lejos, su sombra no llega a la arena).
  const ZONA = { sur: -38.106, oeste: -57.575, norte: -37.9665, este: -57.515 };
  const CENTRO = [(ZONA.sur + ZONA.norte) / 2, (ZONA.oeste + ZONA.este) / 2];
  const RADIO_EDIFICIOS_M = 700;
  const OVERPASS = "https://overpass-api.de/api/interpreter";
  const caja = `${ZONA.sur},${ZONA.oeste},${ZONA.norte},${ZONA.este}`;
  const CONSULTA = `[out:json][timeout:120];
(
  way["natural"="beach"](${caja});
  relation["natural"="beach"](${caja});
)->.playas;
(
  .playas;
  way["building"](around.playas:${RADIO_EDIFICIOS_M});
  relation["building"](around.playas:${RADIO_EDIFICIOS_M});
  way["building:part"](around.playas:${RADIO_EDIFICIOS_M});
  way["natural"="coastline"](${caja});
);
out geom;`;
  const CLAVE_ALTURAS = "sombras-alturas";
  const CLAVE_CACHE = "sombras-osm-v3";   // cambia si cambia la consulta
  const DIAS_CACHE = 30;
  const OFFSET_AR = -3;                   // Argentina, sin horario de verano

  // Calibración compartida por las dos páginas (ver "Fase 3: calibrar" en el README de sombras).
  // desnivel: metros entre la calle y la arena; también es el alto del muro de la costanera.
  // alturaDefecto: metros para edificios sin altura en OSM, a mano ni por satélite.
  const AJUSTES = { desnivel: 0, alturaDefecto: 6 };

  // Playas sin nombre en OSM, con el nombre del lugar (balneario, calle o punto
  // de OSM más cercano). Lo mejor sería ponérselo en OSM y regenerar el snapshot.
  const NOMBRES_PLAYA = {
    "way/314453123": "Constitución norte",
    "way/314450119": "Constitución",
    "way/314450116": "Constitución sur",
    "way/1338991102": "Playa Centro",
    "way/1251478745": "Playa Club Náutico",
    "way/1251478737": "Playa Club Náutico",
    "way/1332758970": "Playa La Reserva",
    "way/255082701": "Balcón del Sur",
  };
  // Polígonos de natural=beach que no son playas (un arenero tierra adentro)
  const PLAYAS_EXCLUIDAS = new Set(["way/342996540"]);

  // Playas de la zona (por su centro), sin las excluidas y con etiqueta única:
  // si dos se llaman igual, se distinguen de norte a sur.
  function prepararPlayas(playas) {
    const centro = (ll) => ll.reduce((a, [lon, lat]) => [a[0] + lat / ll.length, a[1] + lon / ll.length], [0, 0]);
    const dentro = playas.filter((p) => {
      const [lat, lon] = centro(p.ll);
      return !PLAYAS_EXCLUIDAS.has(p.id) &&
        lat >= ZONA.sur && lat <= ZONA.norte && lon >= ZONA.oeste && lon <= ZONA.este;
    });
    dentro.forEach((p, i) => {
      p.etiqueta = p.nombre || NOMBRES_PLAYA[p.id] || `Playa ${i + 1}`;
      p.lat = centro(p.ll)[0];
    });
    const porNombre = new Map();
    dentro.forEach((p) => porNombre.set(p.etiqueta, [...(porNombre.get(p.etiqueta) || []), p]));
    for (const grupo of porNombre.values()) {
      if (grupo.length < 2) continue;
      grupo.sort((a, b) => b.lat - a.lat);
      const sufijos = grupo.length === 2 ? ["norte", "sur"] : grupo.map((_, k) => String(k + 1));
      grupo.forEach((p, k) => (p.etiqueta += ` (${sufijos[k]})`));
    }
    return dentro;
  }

  function leerLocal(clave, defecto) {
    try {
      const v = localStorage.getItem(clave);
      return v ? JSON.parse(v) : defecto;
    } catch {
      return defecto;
    }
  }

  function guardarLocal(clave, valor) {
    try {
      localStorage.setItem(clave, JSON.stringify(valor));
    } catch {
      /* sin almacenamiento disponible: se pierde al recargar */
    }
  }

  function descargar(nombre, objeto) {
    const blob = new Blob([JSON.stringify(objeto)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: nombre });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // base: carpeta donde está osm.json ("data/" desde sombras, "../sombras/data/" desde otra página)
  async function cargarOSM(base, avisar = () => {}) {
    const local = await fetch(`${base}osm.json`).catch(() => null);
    if (local && local.ok) return { osm: await local.json(), origen: "snapshot" };
    const cache = leerLocal(CLAVE_CACHE, null);
    if (cache && Date.now() - cache.fecha < DIAS_CACHE * 86400 * 1000) return { osm: cache.osm, origen: "cache" };
    avisar("Descargando edificios y playas de OpenStreetMap (puede tardar unos segundos)…");
    const r = await fetch(OVERPASS, { method: "POST", body: new URLSearchParams({ data: CONSULTA }) });
    if (!r.ok) throw new Error(`Overpass respondió ${r.status}`);
    const osm = await r.json();
    guardarLocal(CLAVE_CACHE, { fecha: Date.now(), osm });
    return { osm, origen: "overpass" };
  }

  async function leerJSON(url) {
    const r = await fetch(url).catch(() => null);
    return r && r.ok ? r.json().catch(() => ({})) : {};
  }

  // manual: pisos por id (alturas.json + correcciones de este navegador)
  // satelite: metros por id, estimados con Open Buildings 2.5D (alturas-estimadas.json)
  async function cargarAlturas(base) {
    const [archivo, satelite] = await Promise.all([
      leerJSON(`${base}alturas.json`), leerJSON(`${base}alturas-estimadas.json`),
    ]);
    return { manual: { ...archivo, ...leerLocal(CLAVE_ALTURAS, {}) }, satelite };
  }

  const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  const aMinutos = (d) => {
    const local = new Date(d.getTime() + OFFSET_AR * 3600 * 1000);
    return local.getUTCHours() * 60 + local.getUTCMinutes();
  };
  const fechaHora = (fecha, min) => new Date(`${fecha}T${hhmm(min)}:00-03:00`);
  const hoyISO = () => new Date(Date.now() + OFFSET_AR * 3600 * 1000).toISOString().slice(0, 10);
  const sumarDias = (fecha, n) => new Date(Date.parse(`${fecha}T12:00:00Z`) + n * 86400 * 1000).toISOString().slice(0, 10);

  raiz.OsmMdp = {
    ZONA, CENTRO, CONSULTA, CLAVE_ALTURAS, AJUSTES, NOMBRES_PLAYA, prepararPlayas,
    leerLocal, guardarLocal, descargar, cargarOSM, cargarAlturas,
    hhmm, aMinutos, fechaHora, hoyISO, sumarDias,
  };
})(this);
