// Paso 1: plantas de los edificios del snapshot de OSM a GeoJSON, con el mismo id
// que usa la web (incluido el "#i" de las relaciones con varios anillos), para que
// el paso 2 pueda escribir alturas-estimadas.json con ids que la página reconozca.
//
// Uso, desde mdp-sombras/:  node scripts/01_edificios_geojson.js

const fs = require("fs");
const path = require("path");

const WEB = path.join(__dirname, "..", "web");
const SALIDA = path.join(__dirname, "salida", "edificios.geojson");
const S = require(path.join(WEB, "sombras.js"));

const osm = JSON.parse(fs.readFileSync(path.join(WEB, "data", "osm.json"), "utf8"));
const { edificios, playas } = S.parsearOSM(osm);

// Distancia de cada edificio a la arena más cercana (m), para priorizar qué revisar
const { OsmMdp } = require(path.join(WEB, "osm-mdp.js"));
const proy = S.proyeccion(OsmMdp.CENTRO[0], OsmMdp.CENTRO[1]);
const bordes = playas.map((p) => p.ll.map(proy.aXY));
function distanciaPlaya(ll) {
  let min = Infinity;
  for (const [px, py] of ll.map(proy.aXY)) {
    for (const b of bordes) {
      for (let i = 0; i < b.length - 1; i++) {
        const [ax, ay] = b[i], [bx, by] = b[i + 1];
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
        min = Math.min(min, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
      }
    }
  }
  return Math.round(min);
}

const features = edificios.map((e) => {
  const a = S.altura(e.tags, null, 0);
  return {
    type: "Feature",
    properties: {
      id: e.id, nombre: e.tags.name || null, h_osm: a.fuente === "osm" ? a.h : null,
      dist_playa: distanciaPlaya(e.ll), centro: S.centroide(e.ll).map((v) => +v.toFixed(6)),
    },
    geometry: { type: "Polygon", coordinates: [e.ll] },
  };
});

fs.mkdirSync(path.dirname(SALIDA), { recursive: true });
fs.writeFileSync(SALIDA, JSON.stringify({ type: "FeatureCollection", features }));
const conAltura = features.filter((f) => f.properties.h_osm !== null).length;
console.log(`${features.length} edificios (${conAltura} con altura en OSM) -> ${path.relative(process.cwd(), SALIDA)}`);
