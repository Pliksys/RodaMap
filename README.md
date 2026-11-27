# MapRide (repo RodaMap)

App móvil de entrenamiento indoor para rodillo inteligente: el ciclista avanza sobre
una ruta real en un mapa satélite, con potencia, velocidad virtual (modelo físico),
pulso, perfil de altimetría y —más adelante— entrenos estructurados y sincronización
con Garmin. Uso personal, no comercial. Android e iOS, en horizontal (tablet y móvil).

- Arquitectura, decisiones y roadmap: [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md)
- Instalar en Android (APK) e iPhone (TestFlight): [`docs/INSTALACION.md`](docs/INSTALACION.md)

## Estado

| Fase | Contenido | Estado |
|---|---|---|
| 0 | Monorepo, CI, tests | ✅ |
| 1 | GPX + simulador + mapa 2D con velocidad virtual + overlay + perfil | ✅ (pendiente de prueba en dispositivo) |
| 2 | Rodillo real BLE (FTMS: lectura, ERG, simulación) y pulsómetro | ✅ (pendiente de prueba con el D500) |
| 3 | Navegación nueva, entrenos estructurados, sesión automática, .fit, planes (6 partes) | ✅ (6 partes) |
| 4 | Sincronización con Garmin Connect (backend FastAPI) | ⏳ |
| 5 | Modo libre con giros (OSM) y mandos Zwift | ⏳ |
| 6 | 3D (prueba con Three.js en marcha) e integración con Strava | 🧪 |

### Fase 3 — parte 6: planes, forma y récords

- **Planes** de 4–6 semanas con calendario, estado de cada sesión y entreno del día.
- **Curva de forma** (CTL 42 días, ATL 7 días, TSB) y **récords de potencia**
  (5″, 1′, 5′, 20′, 60′) con aviso al batirlos.

### Fase 3 — parte 5: .fit, importación y ruta desde casa

- **Exportar .fit** de cada actividad (SDK oficial de Garmin): ciclismo virtual con
  potencia, cadencia, pulso, velocidad, distancia, altitud, GPS virtual (no en entrenos
  sin mapa), un *lap* por vuelta y totales con NP, IF y TSS. Se comparte con la hoja del
  sistema (Garmin Connect, Strava, TrainingPeaks, Archivos…).
- **Importar rutas** en **GPX, TCX y FIT** (recorridos o actividades con GPS).
- **Ruta desde mi ubicación**: circuito de 10–60 km que empieza y acaba en casa,
  generado con BRouter (round trip, con calibración de distancia) y botón *Otra ruta*.

### Fase 3 — parte 4: sesión

- Antes de empezar: **Hasta el final** (termina en meta) o **Circuito** (vuelve al inicio
  y sigue hasta pulsar Terminar, contando vueltas).
- Con rodillo real: **arranque automático** al pedalear, **pausa automática** (velocidad
  0 o 10 s sin potencia, configurable) y **reanudación automática** al volver a pedalear.
- **Pantalla de resumen** en pausa: tiempo, distancia, desnivel, velocidad media,
  potencia media/normalizada/máx., kJ/kcal, pulso, cadencia y vueltas; *Seguir* / *Terminar*.
- **Ciclista animado** en el mapa que pedalea a tu cadencia (color del maillot en Ajustes).

### Fase 3 — parte 3: biblioteca, tests, buscador y editor

- **Biblioteca MapRide** con 22 entrenos en % de FTP por tipo: Recuperación, Z2, Tempo,
  Sweet Spot, Umbral, VO2max, Anaeróbico y Sprints.
- **Tests de FTP**: rampa (75 % del mejor minuto) y 20′ (95 % de la mejor media de 20′);
  al guardar se propone actualizar el FTP.
- **Buscador** por texto (sin tildes), tipo y duración.
- **Editor de entrenos** por bloques (calentamiento, constante, series, rampa, libre,
  vuelta a la calma) en % de FTP o vatios, con gráfica y TSS/IF en vivo; duplicar y
  editar cualquier entreno.

### Fase 3 — parte 2: entrenos estructurados

- **Importar** entrenos `.zwo` (Zwift), `.erg`, `.mrc` y `.fit` (TrainingPeaks/Garmin;
  con repeticiones y potencia en % de FTP o vatios) desde *Entrena*.
