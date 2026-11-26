/**
 * Construye las rutas precargadas de la app.
 *
 *   pnpm build:routes            # genera los GPX que falten y el JSON de la app
 *   pnpm build:routes --refresh  # vuelve a generar también los GPX de BRouter
 *
 * Fuente: apps/mobile/assets/routes/catalog.json
 * Salida: apps/mobile/assets/routes/*.gpx y apps/mobile/src/data/builtin-routes.json
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { haversineDistance, interpolateLatLng, parseGpx, processRoute, type LatLng, type RawRoutePoint } from '@mapride/core';
import { DemSampler } from './dem';
import { buildCircuit } from './osm-circuit';
import { fetchRaceways } from './overpass';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ROUTES_DIR = join(ROOT, 'apps/mobile/assets/routes');
const OUT_FILE = join(ROOT, 'apps/mobile/src/data/builtin-routes.json');
const BROUTER_URL = process.env.BROUTER_URL ?? 'https://brouter.de/brouter';

export type RouteCategory = 'puertos' | 'valencia-alicante' | 'triatlon' | 'circuitos';

interface CatalogEntry {
  id: string;
  name: string;
  category: RouteCategory;
  region: string;
  description: string;
  gpx: string;
  waypoints?: [number, number][];
  /** Circuito de carreras: se reconstruye desde las vías highway=raceway de OSM. */
  osmCircuit?: {
    /** [sur, oeste, norte, este] */
    bbox: [number, number, number, number];
    targetLengthM: number;
    direction?: 'cw' | 'ccw';
  };
  source: string;
}

export interface BuiltinRoute extends Omit<CatalogEntry, 'waypoints' | 'gpx' | 'osmCircuit'> {
  /** [lat, lon, ele] redondeados. */
  points: [number, number, number | null][];
}

export function toGpx(name: string, desc: string, coords: [number, number, number?][]): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const pts = coords
    .map(([lon, lat, ele]) =>
      ele === undefined
        ? `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"/>`
        : `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${ele.toFixed(1)}</ele></trkpt>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="MapRide build-routes" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(name)}</name><desc>${esc(desc)}</desc></metadata>
  <trk>
    <name>${esc(name)}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}

async function fetchBrouter(waypoints: [number, number][]): Promise<[number, number, number?][]> {
  const lonlats = waypoints.map(([lon, lat]) => `${lon},${lat}`).join('|');
  const url = `${BROUTER_URL}?lonlats=${lonlats}&profile=fastbike&alternativeidx=0&format=geojson`;
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`BRouter respondió ${res.status}: ${await res.text()}`);
  const json = (await res.json()) as { features: { geometry: { coordinates: [number, number, number?][] } }[] };
  return json.features[0]!.geometry.coordinates;
}

/** Inserta puntos para que ningún tramo supere `maxStepM` (para muestrear el DEM). */
export function densify(pts: LatLng[], maxStepM: number): LatLng[] {
  const out: LatLng[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    if (i > 0) {
      const prev = pts[i - 1]!;
      const n = Math.floor(haversineDistance(prev, p) / maxStepM);
      for (let k = 1; k <= n; k++) out.push(interpolateLatLng(prev, p, k / (n + 1)));
    }
    out.push(p);
  }
  return out;
}

async function buildOsmCircuit(c: NonNullable<CatalogEntry['osmCircuit']>): Promise<[number, number, number][]> {
  const ways = await fetchRaceways(c.bbox);
  console.log(`  · ${ways.length} vías de OSM; muestreando elevación…`);
  const loop = densify(buildCircuit(ways, { targetLengthM: c.targetLengthM, direction: c.direction }), 20);
  const dem = new DemSampler();
  const eles = await Promise.all(loop.map((p) => dem.elevation(p)));
  return loop.map((p, i) => [p.lon, p.lat, eles[i]!]);
}

export const compactPoints = (pts: RawRoutePoint[]): BuiltinRoute['points'] =>
  pts.map((p) => [
    Math.round(p.lat * 1e6) / 1e6,
    Math.round(p.lon * 1e6) / 1e6,
    p.ele === undefined ? null : Math.round(p.ele * 10) / 10,
  ]);

async function main() {
  const refresh = process.argv.includes('--refresh');
  const catalog = JSON.parse(readFileSync(join(ROUTES_DIR, 'catalog.json'), 'utf8')) as {
    routes: CatalogEntry[];
  };
  const out: BuiltinRoute[] = [];

  for (const entry of catalog.routes) {
    const gpxPath = join(ROUTES_DIR, entry.gpx);
    if ((!existsSync(gpxPath) || refresh) && entry.osmCircuit) {
      console.log(`↻ ${entry.id}: reconstruyendo el circuito desde OSM…`);
      writeFileSync(gpxPath, toGpx(entry.name, entry.source, await buildOsmCircuit(entry.osmCircuit)));
    } else if ((!existsSync(gpxPath) || refresh) && entry.waypoints) {
      console.log(`↻ ${entry.id}: generando con BRouter…`);
      const coords = await fetchBrouter(entry.waypoints);
      writeFileSync(gpxPath, toGpx(entry.name, entry.source, coords));
    }
    if (!existsSync(gpxPath)) {
      console.warn(`⚠ ${entry.id}: falta ${entry.gpx} y no hay waypoints; se omite`);
      continue;
    }
    const parsed = parseGpx(readFileSync(gpxPath, 'utf8'));
    const processed = processRoute(parsed.points);
    console.log(
      `✓ ${entry.id.padEnd(28)} ${(processed.totalDistanceM / 1000).toFixed(1).padStart(6)} km` +
        `  +${Math.round(processed.totalAscentM)} m  (${parsed.points.length} puntos)`,
    );
    const { waypoints: _w, gpx: _g, osmCircuit: _o, ...meta } = entry;
    out.push({ ...meta, points: compactPoints(parsed.points) });
  }

  writeFileSync(OUT_FILE, JSON.stringify(out) + '\n');
  console.log(`\n${out.length} rutas → ${OUT_FILE}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
