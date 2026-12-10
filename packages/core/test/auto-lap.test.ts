import { describe, expect, it } from 'vitest';
import { DEFAULT_PHYSICS } from '../src/physics/bike-model';
import { processRoute } from '../src/route/process';
import { RideEngine } from '../src/ride/ride-engine';
import { splitsFromSamples } from '../src/ride/laps';
import { Decoder, Stream } from '@garmin/fitsdk';
import { encodeActivityFit } from '../src/fit/activity';

// Ruta llana de 3 km.
const route = processRoute(
  Array.from({ length: 61 }, (_, i) => ({ lat: 39.47 + (3000 * i) / 60 / 111_195, lon: -0.38, ele: 10 })),
);

function ride(e: RideEngine, seconds: number, t0 = 0) {
  e.start();
  for (let t = 0.1; t <= seconds + 1e-9; t += 0.1) e.tick(0.1, { powerW: 250, cadenceRpm: 90, heartRateBpm: 140 }, t0 + t * 1000);
}

describe('vueltas automáticas', () => {
  it('cierra una vuelta cada tantos metros con su tiempo y su potencia', () => {
    const e = new RideEngine({ route, physics: DEFAULT_PHYSICS, autoLapM: 1000 });
    ride(e, 220);
    const s = e.snapshot();
    expect(s.distanceM).toBeGreaterThan(2000);
    expect(s.split).toBe(Math.floor(s.distanceM / 1000) + 1);
    expect(s.lastSplit!.index).toBe(s.split - 1);
    expect(s.lastSplit!.distanceM).toBeCloseTo(1000, 6);
    expect(s.lastSplit!.avgPowerW).toBeCloseTo(250, 6);
    expect(s.splitDistanceM).toBeCloseTo(s.distanceM - (s.split - 1) * 1000, 6);

    const splits = splitsFromSamples(e.getSamples());
    expect(splits).toHaveLength(s.split);
    expect(splits[1]!.distanceM).toBeGreaterThan(990);
    expect(splits[1]!.distanceM).toBeLessThan(1010);
    expect(splits.reduce((a, x) => a + x.timeS, 0)).toBeCloseTo(e.getSamples().at(-1)!.elapsedS - e.getSamples()[0]!.elapsedS, 6);
  });

  it('sin vuelta automática, las vueltas son las del circuito', () => {
    const e = new RideEngine({ route, physics: DEFAULT_PHYSICS, loop: true });
    ride(e, 500);
    const s = e.snapshot();
    expect(s.lap).toBeGreaterThan(1);
    expect(s.split).toBe(s.lap);
    expect(Math.abs(s.lastSplit!.distanceM - route.totalDistanceM)).toBeLessThan(5);
  });

  it('se puede cambiar a mitad y se conserva al continuar', () => {
    const a = new RideEngine({ route, physics: DEFAULT_PHYSICS });
    ride(a, 60);
    expect(a.snapshot().split).toBe(1);
    a.setAutoLap(500);
    ride(a, 60, 60_000);
    const before = a.snapshot();
    expect(before.split).toBeGreaterThan(1);

    const b = new RideEngine({ route, physics: DEFAULT_PHYSICS, autoLapM: 500 });
    b.restore(JSON.parse(JSON.stringify(a.exportState())));
    const after = b.snapshot();
    expect(after.split).toBe(before.split);
    expect(after.splitDistanceM).toBeCloseTo(before.splitDistanceM, 6);
    expect(after.lastSplit).toEqual(before.lastSplit);
  });

  it('el .fit lleva un lap por vuelta', () => {
    const e = new RideEngine({ route, physics: DEFAULT_PHYSICS, autoLapM: 1000 });
    ride(e, 300);
    const bytes = encodeActivityFit({ samples: e.getSamples(), includePosition: true, ftpW: 250 });
    const { messages } = new Decoder(Stream.fromByteArray(bytes)).read({ convertTypesToStrings: true });
    const laps = messages.lapMesgs as Record<string, number>[];
    expect(laps).toHaveLength(e.snapshot().split);
    expect(laps[0]!.totalDistance).toBeGreaterThan(990);
    expect(laps[0]!.totalDistance).toBeLessThan(1010);
    expect((messages.sessionMesgs as Record<string, number>[])[0]!.numLaps).toBe(laps.length);
  });
});
