import { describe, expect, it } from 'vitest';
import { haversineDistance, initialBearing, shortestAngleDelta, smoothBearing } from '../src/util/geo';

describe('geo', () => {
  it('haversine: 1° de latitud ≈ 111.2 km', () => {
    expect(haversineDistance({ lat: 39, lon: -0.4 }, { lat: 40, lon: -0.4 })).toBeCloseTo(111_195, -2);
  });

  it('rumbos cardinales', () => {
    const o = { lat: 39.47, lon: -0.38 };
    expect(initialBearing(o, { lat: 39.48, lon: -0.38 })).toBeCloseTo(0, 3);
    expect(initialBearing(o, { lat: 39.47, lon: -0.37 })).toBeCloseTo(90, 1);
    expect(initialBearing(o, { lat: 39.46, lon: -0.38 })).toBeCloseTo(180, 3);
    expect(initialBearing(o, { lat: 39.47, lon: -0.39 })).toBeCloseTo(270, 1);
  });

  it('diferencia angular más corta cruzando el norte', () => {
    expect(shortestAngleDelta(350, 10)).toBe(20);
    expect(shortestAngleDelta(10, 350)).toBe(-20);
    expect(shortestAngleDelta(0, 180)).toBe(180);
  });

  it('el suavizado de rumbo gira por el camino corto', () => {
    const b = smoothBearing(355, 5, 1, 1);
    expect(b === 0 || b > 355 || b < 5).toBe(true);
    expect(smoothBearing(90, 120, 100, 1)).toBeCloseTo(120, 3);
  });
});
