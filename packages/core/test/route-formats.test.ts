import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodeActivityFit } from '../src/fit/activity';
import { parseFitRoute, parseRouteFile, parseTcx, RouteParseError } from '../src/parsers/route';
import { DEFAULT_PHYSICS } from '../src/physics/bike-model';
import { processRoute } from '../src/route/process';
import {
  correctedRadius,
  generateRoundTrip,
  initialRadius,
  parseBrouterGeoJson,
  roundTripUrl,
} from '../src/route/round-trip';
import { RideEngine } from '../src/ride/ride-engine';

const fx = (n: string) => readFileSync(join(__dirname, 'fixtures', n), 'utf8');

describe('parseTcx', () => {
  it('recorrido (Course): nombre, puntos sin posición ignorados, elevación opcional', () => {
    const r = parseTcx(fx('course.tcx'));
    expect(r.name).toBe('Vuelta Albufera');
    expect(r.points).toEqual([
      { lat: 39.4, lon: -0.33, ele: 3 },
      { lat: 39.41, lon: -0.33, ele: 4.5 },
      { lat: 39.42, lon: -0.33 },
    ]);
  });
  it('actividad con varias vueltas', () => {
    const r = parseTcx(fx('activity.tcx'));
    expect(r.points).toHaveLength(2);
    expect(r.name).toBe('2026-11-20T08:00:00Z');
  });
  it('rechaza lo que no es TCX', () => {
    expect(() => parseTcx('<gpx/>')).toThrow(RouteParseError);
  });
});

describe('parseFitRoute', () => {
  it('lee el GPS de una actividad FIT (p. ej. una salida de Garmin)', () => {
    const route = processRoute(Array.from({ length: 11 }, (_, i) => ({ lat: 39 + i * 0.001, lon: -0.4, ele: 100 + i * 5 })));
    const e = new RideEngine({ route, physics: DEFAULT_PHYSICS });
    e.start();
    for (let t = 0.1; t <= 60; t += 0.1) e.tick(0.1, { powerW: 250, cadenceRpm: 90, heartRateBpm: null }, 1_700_000_000_000 + t * 1000);
    const bytes = encodeActivityFit({ samples: e.getSamples(), includePosition: true });
    const r = parseFitRoute(bytes);
    expect(r.format).toBe('fit');
    expect(r.points.length).toBe(e.getSamples().length);
    expect(r.points[0]!.lat).toBeCloseTo(39, 5);
    expect(r.points[5]!.ele).toBeDefined();
  });
  it('un FIT sin GPS da un error claro', () => {
    const route = processRoute([{ lat: 39, lon: -0.4 }, { lat: 39.01, lon: -0.4 }]);
    const e = new RideEngine({ route, physics: DEFAULT_PHYSICS });
    e.start();
    for (let t = 0.1; t <= 5; t += 0.1) e.tick(0.1, { powerW: 200, cadenceRpm: 90, heartRateBpm: null }, 1_700_000_000_000 + t * 1000);
    expect(() => parseFitRoute(encodeActivityFit({ samples: e.getSamples(), includePosition: false }))).toThrow(/GPS/);
  });
});

describe('parseRouteFile', () => {
  it('elige por extensión y exige binario para .fit', () => {
    expect(parseRouteFile('a.tcx', fx('course.tcx')).format).toBe('tcx');
    expect(() => parseRouteFile('a.fit', 'texto')).toThrow(/binario/);
    expect(() => parseRouteFile('a.kml', '')).toThrow(/no soportado/);
  });
});

describe('ruta circular (BRouter)', () => {
  it('URL con radio y dirección normalizada', () => {
    const url = roundTripUrl({ lat: 39.47, lon: -0.376 }, 3508.8, -90);
    expect(url).toContain('lonlats=-0.376000,39.470000');
    expect(url).toContain('engineMode=4');
    expect(url).toContain('roundTripDistance=3509');
    expect(url).toContain('direction=270');
  });

  it('calibra el radio', () => {
    expect(initialRadius(20_000)).toBeCloseTo(3508.8, 1);
    expect(correctedRadius(3000, 16_000, 20_000)).toBeCloseTo(3750, 6);
  });

  const geo = (lengthM: number) => ({
    features: [
      {
        properties: { 'track-length': String(lengthM), 'filtered ascend': '120' },
        geometry: { coordinates: [[-0.37, 39.47, 10], [-0.36, 39.48, 20], [-0.37, 39.47, 10]] },
      },
    ],
  });

  it('interpreta la respuesta', () => {
    const r = parseBrouterGeoJson(geo(5000));
    expect(r).toMatchObject({ lengthM: 5000, ascentM: 120 });
    expect(r.points[1]).toEqual({ lat: 39.48, lon: -0.36, ele: 20 });
    expect(() => parseBrouterGeoJson({})).toThrow();
  });

  it('hace una segunda petición si la primera se desvía más de un 10 %', async () => {
    const urls: string[] = [];
    // Simula BRouter: longitud = 5 × radio.
    const fetchJson = async (url: string) => {
      urls.push(url);
      const r = Number(/roundTripDistance=(\d+)/.exec(url)![1]);
      return geo(r * 5);
    };
    const res = await generateRoundTrip({ lat: 39.47, lon: -0.37 }, 20_000, 0, fetchJson);
    expect(urls).toHaveLength(2);
    expect(Math.abs(res.lengthM - 20_000)).toBeLessThan(100);
  });

  it('no repite si ya está cerca', async () => {
    let calls = 0;
    const fetchJson = async () => {
      calls += 1;
      return geo(19_500);
    };
    await generateRoundTrip({ lat: 39.47, lon: -0.37 }, 20_000, 0, fetchJson);
    expect(calls).toBe(1);
  });
});
