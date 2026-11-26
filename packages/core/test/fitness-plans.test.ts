import { describe, expect, it } from 'vitest';
import { LIBRARY } from '../src/workout/library';
import { dailyTss, fitnessSeries, formLabel } from '../src/stats/fitness';
import { allTimeRecords, newRecords, powerBests } from '../src/stats/records';
import { planProgress, planSchedule, PLANS, sessionStatus } from '../src/plans/plans';

const day = (y: number, m: number, d: number, h = 18) => new Date(y, m - 1, d, h).getTime();

describe('curva de forma', () => {
  it('TSS diario agrupado por día local', () => {
    const m = dailyTss([
      { startedAt: day(2026, 11, 2, 9), tss: 50 },
      { startedAt: day(2026, 11, 2, 19), tss: 30 },
      { startedAt: day(2026, 11, 3), tss: null },
    ]);
    expect([...m.values()]).toEqual([80]);
  });

  it('con 100 TSS diarios, ATL sube más rápido que CTL y TSB es negativo', () => {
    const from = day(2026, 1, 1);
    const tss = new Map<number, number>();
    const days = fitnessSeries(new Map(), from, day(2026, 1, 60));
    for (const d of days) tss.set(d.day, 100);
    const s = fitnessSeries(tss, from, day(2026, 1, 60));
    const d7 = s[6]!;
    expect(d7.atl).toBeGreaterThan(d7.ctl);
    expect(s.at(-1)!.ctl).toBeGreaterThan(70);
    expect(s.at(-1)!.atl).toBeCloseTo(100, 0);
    expect(s.at(-1)!.tsb).toBeLessThan(0);
  });

  it('tras descansar la forma (TSB) se vuelve positiva', () => {
    const tss = new Map<number, number>();
    const base = fitnessSeries(new Map(), day(2026, 1, 1), day(2026, 2, 28));
    base.slice(0, 45).forEach((d) => tss.set(d.day, 90));
    const s = fitnessSeries(tss, day(2026, 1, 1), day(2026, 2, 28));
    expect(s.at(-1)!.tsb).toBeGreaterThan(5);
    expect(formLabel(s.at(-1)!.tsb).tone).toBe('fresh');
    expect(formLabel(-20).label).toBe('Cargado');
  });
});

describe('récords de potencia', () => {
  const sprint = [...new Array(600).fill(200), ...new Array(5).fill(900), ...new Array(1200).fill(260)];

  it('mejores medias por ventana', () => {
    const b = powerBests(sprint);
    expect(b[5]).toBe(900);
    expect(b[1200]).toBe(263); // la mejor ventana de 20′ incluye el sprint
    expect(b[3600]).toBeUndefined();
  });

  it('récords absolutos y nuevos récords', () => {
    const rec = allTimeRecords([
      { id: 'a', startedAt: 1, bests: { 5: 800, 60: 400 } },
      { id: 'b', startedAt: 2, bests: { 5: 750, 60: 420, 300: 300 } },
      { id: 'c', startedAt: 3, bests: null },
    ]);
    expect(rec[5]).toMatchObject({ watts: 800, activityId: 'a' });
    expect(rec[60]).toMatchObject({ watts: 420, activityId: 'b' });
    expect(newRecords({ 5: 810, 60: 400, 1200: 250 }, rec)).toEqual([
      { window: 5, watts: 810, previous: 800 },
      { window: 1200, watts: 250, previous: null },
    ]);
  });
});

describe('planes', () => {
  it('todos los entrenos de los planes existen en la biblioteca', () => {
    const ids = new Set(LIBRARY.map((w) => w.id));
    for (const p of PLANS) {
      for (const wk of p.weeks) for (const d of wk.days) expect(ids.has(d.workoutId), `${p.id}: ${d.workoutId}`).toBe(true);
      expect(p.weeks.every((wk) => wk.days.length <= p.sessionsPerWeek)).toBe(true);
    }
  });

  it('calendario desde un miércoles: omite el martes de la semana 1', () => {
    const plan = PLANS.find((p) => p.id === 'base-4')!;
    const s = planSchedule(plan, day(2026, 11, 25)); // miércoles
    expect(s[0]).toMatchObject({ week: 1, dow: 3 }); // jueves
    expect(new Date(s[0]!.day).getDate()).toBe(26);
    expect(s.length).toBe(4 * 3 - 1);
    expect(s.at(-1)!.week).toBe(4);
  });

  it('estado de las sesiones y progreso', () => {
    const plan = PLANS.find((p) => p.id === 'mant-2')!;
    const s = planSchedule(plan, day(2026, 11, 23)); // lunes
    const tue = s[0]!; // martes 24
    const sat = s[1]!; // sábado 28
    const acts = [{ startedAt: day(2026, 11, 24), workoutId: 'lib:ss-3x10' }];
    const now = day(2026, 11, 26);
    const match = (id: string) => `lib:${id}`;
    expect(sessionStatus(tue, acts, now, match)).toBe('done');
    expect(sessionStatus(sat, acts, now, match)).toBe('upcoming');
    expect(sessionStatus(sat, acts, day(2026, 11, 28, 8), match)).toBe('today');
    expect(sessionStatus(sat, acts, day(2026, 11, 30), match)).toBe('missed');
    expect(planProgress(s, acts, now, match)).toEqual({ done: 1, total: 8, finished: false });
  });
});
