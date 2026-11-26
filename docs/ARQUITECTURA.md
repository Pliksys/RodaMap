# MapRide — Propuesta de arquitectura, stack y roadmap

> Estado: **aprobada**. Fase 0 + 1 implementadas (ver README). Las decisiones
> tomadas tras las respuestas del usuario están en la sección 0.

## 0. Decisiones confirmadas (respuestas del usuario)

| Tema | Decisión |
|---|---|
| Plataforma inicial | **Android primero**, tablet y móvil, **siempre en horizontal**. iOS más adelante. |
| Rodillo | **Van Rysel D500** (Decathlon): FTMS por Bluetooth (y ANT+ FE-C, que no usamos). Se verificará en fase 2 con nRF Connect. FE-C sobre BLE queda **fuera** salvo necesidad. |
| Pulsómetros | **COROS** (brazalete) y **Garmin HRM 600**: ambos emiten Heart Rate Service estándar por BLE. |
| Mandos | **Zwift Click/Play** (los que venían con el rodillo) → fase 5. Sterzo descartado por ahora. |
| Backend | PC de casa (Docker Compose) al principio; después a la infraestructura de casa en **Kubernetes con Argo CD** (se dejarán manifiestos/Helm en fase 4). |
| Mapa | **Satélite desde el principio**: MapTiler "hybrid" (plan gratuito con clave). Sin clave cae a calles de OpenFreeMap. |
| Usuarios | Cada persona con su móvil y su perfil (un perfil por dispositivo). Cada uno sincroniza con su propia cuenta de Garmin. |
| Rutas precargadas | Generadas con BRouter sobre OSM + elevación SRTM mediante `tools/build-routes.ts`; el usuario las irá sustituyendo por GPX reales. |
| Stack | React Native + Expo confirmado. |

Ajustes de implementación respecto a la propuesta original (fase 1):
- Gráficas con `react-native-svg` (suficiente para perfil y entreno); Skia sólo si hace falta rendimiento.
- SQLite con migraciones SQL propias por `PRAGMA user_version` (sin Drizzle: menos dependencias).
- pnpm con `nodeLinker: hoisted` (recomendado por Expo para librerías nativas en monorepo).
- MapLibre React Native v11 (API `Map`/`Camera`/`GeoJSONSource`/`Layer`).

---

## 1. Visión general

```
┌──────────────────────────── Móvil (iOS / Android) ─────────────────────────────┐
│                                                                                │
│  UI (React Native)                                                             │
│  ├─ Pantalla de pedaleo: MapAdapter + overlay + perfil + gráfica de entreno    │
│  ├─ Biblioteca (rutas, entrenos, actividades) · Ajustes · Dispositivos          │
│                     ▲ snapshots a ~10 Hz                                       │
│  RideEngine (TS puro, @mapride/core)                                           │
│  ├─ Reloj de sesión (tick 10 Hz)                                               │
│  ├─ Modelo físico → velocidad virtual → distancia → posición en la ruta        │
│  ├─ WorkoutEngine (bloques, objetivo ERG)                                      │
│  ├─ Controlador de resistencia (ERG / simulación de pendiente)                 │
│  └─ Recorder (muestras 1 Hz) → FIT encoder                                     │
│                     ▲ eventos de sensor           │ comandos                   │
│  Capa de dispositivos (interfaces)                ▼                            │
│  ├─ Trainer: FTMS │ FE-C sobre BLE │ Simulador                                 │
│  ├─ HeartRate: HRS 0x180D │ Simulador                                          │
│  └─ Controller: botones en pantalla │ Zwift Click/Play │ Sterzo │ teclas       │
│                                                                                │
│  Persistencia: SQLite (rutas, entrenos, actividades, ajustes) + ficheros       │
└────────────────────────────────────────┬───────────────────────────────────────┘
                                         │ HTTPS (solo cuando hace falta)
                              ┌──────────▼──────────┐
                              │ Backend FastAPI     │  (PC de casa / NAS / RPi / VPS)
                              │ ├─ /sync/garmin     │  ← módulo aislado garminconnect
                              │ └─ /strava (fase 6) │
                              └─────────────────────┘
```

