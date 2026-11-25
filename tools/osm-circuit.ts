/**
 * Construye la vuelta principal de un circuito a partir de las vías
 * `highway=raceway` de OpenStreetMap: une los tramos, elige el ciclo cuya
 * longitud se acerca más a la oficial, lo orienta en el sentido de carrera
 * y lo hace empezar a la altura del pit lane (recta de meta).
 */
import { haversineDistance, type LatLng } from '@mapride/core';

export interface OsmWay {
  id: number;
  tags: Record<string, string>;
  geometry: LatLng[];
}

export interface CircuitOptions {
  /** Longitud oficial de la vuelta (m). */
  targetLengthM: number;
  /** Sentido de carrera si los tramos no son de sentido único. */
  direction?: 'cw' | 'ccw';
}

/** Tramos que no forman parte de la vuelta principal. */
const EXCLUDED_NAME = /pit|shortcut|long ?lap|variante|rallycross|nissan|^az$|cutting|karting|junior|cross|flat|^fe$/i;
const EXCLUDED_SPORT = /karting|motocross/i;

export function isMainTrackCandidate(w: OsmWay): boolean {
  if (w.tags.highway !== 'raceway') return false;
  if (w.tags.sport && EXCLUDED_SPORT.test(w.tags.sport)) return false;
  if (w.tags.name && EXCLUDED_NAME.test(w.tags.name)) return false;
  return w.geometry.length >= 2;
}

const key = (p: LatLng) => `${p.lat.toFixed(7)},${p.lon.toFixed(7)}`;

export const pathLength = (pts: LatLng[]): number =>
  pts.slice(1).reduce((s, p, i) => s + haversineDistance(pts[i]!, p), 0);

interface Edge {
  wayId: number;
  from: string;
  to: string;
  pts: LatLng[];
  length: number;
}

/**
 * Busca el ciclo simple (sin repetir tramos ni nodos) cuya longitud se
 * acerca más a `targetLengthM`. Los tramos `oneway=yes` sólo se recorren
 * en su sentido.
 */
export function findLoop(ways: OsmWay[], opts: CircuitOptions): LatLng[] {
  const edges: Edge[] = [];
  for (const w of ways.filter(isMainTrackCandidate)) {
    const pts = w.geometry;
    const len = pathLength(pts);
    const a = key(pts[0]!);
    const b = key(pts[pts.length - 1]!);
    edges.push({ wayId: w.id, from: a, to: b, pts, length: len });
    if (w.tags.oneway !== 'yes' && a !== b) {
      edges.push({ wayId: w.id, from: b, to: a, pts: [...pts].reverse(), length: len });
    }
  }
  if (edges.length === 0) throw new Error('No hay tramos de circuito candidatos');

  const out = new Map<string, Edge[]>();
  for (const e of edges) out.set(e.from, [...(out.get(e.from) ?? []), e]);

  let best: { edges: Edge[]; err: number } | null = null;
  const consider = (cycle: Edge[]) => {
    const len = cycle.reduce((s, e) => s + e.length, 0);
    const err = Math.abs(len - opts.targetLengthM);
    if (!best || err < best.err) best = { edges: cycle, err };
  };

  const maxLen = opts.targetLengthM * 1.5;
  for (const start of out.keys()) {
    const stack: Edge[] = [];
    const usedWays = new Set<number>();
    const visited = new Set<string>([start]);
    const dfs = (node: string, len: number) => {
      for (const e of out.get(node) ?? []) {
        if (usedWays.has(e.wayId) || len + e.length > maxLen) continue;
        if (e.to === start) {
          consider([...stack, e]);
          continue;
        }
        if (visited.has(e.to)) continue;
        usedWays.add(e.wayId);
        visited.add(e.to);
        stack.push(e);
        dfs(e.to, len + e.length);
        stack.pop();
        visited.delete(e.to);
        usedWays.delete(e.wayId);
      }
    };
    dfs(start, 0);
  }
  if (!best) throw new Error('No se encontró ninguna vuelta cerrada');
  const chosen = (best as { edges: Edge[]; err: number }).edges;
  const pts: LatLng[] = [];
  for (const e of chosen) pts.push(...(pts.length ? e.pts.slice(1) : e.pts));
  return pts;
}

/** Área con signo (positiva = antihorario) sobre lon/lat. */
export function signedArea(pts: LatLng[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    a += p.lon * q.lat - q.lon * p.lat;
  }
  return a / 2;
}

/** Orienta un lazo cerrado en el sentido pedido. */
export function orient(loop: LatLng[], direction: 'cw' | 'ccw'): LatLng[] {
  const ccw = signedArea(loop) > 0;
  return ccw === (direction === 'ccw') ? loop : [...loop].reverse();
}

/** Rota un lazo cerrado (primer punto = último) para que empiece en el punto más cercano a `near`. */
export function rotateToNearest(loop: LatLng[], near: LatLng): LatLng[] {
  const closed = key(loop[0]!) === key(loop[loop.length - 1]!);
  const ring = closed ? loop.slice(0, -1) : loop.slice();
  let bestI = 0;
  let bestD = Infinity;
  ring.forEach((p, i) => {
    const d = haversineDistance(p, near);
    if (d < bestD) {
      bestD = d;
      bestI = i;
    }
  });
  const rotated = [...ring.slice(bestI), ...ring.slice(0, bestI)];
  rotated.push(rotated[0]!);
  return rotated;
}

/** Punto medio del pit lane (sirve para situar la recta de meta). */
export function pitLaneMidpoint(ways: OsmWay[]): LatLng | null {
  const pit = ways.find((w) => w.tags.highway === 'raceway' && /^pit ?lane$/i.test(w.tags.name ?? ''));
  if (!pit) return null;
  const pts = pit.geometry;
  const total = pathLength(pts);
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = haversineDistance(pts[i - 1]!, pts[i]!);
    if (acc + d >= total / 2) return pts[i]!;
    acc += d;
  }
  return pts[Math.floor(pts.length / 2)]!;
}

/** Vuelta completa lista para GPX. */
export function buildCircuit(ways: OsmWay[], opts: CircuitOptions): LatLng[] {
  let loop = findLoop(ways, opts);
  if (key(loop[0]!) !== key(loop[loop.length - 1]!)) loop.push(loop[0]!);
  if (opts.direction) loop = orient(loop, opts.direction);
  const pit = pitLaneMidpoint(ways);
  return pit ? rotateToNearest(loop, pit) : loop;
}
