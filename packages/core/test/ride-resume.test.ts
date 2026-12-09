import { describe, expect, it } from 'vitest';
import { DEFAULT_PHYSICS } from '../src/physics/bike-model';
import { processRoute } from '../src/route/process';
import { RideEngine, summarizeRideState } from '../src/ride/ride-engine';
import { WorkoutEngine } from '../src/workout/engine';

const route = processRoute(
  Array.from({ length: 41 }, (_, i) => ({ lat: 39.47 + (2000 * i) / 40 / 111_195, lon: -0.38, ele: 10 + i / 2 })),
);

function ride(e: RideEngine, seconds: number, t0: number) {
  e.start();
  for (let t = 0.1; t <= seconds + 1e-9; t += 0.1) e.tick(0.1, { powerW: 200, cadenceRpm: 90, heartRateBpm: 140 }, t0 + t * 1000);
}

describe('continuar una ruta guardada', () => {
  it('sigue en el mismo punto, con las mismas muestras y medias', () => {
    const a = new RideEngine({ route, physics: DEFAULT_PHYSICS });
    ride(a, 60, 0);
    // Pasa por JSON, como en el archivo del móvil.
    const saved = JSON.parse(JSON.stringify(a.exportState()));

    const b = new RideEngine({ route, physics: DEFAULT_PHYSICS });
    b.restore(saved);
    expect(b.getStatus()).toBe('paused');
    expect(b.snapshot().positionM).toBeCloseTo(a.snapshot().positionM, 6);
    expect(b.summary()).toEqual(a.summary());
    expect(b.getSamples()).toHaveLength(a.getSamples().length);
    expect(summarizeRideState(saved)).toEqual(a.summary());

    // Al seguir, las muestras continúan y el tiempo no vuelve a empezar.
    ride(b, 10, 100_000);
    expect(b.getSamples().length).toBe(a.getSamples().length + 10);
    expect(b.summary().elapsedS).toBeCloseTo(70, 5);
    expect(b.getSamples().at(-1)!.distanceM).toBeGreaterThan(a.getSamples().at(-1)!.distanceM);
  });

  it('el entreno sigue en el mismo paso y con la misma intensidad', () => {
    const w = { name: 'x', format: 'mapride' as const, steps: [
      { durationS: 60, target: { kind: 'watts' as const, start: 150, end: 150 }, intensity: 'active' as const },
      { durationS: 60, target: { kind: 'watts' as const, start: 200, end: 200 }, intensity: 'active' as const },
    ] };
    const a = new WorkoutEngine(w, 250);
    a.adjustIntensity(0.1);
    a.tick(75);
    const b = new WorkoutEngine(w, 250);
    b.restore(JSON.parse(JSON.stringify(a.exportState())));
    expect(b.state()).toEqual(a.state());
    expect(b.state().stepIndex).toBe(1);
  });
});
