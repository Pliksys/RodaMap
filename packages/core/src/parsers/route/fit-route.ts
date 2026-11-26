import { Decoder, Stream } from '@garmin/fitsdk';
import type { ParsedRoute, RawRoutePoint } from '../../route/types';
import { RouteParseError } from './gpx';

const toDeg = (semicircles: number) => (semicircles * 180) / 2 ** 31;

/** FIT de recorrido (course) o de actividad: usa los records con posición. */
export function parseFitRoute(bytes: Uint8Array): ParsedRoute {
  const stream = Stream.fromByteArray(bytes);
  if (!Decoder.isFIT(stream)) throw new RouteParseError('No es un archivo FIT');
  const { messages } = new Decoder(stream).read({ convertTypesToStrings: true });
  const msgs = messages as Record<string, Record<string, unknown>[] | undefined>;
  const records = msgs.recordMesgs ?? [];
  const points: RawRoutePoint[] = [];
  for (const r of records) {
    const lat = r.positionLat as number | undefined;
    const lon = r.positionLong as number | undefined;
    if (lat == null || lon == null) continue;
    const ele = (r.enhancedAltitude as number | undefined) ?? (r.altitude as number | undefined);
    const p = { lat: toDeg(lat), lon: toDeg(lon) };
    points.push(ele != null && Number.isFinite(ele) ? { ...p, ele } : p);
  }
  if (points.length < 2) {
    const isWorkout = (msgs.workoutStepMesgs?.length ?? 0) > 0;
    throw new RouteParseError(
      isWorkout
        ? 'Este .fit es un entreno, no una ruta: impórtalo desde Entrena.'
        : 'El FIT no tiene puntos GPS (¿es una actividad de rodillo sin mapa?)',
    );
  }
  const name = (msgs.courseMesgs?.[0]?.name as string | undefined) ?? undefined;
  return { name, points, format: 'fit' };
}
