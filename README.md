# MapRide (repo RodaMap)

App móvil (iOS/Android) de entrenamiento indoor para rodillo inteligente: el ciclista
avanza sobre una ruta real en un mapa, con potencia, velocidad virtual, pulso, perfil
de altimetría y entrenos estructurados superpuestos.

Uso personal, no comercial.

## Estado

**Fase de diseño.** La propuesta de arquitectura, stack, estructura de carpetas,
costes de mapas, instalación sin tiendas y roadmap está en
[`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md). Aún no hay código.

## Stack propuesto

- App: React Native (Expo, development builds) + TypeScript
- Lógica crítica: paquete TS puro `@mapride/core` (física, parsers, FIT, BLE codecs) con Vitest
- Mapas: MapLibre Native + teselas OSM (OpenFreeMap), DEM Terrarium
- Persistencia: SQLite (expo-sqlite + Drizzle)
- Backend (sólo integraciones): Python + FastAPI, Garmin vía `garminconnect` en módulo aislado

## Roadmap

1. MVP: GPX + simulador + mapa 2D con velocidad virtual + overlay + perfil
2. Rodillo real BLE (FTMS lectura/ERG/simulación) y pulsómetro
3. Entrenos estructurados (.zwo/.erg/.mrc/.fit) y exportación .fit
4. Sincronización con Garmin Connect
5. Modo libre con giros y mandos
6. 3D / Street View e integración con Strava