- **Mis entrenamientos** y ficha de cada entreno: gráfica por zonas, duración, TSS, IF,
  potencia media y lista de bloques.
- **Rodar un entreno**: *sin mapa* (gráfica a pantalla completa) o *en una ruta* (la ruta
  se repite en circuito hasta acabar el entreno). El rodillo va en **ERG** con el objetivo
  de cada bloque (en bloques libres, modo pendiente); el bloque sólo avanza mientras se
  rueda. Panel con bloque, objetivo, tiempo del bloque y total, siguiente objetivo,
  **±5 % de intensidad** y **saltar bloque**; gráfica con la potencia real superpuesta.
- Al terminar el entreno: guardar, seguir rodando o descartar.

### Fase 3 — parte 1: navegación

- Barra lateral con cuatro pestañas: **Inicio**, **Rutas**, **Entrena** y **Perfil**.
- **Inicio**: saludo con FTP y W/kg, estado de rodillo/pulso, ruta del día (prioriza
  favoritas), accesos rápidos, resumen de la semana (tiempo, km, desnivel, kJ, TSS,
  barras por día y racha), rutas destacadas y últimas actividades.
- **Rutas**: buscador, categorías (incluidas ★ Favoritas), filtro por distancia y
  tarjetas con perfil coloreado, distancia, desnivel, pendiente máxima y tiempo estimado.
- **Entrena**: estructura de las secciones (se activan en las siguientes partes).
- **Perfil**: datos del ciclista, dispositivos e historial.

### Qué hace la fase 2

- **Dispositivos** (botón en la biblioteca): buscar y emparejar el rodillo y el
  pulsómetro; se recuerdan y se reconectan solos (también si se caen durante la sesión).
- **Rodillo FTMS** (Van Rysel D500 y cualquier rodillo actual): potencia y cadencia,
  **modo pendiente** (la resistencia sigue la ruta, con dificultad configurable y opción
  de ignorar las bajadas) y **modo ERG** (vatios fijos, ±5/±25 W desde la pantalla).
  Botones de prueba (ERG 100/200 W, pendiente 0/6 %) en *Dispositivos*.
- **Potenciómetro** (Cycling Power) como fuente de sólo lectura, con cadencia por biela.
- **Pulsómetro** estándar (COROS, Garmin HRM 600…).
- Sin rodillo emparejado/conectado, todo sigue funcionando con el simulador.
- Potencia en pantalla promediada a 3 s (opcional); la física usa la instantánea.

### Qué hace la fase 1

- **Biblioteca de rutas** con filtros (puertos, Valencia/Alicante, circuitos, triatlón,
  importadas) y 9 rutas precargadas: Alpe d'Huez, Mont Ventoux (Bédoin), Tourmalet (Luz),
  Coll de Rates (Parcent), Pinedo–El Saler–El Palmar y los circuitos Ricardo Tormo
  (Cheste), Barcelona-Catalunya (Montmeló), MotorLand Aragón y Jarama.
- **Importar GPX** desde el selector de archivos (tracks o rutas, con o sin elevación).
- **Detalle de ruta**: mapa, perfil coloreado por pendiente y tiempo estimado al 75 % del FTP.
- **Pantalla de pedaleo** en horizontal: mapa a pantalla completa con cámara que sigue
  y rota con la ruta (inclinada), overlay con potencia, velocidad, cadencia, pulso,
  tiempo, distancia, desnivel acumulado y pendiente; perfil de altimetría con la
  posición; pausa automática al salir de la app; pantalla siempre encendida.
- **Simulador** de rodillo y pulsómetro: potencia manual (±10/±50 W) o series;
  la cadencia baja en las rampas y el pulso sigue al esfuerzo.
- **Velocidad virtual** con modelo físico integrado en el tiempo (inercia): peso
  ciclista+bici, CdA, Crr, eficiencia de transmisión y densidad del aire por altitud
  y temperatura (o fija). Todo configurable en Ajustes.
- **Actividades**: al terminar se guarda el resumen y las muestras a 1 Hz (base
  del .fit de la fase 3).

## Estructura