Principios:

1. **Todo el núcleo funciona offline en el móvil.** El backend sólo se usa para
   integraciones que requieren secretos o librerías Python (Garmin, Strava OAuth).
2. **La lógica crítica es TypeScript puro sin dependencias de React Native**
   (paquete `@mapride/core`): física, parsers, motor de entrenos, codificación
   de protocolos BLE, generación FIT. Se testea en Node con Vitest, sin móvil.
3. **Todo hardware tiene interfaz + simulador.** El `RideEngine` no sabe si la
   potencia viene de un KICKR o de un simulador.
4. **El mapa es un adaptador intercambiable** (`MapAdapter`): 2D hoy, 3D /
   Street View mañana sin tocar el motor.

---

## 2. Elección de stack móvil: **React Native (Expo, development builds) + TypeScript**

Los dos candidatos serios son React Native y Flutter. Ambos pueden hacer esta app;
la decisión se inclina por RN por estos motivos concretos:

| Criterio | React Native / Expo | Flutter | Comentario |
|---|---|---|---|
| BLE (scan, notify, **indicate**, write-with-response — necesario para el Control Point FTMS) | `react-native-ble-plx` — maduro, soporta todo lo necesario | `flutter_blue_plus` — también muy maduro | Empate técnico. Ambos válidos para FTMS. |
| Mapas vectoriales con cámara rotando | `@maplibre/maplibre-react-native` (oficial MapLibre) o `@rnmapbox/maps` | `maplibre_gl` / `mapbox_maps_flutter` | Empate; RN tiene además WebView + CesiumJS como vía rápida a 3D Tiles. |
| **Generación/lectura de .fit** | **SDK oficial de Garmin en JavaScript** (`@garmin/fitsdk`, Decoder + Encoder) | Sólo paquetes comunitarios (`fit_tool`) | **Ventaja clara RN**: el FIT es crítico para Garmin Connect y el SDK oficial reduce riesgo. |
| Gráficas a 60 fps (perfil, entreno) | `react-native-skia` | Nativo (Impeller) | Flutter algo mejor de serie; Skia en RN es suficiente. |
| Rendimiento del bucle de simulación | 10 Hz en JS: trivial | trivial | El cuello de botella es el mapa (nativo en ambos). |
| Instalar en iPhone sin Mac | EAS Build compila iOS en la nube | Necesita Mac (o CI macOS) | Ventaja RN/Expo si no tienes Mac. |
| Lógica compartida con herramientas (scripts de rutas, tests) | Mismo TS en Node | Dart | Ventaja RN. |

**Decisión:** Expo SDK actual con *development builds* (no Expo Go, porque BLE y
MapLibre son módulos nativos), `expo-router` para navegación, `zustand` para
estado de UI, `expo-sqlite` + `drizzle-orm` para persistencia, `react-native-skia`
para gráficas, `expo-keep-awake` para que no se apague la pantalla.

> Nota: si prefieres Flutter por gusto personal, la arquitectura de este
> documento se traslada 1:1; perderíamos el SDK FIT oficial.

### Monorepo

`pnpm` workspaces: `apps/mobile`, `packages/core`, `backend` (Python, fuera de pnpm),
`tools`.

---

## 3. Backend: **Python + FastAPI** (se mantiene tu preferencia)

Justificación: la librería `garminconnect` (y su dependencia de autenticación)
es Python; no hay equivalente igual de mantenido en Node. El backend es pequeño:

- `POST /sync/garmin/activities` — recibe un `.fit`, lo sube a Garmin Connect.
- `POST /sync/garmin/login` — login inicial (soporta MFA), guarda tokens OAuth en disco
  del servidor (nunca en el móvil, nunca en el repo).
- `GET /health`.
- Fase 6: OAuth de Strava (el *client secret* debe vivir en servidor).

Diseño del módulo aislado:

```python
class ActivitySyncProvider(Protocol):
    name: str
    def is_authenticated(self) -> bool: ...
    def upload_fit(self, data: bytes, filename: str) -> SyncResult: ...

# integrations/garmin/garminconnect_provider.py  ← única dependencia de garminconnect
# integrations/intervals_icu/...                  ← alternativa con API oficial (opcional)
```

