import { describe, expect, it } from 'vitest';
import { DEFAULT_PHYSICS, steadyStateSpeed } from '../src/physics/bike-model';
import { estimateRideTimeS } from '../src/route/estimate';
import { startOfWeek, streakDays, trainingStressScore, weekSummary } from '../src/stats/weekly';

const local = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).getTime();

describe('estimateRideTimeS', () => {
  it('en llano coincide con distancia / velocidad de equilibrio', () => {
    const v = steadyStateSpeed(200, 0, DEFAULT_PHYSICS);
    const t = estimateRideTimeS([{ d: 0, e: 0 }, { d: 10_000, e: 0 }], 200, DEFAULT_PHYSICS);
    expect(t).toBeCloseTo(10_000 / v, 6);
  });
  it('una subida tarda más que el llano', () => {
    const flat = estimateRideTimeS([{ d: 0, e: 0 }, { d: 5000, e: 0 }], 250, DEFAULT_PHYSICS);
    const climb = estimateRideTimeS([{ d: 0, e: 0 }, { d: 5000, e: 400 }], 250, DEFAULT_PHYSICS);
    expect(climb).toBeGreaterThan(flat * 2);
  });
});

describe('weekly', () => {
  it('la semana empieza el lunes', () => {
    const wed = local(2026, 11, 25); // miércoles
    expect(new Date(startOfWeek(wed)).getDay()).toBe(1);
    expect(new Date(startOfWeek(wed)).getDate()).toBe(23);
    const sun = local(2026, 11, 29);
    expect(new Date(startOfWeek(sun)).getDate()).toBe(23);
  });

  it('TSS de 1 h a FTP = 100', () => {
    expect(trainingStressScore(3600, 250, 250)).toBeCloseTo(100, 6);
    expect(trainingStressScore(3600, null, 250)).toBe(0);
  });

  it('suma sólo la semana actual y reparte por días', () => {
    const now = local(2026, 11, 26);
    const s = weekSummary(
      [
        { startedAt: local(2026, 11, 23), elapsedS: 3600, distanceM: 30_000, ascentM: 300, avgPowerW: 200 },
        { startedAt: local(2026, 11, 25), elapsedS: 1800, distanceM: 15_000, ascentM: 100, avgPowerW: 250 },
        { startedAt: local(2026, 11, 20), elapsedS: 9999, distanceM: 1, ascentM: 1, avgPowerW: 100 }, // semana anterior
      ],
      now,
      250,
    );
    expect(s.activities).toBe(2);
    expect(s.elapsedS).toBe(5400);
    expect(s.distanceM).toBe(45_000);
    expect(s.kJ).toBeCloseTo(720 + 450, 6);
    expect(s.tss).toBeCloseTo(64 + 50, 6);
    expect(s.days.map((d) => d.elapsedS)).toEqual([3600, 0, 1800, 0, 0, 0, 0]);
  });

  it('racha de días consecutivos', () => {
    const now = local(2026, 11, 26);
    expect(streakDays([local(2026, 11, 26), local(2026, 11, 25), local(2026, 11, 24), local(2026, 11, 22)], now)).toBe(3);
    // hoy aún sin entrenar: cuenta desde ayer
    expect(streakDays([local(2026, 11, 25), local(2026, 11, 24)], now)).toBe(2);
    expect(streakDays([local(2026, 11, 20)], now)).toBe(0);
  });
});
