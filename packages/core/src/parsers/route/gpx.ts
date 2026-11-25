import { XMLParser } from 'fast-xml-parser';
import type { ParsedRoute, RawRoutePoint } from '../../route/types';

export class RouteParseError extends Error {}

const ARRAY_TAGS = new Set(['trk', 'trkseg', 'trkpt', 'rte', 'rtept', 'wpt']);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (name) => ARRAY_TAGS.has(name),
});

type XmlNode = Record<string, unknown>;

const asText = (v: unknown): string | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'object') {
    const t = (v as XmlNode)['#text'];
    return t === undefined ? undefined : String(t).trim();
  }
  return String(v).trim();
};

function toPoint(node: XmlNode): RawRoutePoint | null {
  const lat = Number.parseFloat(String(node['@_lat']));
  const lon = Number.parseFloat(String(node['@_lon']));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const eleText = asText(node['ele']);
  const ele = eleText !== undefined && eleText !== '' ? Number.parseFloat(eleText) : undefined;
  return ele !== undefined && Number.isFinite(ele) ? { lat, lon, ele } : { lat, lon };
}

/**
 * Parsea un GPX 1.0/1.1. Usa los tracks (`trk/trkseg/trkpt`) concatenados;
 * si no hay, usa las rutas (`rte/rtept`).
 */
export function parseGpx(xml: string): ParsedRoute {
  let doc: XmlNode;
  try {
    doc = parser.parse(xml) as XmlNode;
  } catch (e) {
    throw new RouteParseError(`GPX mal formado: ${(e as Error).message}`);
  }
  const gpx = doc['gpx'] as XmlNode | undefined;
  if (!gpx) throw new RouteParseError('El archivo no es un GPX (falta <gpx>)');

  const tracks = (gpx['trk'] as XmlNode[] | undefined) ?? [];
  const routes = (gpx['rte'] as XmlNode[] | undefined) ?? [];
  const metadata = gpx['metadata'] as XmlNode | undefined;

  const points: RawRoutePoint[] = [];
  for (const trk of tracks) {
    for (const seg of (trk['trkseg'] as XmlNode[] | undefined) ?? []) {
      for (const pt of (seg['trkpt'] as XmlNode[] | undefined) ?? []) {
        const p = toPoint(pt);
        if (p) points.push(p);
      }
    }
  }
  if (points.length === 0) {
    for (const rte of routes) {
      for (const pt of (rte['rtept'] as XmlNode[] | undefined) ?? []) {
        const p = toPoint(pt);
        if (p) points.push(p);
      }
    }
  }
  if (points.length < 2) throw new RouteParseError('El GPX no contiene un track ni una ruta con puntos');

  const name = asText(tracks[0]?.['name']) ?? asText(routes[0]?.['name']) ?? asText(metadata?.['name']);
  const description =
    asText(tracks[0]?.['desc']) ?? asText(routes[0]?.['desc']) ?? asText(metadata?.['desc']);
  return { name: name || undefined, description: description || undefined, points, format: 'gpx' };
}