Si `garminconnect` deja de funcionar, se sustituye el proveedor sin tocar la app.
Plan B siempre disponible en la app: **exportar el .fit con la hoja de compartir**
del sistema (subida manual a connect.garmin.com → "Importar datos").

Despliegue: Docker Compose en tu PC/NAS/Raspberry Pi o un VPS barato. Acceso desde
el móvil por LAN o por **Tailscale** (gratuito para uso personal, evita abrir puertos).
Autenticación app↔backend: API key compartida en `.env` (suficiente para uso personal).
Gestión de dependencias con `uv`, tests con `pytest`.

---

## 4. Mapas: plataforma, costes y límites

### Recomendación para fases 1–5: **MapLibre Native + teselas vectoriales OSM**

| Pieza | Opción elegida | Coste | Límites |
|---|---|---|---|
| Motor de render | MapLibre Native (open source, BSD) | 0 € | Ninguno; sin API key. |
| Teselas base | **OpenFreeMap** (vectoriales OSM, sin clave) | 0 € | Servicio comunitario sin SLA. Si cae, se cambia la URL del estilo. |
| Alternativa base / satélite | MapTiler Cloud (plan gratuito) | 0 € hasta el cupo mensual del plan free; uso no comercial | Requiere clave en `.env`. Verificar cupo vigente al activarlo. |
| Elevación (DEM) | **Terrain Tiles de AWS (formato Terrarium)**, open data | 0 € | Resolución ~30 m en Europa; decodificación en el móvil. |
| Red viaria (modo libre) | **Overpass API** (OSM) | 0 € | Uso razonable (≈10 000 consultas/día por IP en la instancia pública). Cacheamos en SQLite. |

Coste total previsto para uso personal: **0 €**.

### Opciones a evaluar en fase 6 (3D / Street View)

| Opción | Coste | Notas |
|---|---|---|
| Mapbox Maps SDK v11 (terreno 3D, edificios, estilo Standard) | Gratis hasta 25 000 usuarios activos mensuales en móvil | Requiere token; licencia propietaria. `@rnmapbox/maps` encaja en el mismo `MapAdapter`. Es el salto 3D más barato. |
| MapLibre + terreno 3D (`raster-dem`) | 0 € | Relieve 3D sin edificios fotorrealistas; puede bastar. |
| Google Photorealistic 3D Tiles (Map Tiles API) | Cupo gratuito mensual y luego pago por sesión | Render vía CesiumJS en WebView (o SDK 3D nativo de Google si está disponible para RN). Cobertura muy buena en ciudades, irregular en puertos de montaña. |
| Google Street View | Según SKU; el SDK nativo móvil tiene condiciones distintas al web | Las imágenes son discretas (cada ~10 m) → efecto "diapositivas"; útil como vista secundaria, no como vista principal. |

Precios y cupos de terceros cambian a menudo: **se revisan antes de cada fase**
y se documentan en `docs/MAPAS.md`.

### Contrato `MapAdapter`

```ts
interface MapAdapter {
  setRoute(geometry: LineString, opts?: RouteStyle): void;
  setCamera(cam: { center: LatLng; bearing: number; pitch: number; zoom: number }, durationMs: number): void;
  setAheadPreview?(branches: Branch[]): void; // modo libre: flechas en cruces
  capabilities: { is3D: boolean; supportsPitch: boolean; streetLevel: boolean };
}
```

El marcador del ciclista es una vista RN fija en pantalla (no una anotación del mapa):
la cámara se centra en el ciclista con un desplazamiento hacia abajo y rota con el
rumbo suavizado. Así el comportamiento es idéntico en cualquier implementación.

---

## 5. Dispositivos BLE: protocolos y viabilidad

### Rodillo

