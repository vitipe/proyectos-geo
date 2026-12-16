# Paso a paso: Sombras y ¿A qué playa voy? antes y durante las vacaciones

Lo que tenés que hacer vos, en orden, y qué pasarme al final de cada paso para que
siga yo. Los comandos se corren desde la raíz del repo (`proyectos-geo/`), salvo
donde dice otra cosa.

## Qué cambió (resumen)

- **Sombras**
  - Usa alturas estimadas por satélite para los 939 edificios sin dato en OSM:
    `data/alturas-estimadas.json`, en verde en el mapa. Ver el paso 1.
  - El muro de la costanera da sombra cuando hay desnivel.
  - Las dos playas sin nombre tienen nombres provisorios.
- **¿A qué playa voy?**
  - Arranca en la hora actual y tiene 7 días de pronóstico.
  - Muestra UV y marea, y avisa con ráfagas fuertes.
  - El puntaje no castiga la sombra mientras quede media playa al sol, y con calor tolera más viento.
  - Cuando hay empate, lo dice y desempata por menos viento.
- **Las dos páginas** toman el desnivel y la altura por defecto de un solo lugar:
  `AJUSTES` en `mdp-sombras/web/osm-mdp.js`.

Los cambios están en la rama `docs-monitor-nodoagro`, sin commitear. Para verlos:

```
python3 armar_sitio.py && python3 -m http.server 8000 -d _site
```

y abrí http://localhost:8000/sombras/ y http://localhost:8000/playa-hoy/.

**Qué pasarme:** "dale, commiteá" (y si querés, en qué rama o si va directo a `main`
para que se publique), o lo que no te convenza.

---

## Antes de viajar

### 1. Alturas por satélite: hecho (16/12/2026)

Ya está configurado y corrido. Tu proyecto de Earth Engine es `ee-victorcasbas`
(uso no comercial, plan Community, sin facturación). La credencial quedó guardada
en esta Mac y Python con `earthengine-api` está en `~/.venvs/gee`.

Resultado (`mdp-sombras/web/data/alturas-estimadas.json`):
- Todos los edificios tienen altura estimada (3.030 desde que se amplió la zona a
  Constitución y al Faro). Ninguno usa la altura por defecto.
- 970 dan bajos y quedan en 3 m: casillas y carpas de balneario, toldos, casas.
  Antes la página les ponía 6 m y exageraba su sombra sobre la arena.
- Validado contra los 205 que tienen altura en OSM, el error medio es de 7 m (unos
  2 pisos). En las torres de 30 a 60 m, también 7 m. **Las de más de 60 m quedan
  cortas**, unos 28 m en promedio.
- La regla quedó en máx(mediana, 0,8 × percentil 90) de los píxeles de cada planta.
  Las pruebas y los números están en `mdp-sombras/config.py`.
- **83 torres para revisar a mano**, a menos de 400 m de la arena. Están en
  `/Users/vhpenas/dev/proyectos-geo/mdp-sombras/scripts/salida/revisar.csv` (se abre
  con Numbers o Excel) y vienen ordenadas de la más cercana a la arena a la más
  lejana. Tienen nombre, ubicación, la altura estimada, los pisos que sugiere el
  percentil 90 y el link a OSM. Entre otras: Zonda, Pampero, Apolo XVI, Costa Galana,
  Maral 45, Hermitage, Normandina y Antártida.

Para volver a correrlo (por ejemplo, después de regenerar el snapshot de OSM):

```
cd mdp-sombras
node scripts/01_edificios_geojson.js
~/.venvs/gee/bin/python scripts/02_alturas_open_buildings.py
```

Si algún día pide autorización de nuevo: `~/.venvs/gee/bin/earthengine authenticate`.

### 2. Mirar el mapa con las alturas nuevas (10 minutos)

1. Armá el sitio y abrí http://localhost:8000/sombras/ (comando de arriba).
2. Recorré Playa Grande y La Perla con zoom. Los edificios en **verde** tienen
   altura por satélite. Tocá 3 o 4 torres que conozcas y fijate si la altura que
   muestra el popup es razonable (pisos × 3 m, más o menos).

**Qué pasarme:**
- Las torres que viste mal: el nombre o la dirección, la altura que dice la página
  y los pisos que tiene en realidad, más o menos.

### 3. Alturas a mano de las torres que falten (1 o 2 sesiones)

Empezá por la lista `revisar.csv` del paso 1, que ya viene ordenada de la más
cercana a la arena a la más lejana. Seguí con las que hayas visto mal en el paso 2.

Ya están cargadas, con fuente de internet, 12 torres: Costa Galana, Torre del Parque,
Zonda, Pampero, Apolo XVI, Neptuno XXX, Puelche y los Maral 27, 32, 45, 46 y 52. Las fuentes están en
`mdp-sombras/datos/alturas-fuentes.csv`. En el mapa aparecen en azul.

**Más rápido que Street View:** abrí estas fichas de Roomix en tu navegador y pasame
los pisos que dice cada una. A mí el sitio me bloquea.
- Ripalda XV: las fuentes dicen 11 o 12 pisos, pero el satélite ve 16 a 20. ¿Cuántos tiene?
- Toledo, Delfi XVII, Hotel Hermitage (torre Colón) y Hotel Antártida (Luro 2156):
  no encontré datos confiables.

1. Contá los pisos con Google Street View: **todos los pisos sobre la vereda,
   incluida la planta baja**. Alcanza con los de 4 pisos o más.
