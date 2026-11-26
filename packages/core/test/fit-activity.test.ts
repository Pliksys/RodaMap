import { Decoder, Stream } from '@garmin/fitsdk';
import { describe, expect, it } from 'vitest';
import { encodeActivityFit, fitFileName } from '../src/fit/activity';
import { DEFAULT_PHYSICS } from '../src/physics/bike-model';
import { processRoute } from '../src/route/process';
import { RideEngine } from '../src/ride/ride-engine';

function ride(loop: boolean, seconds: number) {
  const route = processRoute(
    Array.from({ length: 21 }, (_, i) => ({ lat: 39.47 + (500 * i) / 20 / 111_195, lon: -0.38, ele: 10 + i })),
  );
  const e = new RideEngine({ route, physics: DEFAULT_PHYSICS, loop });
  e.start();
  const t0 = Date.UTC(2026, 10, 26, 18, 0, 0);
  for (let t = 0.1; t <= seconds + 1e-9; t += 0.1) {
    const p = Math.floor(t / 30) % 2 === 0 ? 280 : 150;
    e.tick(0.1, { powerW: p, cadenceRpm: 88, heartRateBpm: 145 }, t0 + t * 1000);
  }
  return e;
}

function decode(bytes: Uint8Array) {
  const stream = Stream.fromByteArray(bytes);
  const decoder = new Decoder(stream);
  expect(decoder.isFIT()).toBe(true);
  expect(decoder.checkIntegrity()).toBe(true);
  const { messages, errors } = decoder.read({ convertTypesToStrings: true });
  expect(errors).toEqual([]);
  return messages as unknown as Record<string, Record<string, unknown>[]>;
}

describe('encodeActivityFit', () => {
  it('genera un FIT válido de ciclismo virtual con records, laps y sesión', () => {
    const e = ride(true, 240);
    const samples = e.getSamples();
    const m = decode(encodeActivityFit({ samples, includePosition: true, ftpW: 250 }));

    expect(m.fileIdMesgs![0]!.type).toBe('activity');
    expect(m.recordMesgs).toHaveLength(samples.length);
    const s = m.sessionMesgs![0]!;
    expect(s.sport).toBe('cycling');
    expect(s.subSport).toBe('virtualActivity');
    expect(s.totalDistance as number).toBeCloseTo(samples.at(-1)!.distanceM - samples[0]!.distanceM, 0);
    expect(s.totalTimerTime as number).toBeCloseTo(240, 0);
    expect(s.avgPower as number).toBeGreaterThan(190);
    expect(s.avgPower as number).toBeLessThan(240);
    expect(s.normalizedPower as number).toBeGreaterThan(s.avgPower as number);
    expect(s.avgHeartRate).toBe(145);
    expect(s.avgCadence).toBe(88);
    expect(s.trainingStressScore as number).toBeGreaterThan(0);
    // Varias vueltas → varios laps que suman la distancia total.
    const laps = m.lapMesgs!;
    const lapsInRide = new Set(samples.map((x) => x.lap)).size;
    expect(laps).toHaveLength(lapsInRide);
    expect(lapsInRide).toBeGreaterThan(1);
    const lapDist = laps.reduce((acc, l) => acc + (l.totalDistance as number), 0);
    expect(lapDist).toBeCloseTo(s.totalDistance as number, 0);
    expect(s.numLaps).toBe(lapsInRide);
    expect(m.activityMesgs![0]!.numSessions).toBe(1);
  });

  it('GPS en semicírculos que vuelven a grados', () => {
    const e = ride(false, 30);
    const m = decode(encodeActivityFit({ samples: e.getSamples(), includePosition: true }));
    const r = m.recordMesgs![10]!;
    const sample = e.getSamples()[10]!;
    const deg = (v: unknown) => ((v as number) * 180) / 2 ** 31;
    expect(deg(r.positionLat)).toBeCloseTo(sample.lat, 6);
    expect(deg(r.positionLong)).toBeCloseTo(sample.lon, 6);
    expect(r.power).toBe(sample.powerW);
    expect(r.altitude as number).toBeCloseTo(sample.eleM, 0);
  });

  it('sin GPS para entrenos sin mapa', () => {
    const e = ride(false, 20);
    const m = decode(encodeActivityFit({ samples: e.getSamples(), includePosition: false }));
    expect(m.recordMesgs![5]!.positionLat).toBeUndefined();
    expect(m.recordMesgs![5]!.distance).toBeDefined();
  });

  it('rechaza actividades vacías y genera nombres seguros', () => {
    expect(() => encodeActivityFit({ samples: [], includePosition: true })).toThrow();
    const name = fitFileName("Alpe d'Huez · Sweet Spot 3×10", Date.UTC(2026, 0, 2, 9, 5));
    expect(name).toMatch(/^MapRide_2026-01-02_\d{4}_Alpe-d-Huez-Sweet-Spot-3-10\.fit$/);
  });
});
