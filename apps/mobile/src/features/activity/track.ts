import type { LineString } from 'geojson';
import type { RideSample } from '@mapride/core';

/** Recorrido hecho en una actividad (de las muestras) y su encuadre. */
export function activityTrack(samples: readonly RideSample[]): { line: LineString; bbox: [number, number, number, number] } | null {
  const coords: [number, number][] = [];
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const x of samples) {
    if (!Number.isFinite(x.lat) || !Number.isFinite(x.lon)) continue;
    const prev = coords[coords.length - 1];
    if (prev && prev[0] === x.lon && prev[1] === x.lat) continue;
    coords.push([x.lon, x.lat]);
    w = Math.min(w, x.lon);
    e = Math.max(e, x.lon);
    s = Math.min(s, x.lat);
    n = Math.max(n, x.lat);
  }
  if (coords.length < 2) return null;
  return { line: { type: 'LineString', coordinates: coords }, bbox: [w, s, e, n] };
}
