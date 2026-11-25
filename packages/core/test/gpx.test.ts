import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseGpx, parseRouteFile, RouteParseError } from '../src/parsers/route';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

describe('parseGpx', () => {
  it('lee tracks con varios segmentos, nombre y descripción', () => {
    const r = parseGpx(fixture('sample.gpx'));
    expect(r.format).toBe('gpx');
    expect(r.name).toBe('Subida de prueba');
    expect(r.description).toBe('Una rampa recta');
    expect(r.points).toHaveLength(6);
    expect(r.points[0]).toEqual({ lat: 39, lon: -0.4, ele: 100 });
    expect(r.points[4]!.ele).toBeUndefined();
  });

  it('usa <rte> si no hay tracks y tolera prefijos de namespace', () => {
    const r = parseGpx(fixture('route-only.gpx'));
    expect(r.name).toBe('Ruta planificada');
    expect(r.points).toEqual([
      { lat: 38.5, lon: -0.1 },
      { lat: 38.51, lon: -0.1 },
    ]);
  });

  it('rechaza archivos que no son GPX o sin puntos', () => {
    expect(() => parseGpx('<kml></kml>')).toThrow(RouteParseError);
    expect(() => parseGpx('<gpx><trk><trkseg></trkseg></trk></gpx>')).toThrow(RouteParseError);
  });

  it('ignora puntos con coordenadas inválidas', () => {
    const xml =
      '<gpx><trk><trkseg><trkpt lat="x" lon="1"/><trkpt lat="1" lon="1"/><trkpt lat="1.1" lon="1"/></trkseg></trk></gpx>';
    expect(parseGpx(xml).points).toHaveLength(2);
  });
});

describe('parseRouteFile', () => {
  it('elige el parser por extensión', () => {
    expect(parseRouteFile('Ruta.GPX', fixture('sample.gpx')).points.length).toBe(6);
  });
  it('rechaza formatos aún no soportados', () => {
    expect(() => parseRouteFile('ruta.tcx', '')).toThrow(/no soportado/);
  });
});
