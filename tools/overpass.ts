import { readFileSync } from 'node:fs';
import type { OsmWay } from './osm-circuit';

const ENDPOINTS = (process.env.OVERPASS_URL ?? '')
  .split(',')
  .filter(Boolean)
  .concat(['https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter']);

type Element = { id: number; tags?: Record<string, string>; geometry: { lat: number; lon: number }[] };

/**
 * Vías `highway=raceway` dentro de un bbox [sur, oeste, norte, este].
 * Con `OSM_RACEWAYS_FILE` (respuesta JSON de Overpass guardada) se usa ese
 * archivo en lugar de la red, útil cuando los servidores públicos están saturados.
 */
export async function fetchRaceways(bbox: [number, number, number, number]): Promise<OsmWay[]> {
  const file = process.env.OSM_RACEWAYS_FILE;
  if (file) {
    const [s, w, n, e] = bbox;
    const json = JSON.parse(readFileSync(file, 'utf8')) as { elements: Element[] };
    return json.elements
      .filter((el) => el.geometry?.every((p) => p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e))
      .map((el) => ({ id: el.id, tags: el.tags ?? {}, geometry: el.geometry }));
  }
  const q = `[out:json][timeout:90];way["highway"="raceway"](${bbox.join(',')});out tags geom;`;
  let lastErr: unknown;
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'mapride-build-routes' },
        body: `data=${encodeURIComponent(q)}`,
        signal: AbortSignal.timeout(120_000),
      });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      const json = (await res.json()) as { elements: Element[] };
      return json.elements.map((e) => ({ id: e.id, tags: e.tags ?? {}, geometry: e.geometry }));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