| Protocolo | Viabilidad | Detalles |
|---|---|---|
| **FTMS** (servicio `0x1826`) | ✅ Prioridad 1 | Lectura: *Indoor Bike Data* `0x2AD2` (potencia, cadencia, velocidad). Control: *Control Point* `0x2AD9` (write + indicate): `Request Control 0x00`, `Start 0x07`, **`Set Target Power 0x05`** (ERG), **`Set Indoor Bike Simulation Parameters 0x11`** (pendiente, Crr, Cw, viento). Rango soportado: `0x2AD8`. Lo implementan casi todos los rodillos actuales (Wahoo, Tacx, Elite, Saris, JetBlack, Van Rysel…). |
| **FE-C sobre BLE** (Tacx) | ✅ Viable, prioridad 2 | Servicio tipo UART `6E40FEC1-…`; se envían mensajes ANT+ FE-C (página 49 *target power*, página 51 *track resistance*/pendiente). Útil para Tacx anteriores a su firmware FTMS. |
| Cycling Power `0x1818` / CSC `0x1816` | ✅ sólo lectura | Fallback para rodillos "tontos" o medidores de potencia. |
| Protocolo propietario Wahoo (característica dentro de `0x1818`) | ⚠️ sólo si lo necesitas | KICKR antiguos sin FTMS. |

Detalles importantes de control:
- **Simulación**: enviar pendiente a máx. ~1–2 Hz y sólo si cambia (los rodillos
  penalizan el spam). Factor de dificultad configurable (p. ej. 50 % como Zwift) y
  opción de no aplicar bajadas.
- **ERG**: objetivo al cambiar de bloque; en rampas, cada 1 s.
- Muchos rodillos aceptan **un único cliente de control**: cerrar Zwift/Garmin Edge
  conectados al rodillo.

### Pulsómetro

Heart Rate Service `0x180D` / `0x2A37` — ✅ estándar, trivial.

### Mandos de dirección / acciones

| Mando | Viabilidad | Riesgo |
|---|---|---|
| **Botones en pantalla** | ✅ Siempre presentes | — |
| Teclado BT / mando multimedia | ✅ Android (eventos de tecla). ⚠️ iOS: los dispositivos HID los captura el sistema; sólo teclado físico vía eventos de teclado. | Bajo |
| **Zwift Click / Play / Ride** | ⚠️ Viable con protocolo documentado por la comunidad (ingeniería inversa: handshake "RideOn" y, según firmware, cifrado). Existen proyectos open source que lo implementan. | Medio: Zwift puede cambiar firmware. |
| **Elite Sterzo Smart** | ⚠️ Viable: servicio BLE propio con ángulo de giro por notificación tras un *challenge-response* documentado por la comunidad. | Medio |

Se implementa una interfaz `Controller` que emite acciones abstractas
(`steerLeft`, `steerRight`, `straight`, `action1`, `uTurn`…), de modo que cualquier
mando nuevo es un adaptador más. Mandos reales: **fase 5**, con prueba de concepto
primero contra tu hardware concreto.

### Simuladores (desde fase 1)

- `SimulatedTrainer`: potencia por perfil (constante / sinusoidal / control manual
  con slider), responde a ERG y a pendiente con un modelo simple, cadencia coherente.
- `SimulatedHeartRate`: FC con dinámica de primer orden respecto a la potencia.
- Opcional (fase 2): un periférico FTMS falso para probar el stack BLE real
  (script Node con `bleno` en un portátil, o una app de periférico en otro móvil).

### Permisos/plataforma
- iOS: `NSBluetoothAlwaysUsageDescription` y modo background `bluetooth-central`
  (por si se bloquea la pantalla). **BLE no funciona en el simulador de iOS ni en el
  emulador de Android**: para BLE real hace falta dispositivo físico; para todo lo
  demás, el simulador interno.
- Android 12+: `BLUETOOTH_SCAN` / `BLUETOOTH_CONNECT`.

---

## 6. Lógica de dominio (`@mapride/core`)

### Modelo físico (velocidad virtual)

Balance de fuerzas con integración temporal (no la solución estacionaria), para tener
inercia realista en cambios de pendiente:

```
P_rueda = η · P_medida
F_motriz = P_rueda / max(v, v_min)
F_res = m·g·(Crr·cos θ + sin θ) + ½·ρ·CdA·(v + v_viento)²
m_eff · dv/dt = F_motriz − F_res          (m_eff = m_total + inercia ruedas)
ρ = f(altitud, temperatura)  (opcional, o valor fijo configurable)
```

