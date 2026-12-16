# ¿Hasta qué hora hay sol en la playa?

Simulador de la sombra de los edificios sobre las playas de Mar del Plata, de Constitución
(un poco al norte de La Perla) a las playas del Faro (Alfar).
Elegís fecha y hora y el mapa dibuja las sombras; para cada playa calcula qué
porcentaje está en sombra y desde qué hora la mitad, o casi toda, queda sin sol.
La arena se pinta según la hora en que cada parte pierde el sol, así se ve dónde
conviene ponerse.

## Cómo funciona

1. **Datos:** edificios (`building`, `building:part`), playas (`natural=beach`)
   y línea de costa de OpenStreetMap, de Constitución a las playas del Faro. Entran los edificios a menos
   de 700 m de alguna playa: más lejos, su sombra no llega a la arena.
2. **Altura de cada edificio,** en este orden: la que cargaste vos, `height` de
   OSM, `building:levels` × 3 m, la estimada por satélite (`data/alturas-estimadas.json`,
   ver fase 2) o una altura por defecto (ajustable).
3. **Sol:** SunCalc da la altura y el azimut para la fecha, la hora y el lugar.
   El largo de la sombra es `(altura + desnivel) / tan(altura del sol)`.
4. **Sombra de cada edificio:** la envolvente convexa de la planta y la planta
   desplazada en la dirección opuesta al sol.
   **Muro de la costanera:** con desnivel, el borde de tierra de cada playa (los
   tramos del polígono que dan la espalda al mar) funciona como un muro de esa
   altura y también da sombra. Con desnivel 0 no cambia nada.
5. **Porcentaje de playa en sombra:** se reparten unos 2.500 puntos en grilla
   dentro de cada playa y se cuenta cuántos caen bajo alguna sombra. La curva de
   la tarde se calcula cada 10 minutos, desde las 14:00 hasta la puesta del sol.
6. **Sol en la arena:** con esa misma curva, cada punto guarda desde qué hora queda
   en sombra hasta la puesta. La grilla se pinta como imagen; la escala cubre las
   2 horas antes de la puesta, que es cuando la mayor parte de la arena pierde el sol.
7. **Edificios que importan:** al cargar, se prueba cada edificio con la altura que
   se sabe de él (OSM, a mano o satélite) o 10 pisos, lo que sea mayor, tres tardes
   de verano (21/12, 20/1 y 28/2) con el sol a 15° o más.
   Si su sombra llega a la arena, vale la pena cargar su altura: queda en ámbar.
   Los demás sin dato quedan casi transparentes.

Todo corre en el navegador. El único preprocesamiento, opcional, es la estimación
de alturas por satélite (fase 2).

## Usarlo

Desde la raíz de `proyectos-geo`:

```
python armar_sitio.py && python -m http.server 8000 -d _site
```

Abrí http://localhost:8000/sombras/. Lee el snapshot de `web/data/osm.json`; si
falta, descarga los datos de OpenStreetMap con Overpass (unos segundos) y los
guarda en el navegador por 30 días.

Publicado en https://vitipe.github.io/proyectos-geo/sombras/.

## Plan

### Fase 1: datos reales (hecha en octubre de 2026)

`web/data/osm.json` es un snapshot de OpenStreetMap con 3.030 edificios, 19 playas
y la línea de costa (diciembre de 2026, con la zona ampliada a Constitución y al Faro). Con él la página carga al instante y no depende de Overpass.

Para actualizarlo (por ejemplo, después de subir alturas a OSM), desde la raíz del repo:

```
node -p 'require("./mdp-sombras/web/osm-mdp.js").OsmMdp.CONSULTA' \
  | curl -s -f -A "proyectos-geo (github.com/vitipe/proyectos-geo)" --data-urlencode data@- \
      https://overpass-api.de/api/interpreter \
  | python3 -c 'import json,sys; json.dump(json.load(sys.stdin), sys.stdout, separators=(",",":"), ensure_ascii=False)' \
  > mdp-sombras/web/data/osm.json
```

Overpass rechaza el User-Agent por defecto de curl (responde 406), por eso va el `-A`.
También sirve el botón **Guardar datos OSM**, que aparece cuando la página no encuentra el snapshot.

Pendiente: ocho playas no tienen nombre en OSM. En `NOMBRES_PLAYA` (`web/osm-mdp.js`)
llevan el del lugar más cercano (Constitución, Playa Centro, Club Náutico, La Reserva,
Balcón del Sur). Lo mejor es ponerles nombre en OSM y regenerar el snapshot.
`PLAYAS_EXCLUIDAS` saca polígonos de `natural=beach` que no son playas.

### Fase 2: alturas de los edificios que importan

Las sombras sobre la playa las proyectan sobre todo las torres de las primeras
cuadras. Los edificios en ámbar no tienen altura en OSM y su sombra podría
llegar a la arena (ver "Edificios que importan"). El panel muestra cuántos faltan:
en octubre de 2026 eran 338 de 366.

En el snapshot de octubre de 2026, de los edificios a menos de 250 m de cada
playa tenían altura: Playa Grande 0 de 108, La Perla 11 de 156, Bristol 45 de 131,
Varese 75 de 149 y Las Toscas 64 de 161. Conviene empezar por Playa Grande y La Perla.

**Primero, estimación por satélite** (Google Open Buildings 2.5D Temporal, en
Earth Engine; hecha en diciembre de 2026). Desde `mdp-sombras/`, con un Python que
tenga `earthengine-api` (en la Mac de Victor, `~/.venvs/gee`) y `GEE_PROJECT` en `config.py`:

```
node scripts/01_edificios_geojson.js          # plantas con los mismos ids que la web
python scripts/02_alturas_open_buildings.py   # -> web/data/alturas-estimadas.json
```

Para cada planta se toma máx(mediana, 0,8 × p90) de `building_height`. La mediana
sola deja en ~0 las torres cuya planta incluye una base baja, y el p90 solo
sobreestima. El paso 2 valida contra los edificios con altura en OSM: en diciembre
de 2026, el error medio era de 7,3 m (7,3 m en 30–60 m) y las de más de 60 m quedaban
unos 28 m cortas. También escribe `scripts/salida/revisar.csv` con las torres dudosas
a menos de 400 m de la arena, para cargarlas a mano. Lo que el satélite ve bajo
(casillas de balneario, toldos) se guarda como 3 m en vez de quedar con la altura
por defecto. En el mapa, las alturas estimadas se ven en verde.

**Después, a mano** las torres de `revisar.csv`. En diciembre de 2026 se cargaron
12 con datos de internet (SkyscraperPage, Roomix y listados de SkyscraperCity):
Costa Galana, Torre del Parque, Zonda, Pampero, Apolo XVI, Neptuno XXX, Puelche
y los Maral 27, 32, 45, 46 y 52.
Las fuentes están en `datos/alturas-fuentes.csv`.
Para el resto:

1. Tocá cada edificio en ámbar de las primeras dos o tres cuadras y cargá sus
   pisos. Podés contarlos con Street View o en persona. Alcanza con los de 4 pisos
   o más: los bajos andan bien con la altura por defecto (6 m).
2. Tocá **Exportar alturas** y guardá el archivo como `mdp-sombras/web/data/alturas.json`.
   Así quedan en el repo y en el sitio publicado, no solo en tu navegador. Las
   correcciones del navegador son por sitio: lo que cargues en localhost no
   aparece en vitipe.github.io, y al revés.
3. Opcional y recomendable: subí esos `building:levels` a OpenStreetMap. Mejora
   el mapa para todos y en el próximo snapshot ya vienen incluidos.

### Fase 3: calibrar en la playa (enero)

El modelo supone el terreno plano, pero la arena está más baja que la calle.

1. Un día de sol, anotá la hora a la que la sombra llega a un punto fijo que
   reconozcas (una bajada, un balneario, un espigón).
2. En la página, poné esa fecha y hora y mové **Desnivel** hasta que la sombra
   llegue al mismo punto. Fijate también la sombra del muro de la costanera.
3. Repetí en las tres playas. Si el valor cambia mucho entre playas, conviene
   hacer el desnivel por playa (ver ideas).
4. Pasá el valor a `AJUSTES.desnivel` en `web/osm-mdp.js` (y `alturaDefecto`, si
   lo cambiaste): de ahí lo toman las dos páginas, también `/playa-hoy/`.

### Fase 4: publicar

Cada push a `main` lo publica en https://vitipe.github.io/proyectos-geo/sombras/.
Si sumás alturas, commiteá `data/alturas.json` y se actualiza solo. Desde el
celular sirve para decidir a qué playa ir después del trabajo.

## Archivos

| Archivo | Qué es |
|---|---|
| `web/osm-mdp.js` | Zona, consulta a Overpass, carga del snapshot y de las alturas. Compartido con `/playa-hoy/` |
| `web/sombras.js` | Geometría: parseo de OSM, alturas, sol, sombras, muestreo, orientación de playas y viento. Sin Leaflet, se puede probar con Node. Compartido con `/playa-hoy/` |
| `web/app.js` | Mapa, controles, curva de la tarde, edición de alturas |
| `web/data/osm.json` | Snapshot de OSM (fase 1; ver el comando para regenerarlo) |
| `web/data/alturas.json` | Alturas cargadas a mano (fase 2): pisos, o `{"m": metros}` si hay una fuente con la altura real |
| `datos/alturas-fuentes.csv` | De dónde sale cada altura de `alturas.json` tomada de internet |
| `web/data/alturas-estimadas.json` | Metros por edificio estimados por satélite (fase 2, paso 2) |
| `config.py` | Proyecto de Earth Engine y parámetros de la estimación por satélite |
| `scripts/01_edificios_geojson.js` | Plantas de los edificios a GeoJSON, con los ids de la web |
| `scripts/02_alturas_open_buildings.py` | Alturas con Open Buildings 2.5D y validación contra OSM |

## Limitaciones

- **Alturas.** El resultado es tan bueno como las alturas. Con pisos × 3 m se
  subestiman las plantas bajas altas y los remates.
- **Plantas no convexas.** Un edificio en L o en U proyecta una sombra un poco
  más grande de lo real. En la escala de la playa casi no cambia el resultado.
- **Terreno plano** salvo por el desnivel general y el muro de la costanera, que
  se calibran a mano. El borde de tierra sale del polígono de playa de OSM, que no
  siempre coincide con el muro real.
- **Alturas por satélite:** son de 2023 y tienen resolución de unos 4 m; las torres
  posteriores no están y las más altas pueden quedar cortas.
- **Sin árboles, toldos ni carpas de balneario.** Es la sombra de los edificios.

## Ideas para seguir

- Desnivel por playa en lugar de uno general.
- Sumar Punta Mogotes ampliando la zona.
- Modo "verano completo": un mapa de calor con las horas de sol de cada punto
  de la playa entre diciembre y febrero.
