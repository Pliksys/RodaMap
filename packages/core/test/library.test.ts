import { describe, expect, it } from 'vitest';
import { blockDurationS, blocksToSteps, validateBlocks, workoutFromBlocks, type WorkoutBlock } from '../src/workout/blocks';
import { bestAveragePower, estimateFtp } from '../src/workout/ftp-test';
import { LIBRARY, WORKOUT_CATEGORIES } from '../src/workout/library';
import { totalDurationS, workoutMetrics } from '../src/workout/model';
import { filterWorkouts, normalizeText } from '../src/workout/search';

describe('bloques', () => {
  const blocks: WorkoutBlock[] = [
    { type: 'warmup', durationS: 600, from: 0.4, to: 0.7 },
    { type: 'intervals', reps: 3, onS: 300, onPower: 1.1, offS: 120, offPower: 0.5 },
    { type: 'steady', durationS: 300, power: 0.65 },
    { type: 'free', durationS: 60 },
    { type: 'cooldown', durationS: 300, from: 0.6, to: 0.4 },
  ];

  it('expande series y conserva tipos', () => {
    const steps = blocksToSteps(blocks);
    expect(steps).toHaveLength(1 + 6 + 1 + 1 + 1);
    expect(steps[1]).toMatchObject({ durationS: 300, target: { kind: 'ftp', start: 1.1, end: 1.1 }, repeat: { index: 1, of: 3 } });
    expect(steps[2]!.intensity).toBe('rest');
    expect(steps[8]!.target).toEqual({ kind: 'free' });
    expect(steps[0]!.intensity).toBe('warmup');
  });

  it('en vatios', () => {
    const steps = blocksToSteps([{ type: 'steady', durationS: 60, power: 250 }], 'watts');
    expect(steps[0]!.target).toEqual({ kind: 'watts', start: 250, end: 250 });
  });

  it('series sin recuperación no crean pasos vacíos', () => {
    expect(blocksToSteps([{ type: 'intervals', reps: 4, onS: 30, onPower: 1.5, offS: 0, offPower: 0 }])).toHaveLength(4);
  });

  it('duración de bloques', () => {
    expect(blocks.map(blockDurationS)).toEqual([600, 1260, 300, 60, 300]);
    expect(totalDurationS(workoutFromBlocks('x', blocks, 'ftp'))).toBe(2520);
  });

  it('valida nombre, bloques, potencias y repeticiones', () => {
    expect(validateBlocks('Mi entreno', blocks, 'ftp')).toEqual([]);
    expect(validateBlocks('', [], 'ftp')).toHaveLength(2);
    expect(validateBlocks('x', [{ type: 'steady', durationS: 0, power: 5 }], 'ftp')).toHaveLength(2);
    expect(validateBlocks('x', [{ type: 'intervals', reps: 0, onS: 10, onPower: 1, offS: 10, offPower: 0.5 }], 'ftp')).toHaveLength(2); // duración 0 y repeticiones
    expect(validateBlocks('x', [{ type: 'steady', durationS: 60, power: 300 }], 'watts')).toEqual([]);
  });
});

describe('biblioteca', () => {
  it('cubre todos los tipos con ids únicos', () => {
    expect(LIBRARY.length).toBeGreaterThanOrEqual(20);
    expect(new Set(LIBRARY.map((w) => w.id)).size).toBe(LIBRARY.length);
    for (const c of WORKOUT_CATEGORIES) expect(LIBRARY.some((w) => w.category === c)).toBe(true);
  });

  it('duraciones e intensidades razonables por tipo', () => {
    for (const w of LIBRARY) {
      const m = workoutMetrics(w, 250);
      expect(m.durationS).toBeGreaterThan(20 * 60);
      expect(m.durationS).toBeLessThan(2 * 3600);
      if (w.category === 'Recuperación') expect(m.intensityFactor).toBeLessThan(0.6);
      if (w.category === 'Resistencia (Z2)') expect(m.intensityFactor).toBeLessThan(0.75);
      if (w.category === 'Umbral' || w.category === 'VO2max') expect(m.intensityFactor).toBeGreaterThan(0.75);
    }
  });

  it('los tests están marcados', () => {
    expect(LIBRARY.find((w) => w.id === 'test-ramp')!.test).toBe('ramp');
    expect(LIBRARY.find((w) => w.id === 'test-ftp20')!.test).toBe('ftp20');
  });
});

describe('test de FTP', () => {
  it('mejor media en ventana', () => {
    expect(bestAveragePower([100, 200, 300, 200, 100], 2)).toBe(250);
    expect(bestAveragePower([100, null, 100], 3)).toBeCloseTo(66.67, 1);
    expect(bestAveragePower([100], 2)).toBeNull();
  });

  it('rampa: 75 % del mejor minuto', () => {
    const data = [...new Array(300).fill(150), ...new Array(60).fill(400), ...new Array(30).fill(50)];
    expect(estimateFtp('ramp', data)).toEqual({ ftpW: 300, basisW: 400, basis: 'best1min' });
  });

  it('20′: 95 % de la mejor media de 20 minutos', () => {
    const data = [...new Array(600).fill(120), ...new Array(1200).fill(280), ...new Array(300).fill(100)];
    expect(estimateFtp('ftp20', data)).toEqual({ ftpW: 266, basisW: 280, basis: 'best20min' });
    expect(estimateFtp('ftp20', new Array(600).fill(300))).toBeNull();
  });
});

describe('buscador', () => {
  it('normaliza tildes', () => {
    expect(normalizeText('Recuperación ÁGIL')).toBe('recuperacion agil');
  });

  it('filtra por texto, tipo, duración y TSS', () => {
    expect(filterWorkouts(LIBRARY, { query: 'sweet' }, 250).every((w) => w.category === 'Sweet Spot')).toBe(true);
    expect(filterWorkouts(LIBRARY, { query: 'recuperacion' }, 250).length).toBeGreaterThan(0);
    expect(filterWorkouts(LIBRARY, { category: 'VO2max' }, 250)).toHaveLength(3);
    const short = filterWorkouts(LIBRARY, { maxMinutes: 45 }, 250);
    expect(short.length).toBeGreaterThan(0);
    expect(short.every((w) => workoutMetrics(w, 250).durationS <= 45 * 60)).toBe(true);
    const hard = filterWorkouts(LIBRARY, { minTss: 70 }, 250);
    expect(hard.every((w) => workoutMetrics(w, 250).tss >= 70)).toBe(true);
    expect(filterWorkouts(LIBRARY, { query: 'zzz-no-existe' }, 250)).toEqual([]);
  });
});

describe('stepsToBlocks', () => {
  it('ida y vuelta conserva la duración y los objetivos', async () => {
    const { stepsToBlocks } = await import('../src/workout/blocks');
    const lib = LIBRARY.find((w) => w.id === 'ss-3x10')!;
    const { blocks, unit } = stepsToBlocks(lib.steps);
    expect(unit).toBe('ftp');
    const back = blocksToSteps(blocks, unit);
    expect(back.map((s) => [s.durationS, s.target])).toEqual(lib.steps.map((s) => [s.durationS, s.target]));
  });
});
