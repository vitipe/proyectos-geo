"""Paso 2: altura de cada edificio estimada con Open Buildings 2.5D Temporal.

Lee las plantas del paso 1, toma de los píxeles de building_height dentro de
cada una el máximo entre la mediana y FACTOR_P90 × percentil 90 (ver config.py),
y escribe web/data/alturas-estimadas.json ({id: metros}). La web usa
estas alturas cuando el edificio no tiene altura en OSM ni cargada a mano.

Antes de escribir, compara con los edificios que sí tienen altura en OSM para
saber cuánto se equivoca, sobre todo en las torres.

Uso, desde mdp-sombras/ (entorno conda coastsat):
    node scripts/01_edificios_geojson.js
    python scripts/02_alturas_open_buildings.py
"""
import csv
import json
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import config  # noqa: E402
import ee  # noqa: E402


def iniciar():
    try:
        ee.Initialize(project=config.GEE_PROJECT)
    except Exception:
        ee.Authenticate()
        ee.Initialize(project=config.GEE_PROJECT)


def mosaico(zona):
    """Mosaico de building_height del año configurado (o el más reciente) sobre la zona."""
    col = ee.ImageCollection(config.OPEN_BUILDINGS).filterBounds(zona)
    epocas = col.aggregate_array("inference_time_epoch_s").distinct().sort().getInfo()
    if not epocas:
        sys.exit("Open Buildings no tiene imágenes sobre la zona: no se puede estimar alturas.")
    anios = {datetime.fromtimestamp(e, timezone.utc).year: e for e in epocas}
    print(f"Años disponibles sobre la zona: {sorted(anios)}")
    anio = config.ANIO if config.ANIO in anios else max(anios)
    if anio != config.ANIO:
        print(f"No está {config.ANIO}; uso {anio}.")
    imagen = col.filter(ee.Filter.eq("inference_time_epoch_s", anios[anio])).mosaic()
    return imagen.select("building_height"), anio


def valor(props, sufijo):
    """reduceRegions nombra las salidas según la banda; se busca por sufijo."""
    for clave, v in props.items():
        if clave.endswith(sufijo):
            return v
    return None


def validar(filas):
    pares = [(f["h_osm"], f["h_sat"]) for f in filas if f["h_osm"] and f["h_sat"] is not None]
    if not pares:
        print("No hay edificios con altura en OSM para validar.")
        return
    errores = [s - o for o, s in pares]
    print(f"\nValidación contra {len(pares)} edificios con altura en OSM:")
    print(f"  error medio absoluto: {statistics.mean(abs(e) for e in errores):.1f} m")
    print(f"  sesgo (satélite − OSM): {statistics.mean(errores):+.1f} m")
    altos = [(o, s) for o, s in pares if o >= 30]
    if altos:
        print(f"  en los de 30 m o más ({len(altos)}): sesgo {statistics.mean(s - o for o, s in altos):+.1f} m")
    print("\n  Las 15 más altas según OSM:")
    print(f"  {'OSM':>6} {'satélite':>9}  edificio")
    for f in sorted((f for f in filas if f["h_osm"]), key=lambda f: -f["h_osm"])[:15]:
        sat = "—" if f["h_sat"] is None else f"{f['h_sat']:.1f}"
        print(f"  {f['h_osm']:>6.1f} {sat:>9}  {f['nombre'] or f['id']}")


def revisar(filas):
    """Torres sin altura en OSM cuya estimación es dudosa, cerca de la arena: para cargar a mano.

    Dudosa: los píxeles de la planta no se ponen de acuerdo (p90 − mediana grande: torre sobre
    base baja o planta corrida) o da 30 m o más (las torres altas suelen quedar cortas).
    """
    dudosas = [
        f for f in filas
        if not f["h_osm"] and f["h_sat"] is not None and f["p90"] is not None
        and f["dist_playa"] <= config.DISTANCIA_REVISAR_M
        and (f["p90"] - f["p50"] >= config.DIFERENCIA_TORRE_M or f["h_sat"] >= 30)
    ]
    dudosas.sort(key=lambda f: (f["dist_playa"], -f["p90"]))
    with config.REVISAR_CSV.open("w", newline="") as archivo:
        w = csv.writer(archivo)
        w.writerow(["id", "nombre", "metros_a_la_arena", "estimada_m", "p90_m", "pisos_aprox", "lat", "lon", "osm"])
        for f in dudosas:
            lon, lat = f["centro"]
            w.writerow([f["id"], f["nombre"] or "", f["dist_playa"], round(f["h_sat"], 1), round(f["p90"], 1),
                        round(f["p90"] / 3), lat, lon, "https://www.openstreetmap.org/" + f["id"].split("#")[0]])
    print(f"\n{len(dudosas)} torres para revisar a mano (a menos de {config.DISTANCIA_REVISAR_M} m de la arena)"
          f" -> {config.REVISAR_CSV.relative_to(config.RAIZ)}")


def main():
    if not config.EDIFICIOS_GEOJSON.exists():
        sys.exit(f"Falta {config.EDIFICIOS_GEOJSON}: corré antes node scripts/01_edificios_geojson.js")
    geo = json.loads(config.EDIFICIOS_GEOJSON.read_text())
    iniciar()

    plantas = ee.FeatureCollection([
        ee.Feature(ee.Geometry.Polygon(f["geometry"]["coordinates"]), {"id": f["properties"]["id"]})
        for f in geo["features"]
    ])
    altura, anio = mosaico(plantas.geometry().bounds())
    reductor = ee.Reducer.percentile([50, 90]).combine(ee.Reducer.count(), sharedInputs=True)
    resultado = altura.reduceRegions(collection=plantas, reducer=reductor, scale=config.ESCALA_M).getInfo()

    sat, p50, p90 = {}, {}, {}   # sat: sin entrada si no hay píxeles sobre la planta
    for f in resultado["features"]:
        id_ = f["properties"]["id"]
        p50[id_], p90[id_] = valor(f["properties"], "p50"), valor(f["properties"], "p90")
        if p50[id_] is not None:
            sat[id_] = max(p50[id_], config.FACTOR_P90 * p90[id_], config.ALTURA_MINIMA_M)
    filas = [{
        **f["properties"], "h_sat": sat.get(f["properties"]["id"]),
        "p50": p50.get(f["properties"]["id"]), "p90": p90.get(f["properties"]["id"]),
    } for f in geo["features"]]
    validar(filas)
    revisar(filas)

    alturas = {id_: round(h * 2) / 2 for id_, h in sorted(sat.items())}
    config.ALTURAS_ESTIMADAS.write_text(json.dumps(alturas, separators=(",", ":")))
    bajos = sum(1 for h in sat.values() if h <= config.ALTURA_MINIMA_M)
    print(f"\n{len(alturas)} alturas estimadas ({anio}), {bajos} de ellas bajas ({config.ALTURA_MINIMA_M} m);"
          f" {len(geo['features']) - len(alturas)} edificios sin píxeles.")
    print(f"-> {config.ALTURAS_ESTIMADAS.relative_to(config.RAIZ)}")


if __name__ == "__main__":
    main()
