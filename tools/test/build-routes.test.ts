import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseGpx, processRoute } from '@mapride/core';
import { compactPoints, toGpx, type BuiltinRoute } from '../build-routes';

describe('toGpx', () => {
  it('genera un GPX que el parser lee de vuelta', () => {
    const xml = toGpx('A & B', 'desc', [
      [-0.4, 39, 10],
      [-0.4, 39.001, 12.34],
      [-0.4, 39.002],
    ]);
    const r = parseGpx(xml);
    expect(r.name).toBe('A & B');
    expect(r.points).toEqual([
      { lat: 39, lon: -0.4, ele: 10 },
      { lat: 39.001, lon: -0.4, ele: 12.3 },
      { lat: 39.002, lon: -0.4 },
    ]);
  });

  it('compactPoints redondea y conserva la ausencia de elevación', () => {
    expect(compactPoints([{ lat: 1.23456789, lon: 2, ele: 3.456 }, { lat: 1, lon: 2 }])).toEqual([
      [1.234568, 2, 3.5],
      [1, 2, null],
    ]);
  });
});

describe('rutas precargadas', () => {
  const routes = JSON.parse(
    readFileSync(join(__dirname, '../../apps/mobile/src/data/builtin-routes.json'), 'utf8'),
  ) as BuiltinRoute[];

  it('hay rutas y todas tienen ids únicos', () => {
    expect(routes.length).toBeGreaterThan(0);
    expect(new Set(routes.map((r) => r.id)).size).toBe(routes.length);
  });

  it.each(routes.map((r) => [r.id, r] as const))('%s se procesa con valores plausibles', (_id, r) => {
    const processed = processRoute(r.points.map(([lat, lon, ele]) => ({ lat, lon, ele: ele ?? undefined })));
    expect(processed.totalDistanceM).toBeGreaterThan(1000);
    expect(processed.hasElevation).toBe(true);
    expect(Math.max(...processed.grade.map(Math.abs))).toBeLessThanOrEqual(0.25);
  });
});