2. En la página, tocá el edificio, poné los pisos y **Guardar**. Queda en azul.
3. Al terminar, tocá **Exportar alturas** y guardá el archivo como
   `mdp-sombras/web/data/alturas.json`. Si ya existe, reemplazalo: el exportado
   incluye lo anterior.
4. Ojo: lo que cargás queda guardado en el navegador **y en la dirección** donde lo
   cargaste. Lo de `localhost` no aparece en `vitipe.github.io`, y al revés. Por
   eso el paso 3 es el que importa: el archivo va al repo y se publica.

**Qué pasarme:** avisame que está `alturas.json` en su lugar y lo commiteo junto
con `alturas-estimadas.json`.

### 4. Nombres de las playas sin nombre (5 minutos, opcional)

La zona ahora va de Constitución (un poco al norte de La Perla) a las playas del
Faro (Alfar). Son 19 playas. Ocho no tienen nombre en OSM y les puse el del lugar
más cercano (`NOMBRES_PLAYA`, en `mdp-sombras/web/osm-mdp.js`):

| id de OSM | Nombre que le puse | Por qué |
|---|---|---|
| `way/314453123`, `way/314450119`, `way/314450116` | Constitución norte / Constitución / Constitución sur | Están alrededor de la rotonda de Constitución |
| `way/1338991102` | Playa Centro | Al lado de la Escalera Imperial, OSM tiene un punto "Playa Centro" |
| `way/1251478745`, `way/1251478737` | Playa Club Náutico (norte / sur) | Al lado del Club Náutico |
| `way/1332758970` | Playa La Reserva | En la Reserva Natural del Puerto |
| `way/255082701` | Balcón del Sur | Al sur de Alfar, junto a los balnearios Balcón del Sur y Bocas del Toro |

Waikiki (Punta Cantera) cae, según OSM, dentro de "Playa Faro" o en la punta sur de
"Punta Mogotes". Las playas del Faro, al sur del faro y la restinga, son "Playa Alfar".

**Qué pasarme:** los nombres que estén mal o que conozcas mejor, y si alguna no tiene
sentido como opción (por ejemplo, el Club Náutico si no es pública).

---

## En Mar del Plata

### 5. Calibrar el desnivel (unos minutos por playa, un día de sol)

El modelo no sabe cuánto más baja que la calle está la arena. Ese desnivel alarga
la sombra de los edificios y hace que el muro de la costanera dé sombra.

1. A la tarde, elegí un punto fijo que reconozcas en el mapa: una bajada, un
   balneario, el final de un espigón.
2. Anotá **la hora a la que la sombra llega a ese punto** y, si podés, sacale una
   foto que muestre dónde está el borde de la sombra.
3. Si podés, hacelo en Playa Grande, Varese y Bristol o La Perla.

**Qué pasarme**, en una tabla así (alcanza con una nota del celular):

| Fecha | Playa | Punto de referencia | Hora en que llegó la sombra | Desnivel a ojo (m) |
|---|---|---|---|---|
| 2027-01-08 | Varese | Bajada frente a … | 18:45 | ~5 |

Con eso ajusto el desnivel (en general o por playa) y lo dejo en `AJUSTES` para
las dos páginas. Si querés probar vos: en la página de sombras poné esa fecha y
hora y mové **Desnivel** hasta que la sombra llegue al punto.

### 6. Comparar la marea (la primera semana)

La marea de ¿A qué playa voy? sale de un modelo global, no de la tabla del puerto.

1. Buscá la tabla de mareas de Mar del Plata del Servicio de Hidrografía Naval
   (hidro.gov.ar, sección de tablas de marea).
2. Para 2 o 3 días, compará la hora de pleamar y bajamar con la que muestra la página.

**Qué pasarme:**

| Fecha | Pleamar SHN | Pleamar página | Bajamar SHN | Bajamar página |
|---|---|---|---|---|

Si la diferencia es siempre parecida (por ejemplo, la página atrasa 40 minutos),
le aplico una corrección fija.

### 7. Diario de playa (cada tarde, 1 minuto)

Es para calibrar el puntaje de ¿A qué playa voy?. Cada día que vayas a la playa,
anotá:

| Fecha | Hora | Playa | Puntaje de la página | Tu puntaje (1–5) | Viento (cómo lo sentiste) | ¿Había lugar al sol? | Comentario |
|---|---|---|---|---|---|---|---|
| 2027-01-08 | 17:00 | Varese | 82 | 4 | algo de viento del mar | sí | se cortó la sombra a las 19:30 |

Si un día podés, mirá también la primera opción que daba la página y si te parece
que era la mejor.

**Los días que te saque el viento**, anotá la hora en que se levantó y de dónde venía.
Con eso reviso si los modelos lo venían avisando (la fila "Modelos" y el aviso
"Ojo, a eso de las…") y ajusto cuándo salta el aviso.

**Qué pasarme:** la tabla a fin de las vacaciones, o a mitad si algo da muy distinto.
Con eso ajusto `F_TIERRA`, `VIENTO_COMODO`, `PUNTOS_POR_KMH`, `CALOR_DESDE`,
`KMH_POR_GRADO` y `SOL_SUFICIENTE` en `mdp-playa-hoy/web/app.js`.

---

## Lista corta

- [ ] Revisar los cambios y decirme si los commiteo (¿rama o `main`?)
- [x] Earth Engine configurado y alturas por satélite calculadas
- [ ] Mirar el mapa y pasarme las torres que estén mal
- [ ] Cargar pisos a mano (empezando por `revisar.csv`) y exportar `alturas.json`
- [ ] Revisar los nombres de las playas sin nombre en OSM y si alguna sale del ranking
- [ ] En MdP: tabla de desnivel, comparación de marea y diario de playa
