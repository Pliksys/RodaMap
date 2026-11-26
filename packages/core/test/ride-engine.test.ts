import { describe, expect, it } from 'vitest';
import { DEFAULT_PHYSICS, steadyStateSpeed } from '../src/physics/bike-model';
import { processRoute } from '../src/route/process';
import { RideEngine } from '../src/ride/ride-engine';
import type { SensorReadings } from '../src/devices/types';

const flat = (lengthM: number) =>
  processRoute(
    Array.from({ length: 101 }, (_, i) => ({ lat: 39 + (lengthM * i) / 100 / 111_195, lon: -0.4, ele: 50 })),
  );

const climb = (lengthM: number, grade: number) =>
  processRoute(
    Array.from({ length: 101 }, (_, i) => {
      const d = (lengthM * i) / 100;
      return { lat: 39 + d / 111_195, lon: -0.4, ele: 100 + d * grade };
    }),
  );

const readings = (powerW: number, extra: Partial<SensorReadings> = {}): SensorReadings => ({
  powerW,
  cadenceRpm: 90,
  heartRateBpm: 140,
  ...extra,
});

function run(engine: RideEngine, seconds: number, r: SensorReadings, dt = 0.1) {
  const t0 = 1_700_000_000_000;
  let t = 0;
  let snap = engine.snapshot();
  while (t < seconds - 1e-9 && engine.getStatus() !== 'finished') {
    t += dt;
    snap = engine.tick(dt, r, t0 + t * 1000);
  }
  return snap;
}

describe('RideEngine', () => {
  it('no avanza hasta empezar ni durante la pausa', () => {
    const e = new RideEngine({ route: flat(5000), physics: DEFAULT_PHYSICS });
    run(e, 5, readings(200));
    expect(e.snapshot().distanceM).toBe(0);
    e.start();
    run(e, 5, readings(200));
    const d = e.snapshot().distanceM;
    expect(d).toBeGreaterThan(0);
    e.pause();
    run(e, 5, readings(200));
    expect(e.snapshot().distanceM).toBe(d);
    expect(e.snapshot().elapsedS).toBeCloseTo(5, 6);
  });

  it('alcanza la velocidad de equilibrio del modelo físico', () => {
    const e = new RideEngine({ route: flat(20_000), physics: DEFAULT_PHYSICS, airDensityFromAltitude: false });
    e.start();
    const s = run(e, 240, readings(200));
    expect(s.speedMs).toBeCloseTo(steadyStateSpeed(200, 0, DEFAULT_PHYSICS), 2);
  });

  it('acumula desnivel y lee la pendiente de la ruta', () => {
    const e = new RideEngine({ route: climb(1000, 0.08), physics: DEFAULT_PHYSICS });
    e.start();
    const s = run(e, 30, readings(300));
    expect(e.currentGrade()).toBeCloseTo(0.08, 2);
    expect(s.ascentM).toBeCloseTo(s.distanceM * 0.08, 0);
  });

  it('termina al llegar al final de la ruta', () => {
    const e = new RideEngine({ route: flat(300), physics: DEFAULT_PHYSICS });
    e.start();
    const s = run(e, 600, readings(250));
    expect(s.status).toBe('finished');
    expect(s.distanceM).toBeCloseTo(300, 0);
    expect(s.progress).toBeCloseTo(1, 3);
    expect(s.remainingM).toBeCloseTo(0, 3);
  });

  it('graba una muestra por segundo con los datos de sensores', () => {
    const e = new RideEngine({ route: flat(10_000), physics: DEFAULT_PHYSICS });
    e.start();
    run(e, 10, readings(180, { heartRateBpm: 150 }));
    const samples = e.getSamples();
    expect(samples).toHaveLength(11); // t = 0..10
    expect(samples[3]!.elapsedS).toBeCloseTo(3, 6);
    expect(samples[5]!.powerW).toBe(180);
    expect(samples[5]!.heartRateBpm).toBe(150);
    expect(samples[10]!.timestampMs - samples[0]!.timestampMs).toBeCloseTo(9900, -2);
  });

  it('calcula medias ponderadas por tiempo y tolera sensores ausentes', () => {
    const e = new RideEngine({ route: flat(10_000), physics: DEFAULT_PHYSICS });
    e.start();
    run(e, 10, readings(100, { heartRateBpm: null, cadenceRpm: null }));
    run(e, 10, readings(300, { heartRateBpm: null, cadenceRpm: null }));
    const sum = e.summary();
    expect(sum.avgPowerW).toBeCloseTo(200, 6);
    expect(sum.maxPowerW).toBe(300);
    expect(sum.avgHeartRateBpm).toBeNull();
    expect(sum.avgCadenceRpm).toBeNull();
    expect(sum.avgSpeedMs).toBeCloseTo(sum.distanceM / sum.elapsedS, 9);
  });

  it('potencia nula equivale a 0 W', () => {
    const e = new RideEngine({ route: flat(1000), physics: DEFAULT_PHYSICS });
    e.start();
    const s = run(e, 5, { powerW: null, cadenceRpm: null, heartRateBpm: null });
    expect(s.distanceM).toBe(0);
  });

  it('puede empezar a mitad de ruta', () => {
    const e = new RideEngine({ route: flat(1000), physics: DEFAULT_PHYSICS, startDistanceM: 400 });
    expect(e.snapshot().positionM).toBe(400);
    expect(e.snapshot().distanceM).toBe(0);
    expect(e.summary().distanceM).toBe(0);
  });

  it('en circuito da vueltas sin terminar y acumula distancia', () => {
    const e = new RideEngine({ route: flat(300), physics: DEFAULT_PHYSICS, loop: true });
    e.start();
    const s = run(e, 120, readings(250));
    expect(s.status).toBe('riding');
    expect(s.lap).toBeGreaterThanOrEqual(3);
    expect(s.distanceM).toBeGreaterThan(900);
    expect(s.positionM).toBeLessThan(300);
    expect(s.distanceM).toBeCloseTo((s.lap - 1) * e.route.totalDistanceM + s.positionM, 3);
    expect(e.getLapStarts()).toHaveLength(s.lap);
    expect(e.getSamples().at(-1)!.lap).toBe(s.lap);
  });

  it('en circuito no cuenta como desnivel el salto del final al inicio', () => {
    // Bajada de 1 km al 5 %: sin pedalear se baja sola; al volver arriba no debe sumar desnivel.
    const down = processRoute(
      Array.from({ length: 101 }, (_, i) => {
        const d = (1000 * i) / 100;
        return { lat: 39 + d / 111_195, lon: -0.4, ele: 200 - d * 0.05 };
      }),
    );
    const e = new RideEngine({ route: down, physics: DEFAULT_PHYSICS, loop: true });
    e.start();
    const s = run(e, 200, readings(150));
    expect(s.lap).toBeGreaterThan(1);
    expect(s.ascentM).toBeLessThan(1);
  });
});