Parámetros configurables por perfil: peso ciclista, peso bici, CdA (def. 0.32),
Crr (def. 0.004), η (def. 0.976), ρ (def. 1.225 o calculada por altitud).
Integrador semi-implícito a 10 Hz. Tests: comparar estado estacionario con solución
analítica (Newton-Raphson), casos límite (v=0, bajadas pronunciadas, P=0).

### Procesado de rutas

1. Parseo GPX (`trk`/`rte`), TCX (Course y Activity), FIT (course y activity, semicírculos).
2. Distancia acumulada (haversine), remuestreo a paso fijo (~10 m).
3. Elevación: suavizado (media móvil / Savitzky-Golay); si el archivo no trae
   elevación o es muy ruidosa, se rellena desde DEM.
4. Pendiente con ventana de distancia y recorte (±25 %).
5. Consulta `stateAt(distancia)` → lat/lon interpolados, rumbo, pendiente, elevación.
6. Se guarda la ruta procesada; el original se conserva.

### Motor de entrenos

Modelo interno único: lista de pasos `{duración, objetivo: {tipo: 'ftp%'|'watts'|'free', inicio, fin}, cadencia?, texto?}` con repeticiones expandidas.

| Formato | Contenido |
|---|---|
| `.zwo` (XML) | `Warmup`, `Cooldown`, `Ramp`, `SteadyState`, `IntervalsT`, `FreeRide`, `MaxEffort`, `textevent` — en %FTP |
| `.erg` | Tabla minutos/vatios absolutos |
| `.mrc` | Tabla minutos/%FTP |
| `.fit` (workout) | `workout` + `workout_step`, incluidas repeticiones y objetivos de potencia (zona o rango personalizado, con el offset de 1000 W para vatios absolutos) |

`WorkoutEngine` devuelve en cada tick: bloque actual, objetivo, restante de bloque y total.

### Generación .fit

Con `@garmin/fitsdk` (Encoder): `file_id` (activity), `device_info`, `event`
start/stop, `record` a 1 Hz (timestamp, lat/long, altitud, distancia, velocidad,
potencia, cadencia, FC), `lap` (uno por bloque de entreno si es estructurado),
`session` con `sport=cycling` y **`sub_sport=virtual_activity`** (Garmin la marca
como "ciclismo virtual" y no contamina los récords de exterior), `activity`.
Tests: decodificar con el Decoder oficial (CRC/integridad), comprobar totales y,
en CI, validar también con `fitdecode` en Python.

### Modo libre (fase 5)

- Descarga de la red viaria por Overpass en una caja alrededor del ciclista
  (`highway` aptos para bici; excluye autopistas/autovías), con prefetch por delante
  y caché en SQLite.
- Construcción de grafo (nodos compartidos = intersecciones), elevación desde DEM.
- Al acercarse a un cruce: se muestran las opciones; la elección se hace con mando o
  botones (izquierda/recto/derecha relativo al rumbo); por defecto, "lo más recto".
- Alternativa si Overpass se queda corto: el backend sirve el grafo a partir de un
  extracto OSM de la Comunidad Valenciana/España (Geofabrik).

---

## 7. Persistencia local

SQLite (`expo-sqlite` + Drizzle con migraciones):

- `routes` (id, nombre, origen, categoría, distancia, desnivel+, bbox, ruta del fichero procesado, original)
- `workouts` (id, nombre, formato origen, duración, TSS estimado, pasos JSON)
- `activities` (id, fecha, ruta/entreno, resumen, ruta del .fit, estado de sync)
- `activity_samples` (1 Hz; permite regenerar el .fit y recuperar una sesión si la app se cierra)
- `settings` / `rider_profile` (peso, FTP, CdA, Crr, dispositivos emparejados)
- `osm_cache` (fase 5)

Ficheros (GPX originales, rutas procesadas, .fit) en el directorio de documentos de la app.

---

## 8. Estructura de carpetas

