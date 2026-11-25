import type { ParsedRoute } from '../../route/types';
import { parseGpx, RouteParseError } from './gpx';

export { parseGpx, RouteParseError };

/**
 * Detecta el formato por extensión y parsea. En fase 1 sólo GPX;
 * TCX y FIT llegan en la fase 3.
 */
export function parseRouteFile(fileName: string, content: string): ParsedRoute {
  const ext = fileName.toLowerCase().split('.').pop();
  switch (ext) {
    case 'gpx':
      return parseGpx(content);
    default:
      throw new RouteParseError(`Formato no soportado todavía: .${ext ?? '?'} (de momento sólo .gpx)`);
  }
}
