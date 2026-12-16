"""Configuración de mdp-sombras (solo la usan los scripts de alturas; la web no)."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parent

# --- Entorno -----------------------------------------------------------------
GEE_PROJECT = "ee-victorcasbas"      # registrado para uso no comercial (Community)

# --- Rutas ---------------------------------------------------------------------
WEB_DATA = RAIZ / "web" / "data"
SALIDA = RAIZ / "scripts" / "salida"                  # intermedios, ignorados por git
EDIFICIOS_GEOJSON = SALIDA / "edificios.geojson"      # lo genera 01_edificios_geojson.js
ALTURAS_ESTIMADAS = WEB_DATA / "alturas-estimadas.json"
REVISAR_CSV = SALIDA / "revisar.csv"                  # torres dudosas para cargar a mano

# --- Open Buildings 2.5D Temporal (Google) --------------------------------------
# Raster anual con la altura de los edificios sobre el terreno (banda building_height,
# 0–100 m, resolución efectiva ~4 m). Cubre América Latina, de 2016 a 2023.
OPEN_BUILDINGS = "GOOGLE/Research/open-buildings-temporal/v1"
ANIO = 2023               # si no está, se usa el más reciente disponible
# Altura = máx(mediana, FACTOR_P90 × percentil 90) de los píxeles de cada planta.
# Validado contra 205 alturas de OSM (dic. 2026): la mediana sola deja en ~0 torres cuya planta
# incluye una base baja (Zonda, Pampero); el p90 solo sobreestima. Error medio 7,3 m; en 30–60 m, 7,3 m
# y sesgo +1 m. Las de más de 60 m quedan cortas (unos −28 m): hay que cargarlas a mano.
FACTOR_P90 = 0.8
ESCALA_M = 1              # resolución del muestreo (el raster viene a 0,5 m)
# Piso: lo que da menos se guarda con este valor. Son casillas de balneario, toldos y
# construcciones bajas; sin esto, la página les pondría la altura por defecto (6 m). Validado:
# de 10 edificios con altura en OSM y p90 < 3 m, 8 miden 3 m.
ALTURA_MINIMA_M = 3
# Para revisar a mano: sin altura en OSM y con p90 − mediana ≥ esto (torre sobre una base baja,
# que la mediana subestima) o con estimación de 30 m o más, a menos de DISTANCIA_REVISAR_M de la arena.
DIFERENCIA_TORRE_M = 15
DISTANCIA_REVISAR_M = 400