```
RodaMap/
├── apps/
│   └── mobile/                     # App Expo (React Native + TS)
│       ├── app/                    # expo-router: pantallas
│       │   ├── (tabs)/             # Biblioteca · Actividades · Dispositivos · Ajustes
│       │   └── ride/               # Pantalla de pedaleo
│       ├── src/
│       │   ├── features/ride/      # Overlay, perfil, gráfica de entreno, hooks
│       │   ├── map/                # MapAdapter + maplibre/ (+ mapbox3d/, cesium/ …)
│       │   ├── ble/                # Transporte react-native-ble-plx + adaptadores
│       │   ├── db/                 # Esquema Drizzle, migraciones, repositorios
│       │   ├── services/           # Importación, exportación, cliente backend
│       │   └── state/              # Stores zustand
│       └── assets/routes/          # Rutas precargadas + catalog.json
├── packages/
│   └── core/                       # TS puro, sin React Native — testeado con Vitest
│       ├── src/physics/
│       ├── src/route/              # geometría, remuestreo, suavizado, pendiente
│       ├── src/parsers/route/      # gpx, tcx, fit
│       ├── src/parsers/workout/    # zwo, erg, mrc, fit
│       ├── src/workout/            # modelo + WorkoutEngine
│       ├── src/ride/               # RideEngine, Recorder
│       ├── src/devices/            # interfaces, simuladores, codecs FTMS/FE-C/HRS (bytes ↔ objetos)
│       ├── src/fit/                # encoder de actividad
│       ├── src/freeride/           # grafo viario, Overpass (fase 5)
│       └── test/fixtures/          # GPX/TCX/FIT/ZWO/ERG/MRC de ejemplo
├── backend/                        # FastAPI (Python, uv)
│   ├── app/{main.py, api/, core/config.py}
│   ├── app/integrations/garmin/    # Proveedor aislado garminconnect
│   ├── tests/
│   ├── Dockerfile · docker-compose.yml
│   └── pyproject.toml
├── tools/                          # Scripts Node: construir rutas desde waypoints + DEM, validar FIT…
├── docs/                           # Esta propuesta, MAPAS.md, BLE.md, INSTALACION.md
├── .env.example                    # Plantilla (las claves reales NUNCA en git)
└── README.md
```

### Rutas precargadas

`assets/routes/catalog.json` con `{id, nombre, categoría: "puertos" | "valencia-alicante" | "triatlon", región, distancia, desnivel, fichero, fuente, licencia}`.
Para los ejemplos iniciales propongo un script `tools/build-route` que genera el GPX
a partir de unos pocos waypoints (enrutado sobre OSM + elevación DEM), de forma que los
datos sean reales y no inventados; después sustituyes/añades tus GPX.

---

## 9. Instalar la app sin publicarla en las tiendas

### Android (fácil y gratis)
- `eas build --profile preview --platform android` genera un **APK**; se descarga
  desde un enlace/QR y se instala (permitir "orígenes desconocidos"). También se puede
  compilar en local con Android Studio. Se comparte el APK con tu gente sin límites.

### iPhone
| Vía | Requisitos | Duración | Para quién |
|---|---|---|---|
| Xcode + Apple ID gratuito | Mac con Xcode, cable | **La app caduca a los 7 días** (reinstalar) | Sólo tú, pruebas |
| **Apple Developer Program** (99 USD/año) + EAS Build *ad hoc* | No hace falta Mac (EAS compila en la nube); registrar el UDID de cada iPhone | 1 año | Tú + hasta 100 iPhones |
| Apple Developer Program + **TestFlight** | Igual; testers internos sin revisión, externos con revisión beta ligera | Cada build 90 días | La opción más cómoda para "gente cercana" |

Recomendación: Android vía APK desde el primer día; iOS con la cuenta de desarrollador
de pago si vas a usarlo de verdad (con cuenta gratuita es viable para desarrollar, pero
la caducidad semanal y la necesidad de Mac la hacen incómoda).

Durante el desarrollo: *development build* instalada en el móvil + servidor Metro para
recargar en caliente.

---

## 10. Secretos y configuración

