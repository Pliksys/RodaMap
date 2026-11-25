import { describe, expect, it } from 'vitest';
import {
  elevationProfile,
  movingAverage,
  processRoute,
  routeStateAt,
  routeToLineString,
  RouteProcessingError,
} from '../src/route/process';
import type { RawRoutePoint } from '../src/route/types';

/** Recta hacia el norte de `lengthM` con pendiente constante. */
function straightClimb(lengthM: number, grade: number, n = 50): RawRoutePoint[] {
  const degPerM = 1 / 111_195;
  return Array.from({ length: n + 1 }, (_, i) => {
    const d = (lengthM * i) / n;
    return { lat: 39 + d * degPerM, lon: -0.4, ele: 100 + d * grade };
  });
}

describe('processRoute', () => {
  it('remuestrea a paso fijo conservando la distancia total', () => {
    const r = processRoute(straightClimb(1005, 0.05));
    expect(r.totalDistanceM).toBeCloseTo(1005, 0);
    expect(r.dist[1]! - r.dist[0]!).toBe(10);
    expect(r.dist[r.dist.length - 1]).toBeCloseTo(r.totalDistanceM, 6);
    expect(r.lat).toHaveLength(r.dist.length);
  });

  it('calcula pendiente y desnivel en una rampa constante', () => {
    const r = processRoute(straightClimb(2000, 0.07));
    const mid = Math.floor(r.grade.length / 2);
    expect(r.grade[mid]).toBeCloseTo(0.07, 3);
    expect(r.totalAscentM).toBeGreaterThan(135);
    expect(r.totalAscentM).toBeLessThan(141);
    expect(r.totalDescentM).toBeCloseTo(0, 6);
    expect(r.hasElevation).toBe(true);
  });

  it('recorta pendientes absurdas', () => {
    const pts = straightClimb(500, 0);
    pts[25] = { ...pts[25]!, ele: 400 }; // pico de ruido de 300 m
    const r = processRoute(pts, { maxAbsGrade: 0.25 });
    expect(Math.max(...r.grade.map(Math.abs))).toBeLessThanOrEqual(0.25);
  });

  it('rellena elevaciones ausentes interpolando', () => {
    const pts: RawRoutePoint[] = [
      { lat: 39, lon: -0.4, ele: 0 },
      { lat: 39.001, lon: -0.4 },
      { lat: 39.002, lon: -0.4, ele: 20 },
    ];
    const r = processRoute(pts, { smoothingWindowM: 0 });
    const mid = routeStateAt(r, r.totalDistanceM / 2);
    expect(mid.eleM).toBeCloseTo(10, 0);
  });

  it('marca hasElevation=false si no hay ninguna elevación', () => {
    const r = processRoute([
      { lat: 39, lon: -0.4 },
      { lat: 39.01, lon: -0.4 },
    ]);
    expect(r.hasElevation).toBe(false);
    expect(r.totalAscentM).toBe(0);
  });

  it('elimina duplicados y falla con menos de dos puntos distintos', () => {
    expect(() =>
      processRoute([
        { lat: 39, lon: -0.4 },
        { lat: 39, lon: -0.4 },
      ]),
    ).toThrow(RouteProcessingError);
  });

  it('funciona con rutas más cortas que el paso', () => {
    const r = processRoute(straightClimb(6, 0));
    expect(r.dist).toEqual([0, r.totalDistanceM]);
  });

  it('calcula el bbox', () => {
    const r = processRoute(straightClimb(1000, 0));
    const [w, s, e, n] = r.bbox;
    expect(w).toBeCloseTo(-0.4, 9);
    expect(e).toBeCloseTo(-0.4, 9);
    expect(s).toBeCloseTo(39, 9);
    expect(n).toBeGreaterThan(39.008);
  });
});

describe('routeStateAt', () => {
  const r = processRoute(straightClimb(1000, 0.05));

  it('interpola posición y elevación', () => {
    const s = routeStateAt(r, 500);
    expect(s.distanceM).toBe(500);
    expect(s.lat).toBeCloseTo(39 + 500 / 111_195, 6);
    expect(s.eleM).toBeCloseTo(125, 0);
    expect(s.bearingDeg).toBeCloseTo(0, 1);
  });

  it('recorta fuera de rango y mantiene rumbo al final', () => {
    expect(routeStateAt(r, -5).distanceM).toBe(0);
    const end = routeStateAt(r, 99_999);
    expect(end.distanceM).toBeCloseTo(r.totalDistanceM, 6);
    expect(end.bearingDeg).toBeCloseTo(0, 1);
  });
});

describe('utilidades', () => {
  it('movingAverage conserva extremos y rampas lineales', () => {
    expect(movingAverage([0, 0, 9, 0, 0], 1)).toEqual([0, 3, 3, 3, 0]);
    expect(movingAverage([0, 1, 2, 3, 4, 5], 2)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(movingAverage([1, 2, 3], 0)).toEqual([1, 2, 3]);
  });

  it('LineString en orden [lon, lat]', () => {
    const r = processRoute(straightClimb(100, 0));
    expect(routeToLineString(r).coordinates[0]).toEqual([-0.4, 39]);
  });

  it('perfil reducido incluye el final', () => {
    const r = processRoute(straightClimb(10_000, 0.02));
    const prof = elevationProfile(r, 100);
    expect(prof.length).toBeLessThanOrEqual(101);
    expect(prof[prof.length - 1]!.d).toBeCloseTo(r.totalDistanceM, 6);
  });
});
