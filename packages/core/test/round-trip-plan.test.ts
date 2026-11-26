import { describe, expect, it } from 'vitest';
import { DEFAULT_PHYSICS, steadyStateSpeed } from '../src/physics/bike-model';
import {
  distanceForDuration,
  estimateTimeForDistance,
  planRoundTrip,
  RoundTripError,
  scoreCandidate,
} from '../src/route/round-trip-plan';

const geo = (lengthM: number, ascentM: number) => ({
  features: [
    {
      properties: { 'track-length': String(lengthM), 'filtered ascend': String(ascentM) },
      geometry: { coordinates: [[-0.37, 39.47, 10], [-0.36, 39.48, 20], [-0.37, 39.47, 10]] },
    },
  ],
});
const param = (url: string, k: string) => Number(new RegExp(`${k}=(-?\\d+)`).exec(url)![1]);

describe('tiempo ↔ distancia', () => {
  const P = 180;
  it('en llano: distancia / velocidad de equilibrio', () => {
    const v = steadyStateSpeed(P, 0, DEFAULT_PHYSICS);
    expect(estimateTimeForDistance(30_000, 0, P, DEFAULT_PHYSICS)).toBeCloseTo(30_000 / v, 3);
  });
  it('el desnivel alarga el tiempo', () => {
    expect(estimateTimeForDistance(30_000, 600, P, DEFAULT_PHYSICS)).toBeGreaterThan(estimateTimeForDistance(30_000, 0, P, DEFAULT_PHYSICS));
  });
  it('distanceForDuration es la inversa', () => {
    for (const perKm of [0, 10, 22]) {
      const d = distanceForDuration(5400, perKm, P, DEFAULT_PHYSICS);
      expect(estimateTimeForDistance(d, (d / 1000) * perKm, P, DEFAULT_PHYSICS)).toBeCloseTo(5400, 0);
    }
    // 1 h 30 en llano a 180 W ≈ 40–50 km; en montaña, menos.
    const flat = distanceForDuration(5400, 3, P, DEFAULT_PHYSICS);
    expect(flat / 1000).toBeGreaterThan(40);
    expect(flat / 1000).toBeLessThan(50);
    expect(distanceForDuration(5400, 22, P, DEFAULT_PHYSICS)).toBeLessThan(flat);
  });
});

describe('scoreCandidate', () => {
  it('sin desnivel objetivo sólo cuenta la distancia', () => {
    expect(scoreCandidate({ lengthM: 22_000, ascentM: 900 }, { targetM: 20_000, targetAscentM: null })).toBeCloseTo(0.1);
  });
  it('con desnivel objetivo prefiere la que más se acerca', () => {
    const goal = { targetM: 20_000, targetAscentM: 400 };
    expect(scoreCandidate({ lengthM: 21_000, ascentM: 380 }, goal)).toBeLessThan(scoreCandidate({ lengthM: 20_000, ascentM: 50 }, goal));
  });
});

describe('planRoundTrip', () => {
  it('prueba varias direcciones y elige por desnivel', async () => {
    // El "terreno" sube hacia el oeste (dirección 240).
    const fetchJson = async (url: string) => {
      const r = param(url, 'roundTripDistance');
      const dir = param(url, 'direction');
      return geo(r * 5.7, dir >= 200 && dir <= 280 ? 500 : 60);
    };
    const res = await planRoundTrip({ lat: 39.47, lon: -0.37 }, { targetM: 20_000, targetAscentM: 450, directionDeg: 0 }, fetchJson);
    expect(res.directionDeg).toBe(240);
    expect(res.ascentM).toBe(500);
  });

  it('reintenta girando la dirección si el servidor falla', async () => {
    const seen: number[] = [];
    const fetchJson = async (url: string) => {
      const dir = param(url, 'direction');
      seen.push(dir);
      if (dir === 90) throw new Error('BRouter respondió 400: operation killed by thread-priority-watchdog');
      return geo(param(url, 'roundTripDistance') * 5.7, 100);
    };
    const res = await planRoundTrip({ lat: 39.47, lon: -0.37 }, { targetM: 20_000, targetAscentM: null, directionDeg: 90 }, fetchJson);
    expect(seen.slice(0, 2)).toEqual([90, 115]);
    expect(res.lengthM).toBeGreaterThan(0);
  });

  it('si fallan todas, error con el motivo', async () => {
    const fetchJson = async () => {
      throw new Error('BRouter respondió 400: target island detected');
    };
    await expect(
      planRoundTrip({ lat: 39.47, lon: -0.37 }, { targetM: 20_000, targetAscentM: null, directionDeg: 0 }, fetchJson, { retries: 1 }),
    ).rejects.toThrow(RoundTripError);
    await expect(
      planRoundTrip({ lat: 39.47, lon: -0.37 }, { targetM: 20_000, targetAscentM: null, directionDeg: 0 }, fetchJson, { retries: 1 }),
    ).rejects.toThrow(/target island/);
  });
});