- `.env` en la raíz de `backend/` y `apps/mobile/` (ignorados por git), con
  `.env.example` versionado.
- App: sólo variables públicas (`EXPO_PUBLIC_*`: URL de estilos de mapa, URL backend).
  Claves de teselas de pago quedan en el binario (inevitable en apps móviles):
  se restringen por bundle id en el proveedor.
- Backend: credenciales/tokens de Garmin y secreto de Strava; los tokens OAuth en un
  volumen persistente fuera del repo.

---

## 11. Roadmap por fases (con parada y confirmación al final de cada una)

### Fase 0 — Andamiaje (corta, se entrega junto a la fase 1)
Monorepo pnpm, Expo app vacía con development build, `@mapride/core` con Vitest,
lint/format (ESLint + Prettier), CI de GitHub Actions (tests core + backend), `.env.example`.

### Fase 1 — MVP simulado
- Importar GPX (selector de archivos) → procesado → biblioteca local en SQLite.
- 2–3 rutas precargadas de ejemplo con `catalog.json`.
- Simulador de potencia (slider / perfiles) y de FC.
- Modelo físico + `RideEngine` a 10 Hz.
- Mapa 2D MapLibre a pantalla completa, cámara siguiendo y rotando.
- Overlay: potencia, velocidad, cadencia, FC, tiempo, distancia, desnivel+, pendiente.
- Perfil de altimetría con posición actual (Skia).
- Pausa/reanudar/terminar (sin exportar todavía; se guardan las muestras).
- Tests: física, parser GPX, geometría de ruta.

### Fase 2 — Hardware real
- Escaneo/emparejado, reconexión automática.
- FTMS lectura + ERG + simulación; Cycling Power/CSC como lectura.
- FE-C sobre BLE (si tienes un Tacx que lo necesite ❓).
- Pulsómetro HRS.
- Ajustes: dificultad de simulación, bajadas, suavizado de potencia (3 s).
- Tests de codecs FTMS/HRS con tramas reales capturadas.

### Fase 3 — Entrenos, FIT y afinado de la sesión
Alcance acordado con el usuario:
- Parsers `.zwo`, `.erg`, `.mrc`, `.fit` (TrainingPeaks) + biblioteca de entrenos.
- WorkoutEngine + ERG: gráfica (bloques, objetivo vs real), bloque actual, restante de
  bloque y total; saltar bloque y ajuste de intensidad ±%.
- **Tres formas de rodar un entreno**:
  1. **Entreno + ruta** (como Zwift): el entreno fija los vatios en ERG y se avanza por la
     ruta con la velocidad virtual; la ruta se repite en modo circuito hasta acabar el entreno.
  2. **Ruta automática desde mi ubicación** (si se mantiene viable): GPS sólo para el punto
     de partida; circuito generado con BRouter (`engineMode=4`, `roundTripDistance` ≈ radio:
     la ruta sale ~5,5–6× más larga → se calibra con un segundo intento) y botón "otra ruta"
     variando `direction`.
  3. **Solo entreno, sin mapa**: gráfica a pantalla grande; distancia/velocidad virtuales
     sin GPS en el .fit.
- **Modo de ruta al empezar**: *Hasta el final* (termina en meta) o *Circuito* (al pasar
  por el final vuelve al inicio, sea circular o no; termina al pulsar Terminar). Contador de
  vueltas, perfil por vuelta y una vuelta = un *lap* en el .fit.
- **Pausa automática con pantalla de resumen**: se pausa si la velocidad virtual llega a 0
  o tras **10 s sin potencia** (configurable); **se reanuda sola** al volver a pedalear
  (umbral ~20 W o cadencia > 0). La pantalla muestra tiempo, distancia, desnivel, vueltas,
  potencia media/máx/NP, pulso medio/máx, cadencia, kJ/kcal y velocidad media, con
  *Seguir* y *Terminar* (Guardar/Descartar). En un entreno, el bloque no avanza en pausa.
- **Arranque automático**: la sesión empieza sola al detectar pedaleo (mismo umbral que la
  reanudación: ~20 W o cadencia > 0), sin tener que pulsar *Empezar* (el botón sigue).