```
apps/mobile/        App Expo (React Native + TypeScript, expo-router)
  src/app/          Pantallas (biblioteca, ruta, pedaleo, actividades, ajustes)
  src/features/     Pantalla de pedaleo: sesión (bucle 10 Hz), overlay, simulador
  src/map/          Contrato RideMap + implementación MapLibre (desacoplado para 3D)
  src/ble/          Bluetooth LE (react-native-ble-manager): conexión, rodillo, pulsómetro
  src/db/           SQLite: migraciones, rutas, actividades, ajustes, semilla
  assets/routes/    catalog.json + GPX de las rutas precargadas
packages/core/      Lógica pura TS (sin React Native), con tests
  src/physics/      Modelo físico (velocidad virtual)
  src/route/        Procesado de rutas: remuestreo, suavizado, pendiente, posición
  src/parsers/      GPX (TCX/FIT y entrenos en la fase 3)
  src/ride/         RideEngine: tiempo, distancia, desnivel, medias, grabación 1 Hz
  src/devices/      Contratos de dispositivos, simuladores y protocolos BLE (FTMS, CPS, HRS)
  src/control/      Control de resistencia del rodillo (frecuencia, dificultad, ERG)
packages/scene3d/   Escena 3D (Three.js) que corre en una vista web de la app: relieve real
                    (teselas Terrarium), carretera, vegetación, ciclista con pedaleo.
                    `pnpm --filter @mapride/scene3d build` genera apps/mobile/assets/scene3d/
tools/              build-routes.ts: genera rutas precargadas (BRouter + OSM + SRTM)
                    y circuitos desde las vías highway=raceway de OSM + DEM Terrarium
docs/               Arquitectura e instalación
```

## Desarrollo

Requisitos: Node 22 y pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm test          # tests de core (física, rutas, GPX, motor, simuladores, BLE, control) y tools
pnpm typecheck     # core, tools y app
```

App: ver [`docs/INSTALACION.md`](docs/INSTALACION.md) (Expo Go no sirve; hace falta
un *development build* o el APK).

### Prueba 3D

En la ficha de una ruta, **🧪 Prueba 3D (beta)** abre la escena 3D con el relieve real
de la ruta, un recorrido automático (potencia y velocidad ×1–×8 ajustables), tres
cámaras y un contador de fps con tres niveles de calidad. Sirve para medir si el móvil
la mueve con soltura antes de llevarla a la pantalla de rodar.

La escena vive en `packages/scene3d` y se compila a un único HTML:

```bash
pnpm --filter @mapride/scene3d build      # → apps/mobile/assets/scene3d/
# probarla en un navegador con el Alpe d'Huez (otra ruta, calidad y punto de salida opcionales):
npx tsx packages/scene3d/dev-harness.ts apps/mobile/assets/scene3d alpe-dhuez media 7400
```

El `scene.html` generado se guarda en el repositorio: si cambias `packages/scene3d/src`,
vuelve a compilar antes de hacer el commit.

### Rutas precargadas

Edita `apps/mobile/assets/routes/catalog.json` y ejecuta:

```bash
pnpm build:routes            # genera los GPX que falten (BRouter) y el JSON de la app
pnpm build:routes --refresh  # regenera también los GPX de BRouter
```

Los circuitos (`osmCircuit` en el catálogo) se reconstruyen desde OpenStreetMap: se
unen los tramos `highway=raceway`, se elige la vuelta más parecida a la longitud oficial,
se orienta en el sentido de carrera, empieza a la altura del pit lane y se le añade la
altitud de las teselas Terrarium. Si Overpass está saturado, se puede usar una respuesta
guardada: `OSM_RACEWAYS_FILE=raceways.json pnpm build:routes --refresh`.

Para usar un GPX real (de Strava/Garmin), cópialo a `apps/mobile/assets/routes/` con
el nombre indicado en `gpx` (o añade una entrada nueva sin `waypoints`) y vuelve a
ejecutar el script. La app actualiza su biblioteca al detectar el cambio.

### Configuración y secretos

- `apps/mobile/.env` (no versionado, plantilla en `.env.example`):
  `EXPO_PUBLIC_MAPTILER_KEY` para el mapa satélite. También configurable en la app.
- Nunca se suben claves al repositorio (`.env` está en `.gitignore`).

## Créditos de datos

Mapas © OpenStreetMap contributors, OpenFreeMap, MapTiler. Rutas precargadas
generadas con BRouter sobre datos OSM (ODbL) con elevación SRTM; circuitos a partir de
OSM con elevación de las teselas Terrarium (AWS Open Data). Escena 3D: texturas y cielo
de Poly Haven (CC0), ver `packages/scene3d/assets/CREDITS.md`.
