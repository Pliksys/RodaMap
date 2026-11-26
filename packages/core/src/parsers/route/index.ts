import type { ParsedRoute } from '../../route/types';
import { parseFitRoute } from './fit-route';
import { parseGpx, RouteParseError } from './gpx';
import { parseTcx } from './tcx';

export { parseGpx, parseTcx, parseFitRoute, RouteParseError };

export const ROUTE_EXTENSIONS = ['gpx', 'tcx', 'fit'] as const;

/**
 * Detecta el formato por extensión y parsea. `.fit` necesita los bytes;
 * GPX y TCX, el texto.
 */
export function parseRouteFile(fileName: string, content: string | Uint8Array): ParsedRoute {
  const ext = fileName.toLowerCase().split('.').pop();
  const asText = () => {
    if (typeof content !== 'string') throw new RouteParseError(`Un .${ext} debe leerse como texto`);
    return content;
  };
  switch (ext) {
    case 'gpx':
      return parseGpx(asText());
    case 'tcx':
      return parseTcx(asText());
    case 'fit':
      if (typeof content === 'string') throw new RouteParseError('Un .fit debe leerse como binario');
      return parseFitRoute(content);
    default:
      throw new RouteParseError(`Formato no soportado: .${ext ?? '?'} (usa .gpx, .tcx o .fit)`);
  }
}