- Importar rutas TCX y FIT.
- Generación del `.fit` de actividad + historial + exportar/compartir.
- **Ciclista animado** en el mapa en lugar de la flecha, con el pedaleo al ritmo de la
  cadencia real (ver `docs/IDEAS.md`).
- **Nueva navegación con 4 pestañas**:
  - **Inicio** (estilo Rouvy): cabecera con FTP, W/kg y estado de rodillo/pulsómetro;
    bloque "Hoy" (sesión destacada + accesos *Rodar ruta*, *Entreno libre ERG*, *Rodar lo
    último*); resumen semanal (horas, km, desnivel, kJ, TSS, mini-gráfica y racha);
    carrusel de rutas destacadas; últimas actividades.
  - **Rutas**: categorías en fila deslizante (Puertos, Valencia/Alicante, Circuitos,
    Triatlón, Importadas, Favoritas); tarjetas con miniatura satélite, perfil coloreado,
    distancia, desnivel, pendiente máx. y tiempo estimado; buscador y filtros; favoritas;
    importar.
  - **Entrena**: *Importar* (.zwo/.erg/.mrc/.fit); **Mis entrenamientos** (importados);
    **Biblioteca MapRide** por tipo (Recuperación, Z2, Tempo, Sweet Spot, Umbral, VO2max,
    Anaeróbico, Sprints) con ~20 entrenos en %FTP; **Tests** (rampa y FTP 20′, que
    actualizan el FTP); **buscador** (duración, tipo, TSS, IF). Cada entreno muestra
    gráfica, duración, TSS e IF y *Empezar* (en ruta, en circuito o sin mapa).
  - **Perfil**: datos del ciclista y FTP, historial de actividades, dispositivos y ajustes.
- **Planes de entrenamiento** de varias semanas (p. ej. "Base aeróbica 4 semanas",
  "Mejora FTP 6 semanas") con calendario, progreso y el entreno del día en Inicio.
- **Creador/editor de entrenamientos** por bloques (en %FTP o vatios), que se guardan en
  *Mis entrenamientos*.
- **Curva de forma y récords** en Inicio: CTL/ATL/TSB (tipo TrainingPeaks) a partir del
  TSS de las actividades y récords de potencia (5 s, 1′, 5′, 20′).
- Tests: parsers de entrenos, motor de entrenos, vueltas, pausa automática y FIT (round-trip).

### Fase 4 — Sincronización con Garmin
- Backend FastAPI con proveedor `garminconnect` aislado, login con MFA, subida de .fit.
- Cola de sincronización en la app con reintentos y estado por actividad.
- Docker Compose + guía de despliegue (LAN/Tailscale).

### Fase 5 — Modo libre y mandos
- Grafo viario OSM (Overpass) + DEM, detección de cruces, elección de giro.
- Modo libre combinable con entreno estructurado.
- Adaptadores de mandos (según tu hardware ❓): Zwift Click/Play, Sterzo, teclado.

### Fase 6 — 3D / Street View y Strava
- Segundo `MapAdapter` 3D (Mapbox 3D o MapLibre con terreno; prueba de Google 3D Tiles).
- Strava: OAuth vía backend, listar rutas guardadas, importar GPX. Ojo: las apps nuevas
  de la API de Strava empiezan limitadas a un único atleta (el propietario); para que la
  use más gente hay que solicitar ampliación de capacidad a Strava.

---

## 12. Riesgos principales

| Riesgo | Mitigación |
|---|---|
| `garminconnect` se rompe por cambios de Garmin | Módulo aislado + exportación manual del .fit siempre disponible |
| Protocolos de mandos Zwift/Elite cambian | Botones en pantalla siempre; mandos como adaptadores opcionales |
| Servicios gratuitos de teselas/Overpass sin SLA | URLs configurables, caché local, alternativas documentadas |
| Rendimiento del mapa con rotación continua en móviles modestos | Cámara a ~10 Hz con animación lineal entre ticks; probar pronto en tu Android |
| Elevación ruidosa en GPX → pendientes absurdas | Suavizado + recorte + relleno desde DEM |
