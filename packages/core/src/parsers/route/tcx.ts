import { XMLParser } from 'fast-xml-parser';
import type { ParsedRoute, RawRoutePoint } from '../../route/types';
import { RouteParseError } from './gpx';

const ARRAY_TAGS = new Set(['Course', 'Activity', 'Lap', 'Track', 'Trackpoint']);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  isArray: (name) => ARRAY_TAGS.has(name),
});

type Node = Record<string, unknown>;
const text = (v: unknown): string | undefined =>
  v == null ? undefined : typeof v === 'object' ? String((v as Node)['#text'] ?? '').trim() || undefined : String(v).trim();

function trackpoints(tracks: Node[] | undefined, out: RawRoutePoint[]): void {
  for (const t of tracks ?? []) {
    for (const tp of (t['Trackpoint'] as Node[] | undefined) ?? []) {
      const pos = tp['Position'] as Node | undefined;
      const lat = Number.parseFloat(text(pos?.['LatitudeDegrees']) ?? '');
      const lon = Number.parseFloat(text(pos?.['LongitudeDegrees']) ?? '');
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const ele = Number.parseFloat(text(tp['AltitudeMeters']) ?? '');
      out.push(Number.isFinite(ele) ? { lat, lon, ele } : { lat, lon });
    }
  }
}

/** Garmin TCX: recorridos (Courses) o actividades (Activities). */
export function parseTcx(xml: string): ParsedRoute {
  let doc: Node;
  try {
    doc = parser.parse(xml) as Node;
  } catch (e) {
    throw new RouteParseError(`TCX mal formado: ${(e as Error).message}`);
  }
  const root = doc['TrainingCenterDatabase'] as Node | undefined;
  if (!root) throw new RouteParseError('El archivo no es un TCX (falta <TrainingCenterDatabase>)');
  const points: RawRoutePoint[] = [];
  let name: string | undefined;

  const courses = ((root['Courses'] as Node | undefined)?.['Course'] as Node[] | undefined) ?? [];
  for (const c of courses) {
    name ??= text(c['Name']);
    trackpoints(c['Track'] as Node[] | undefined, points);
  }
  if (points.length === 0) {
    const acts = ((root['Activities'] as Node | undefined)?.['Activity'] as Node[] | undefined) ?? [];
    for (const a of acts) {
      name ??= text(a['Notes']) ?? text(a['Id']);
      for (const lap of (a['Lap'] as Node[] | undefined) ?? []) trackpoints(lap['Track'] as Node[] | undefined, points);
    }
  }
  if (points.length < 2) throw new RouteParseError('El TCX no tiene puntos con posición');
  return { name, points, format: 'tcx' };
}
