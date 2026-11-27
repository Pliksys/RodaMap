import { describe, expect, it } from 'vitest';
import { evaluateAwards, listUnlocks, newUnlocks, type AwardActivity } from '../src';

const day = (y: number, m: number, d: number, h = 18) => new Date(y, m - 1, d, h).getTime();
let n = 0;
const act = (p: Partial<AwardActivity>): AwardActivity => ({
  id: `a${++n}`,
  startedAt: day(2026, 1, 5),
  elapsedS: 3600,
  distanceM: 30_000,
  ascentM: 300,
  routeId: null,
  workoutId: null,
  ...p,
});
const ctx = { routeLengthM: { 'builtin:alpe-dhuez': 13_800, 'builtin:circuito-jarama': 3_850 } };

describe('logros', () => {
  it('acumula distancia y marca la fecha de cada nivel', () => {
    const acts = [act({ distanceM: 60_000, startedAt: day(2026, 1, 1) }), act({ distanceM: 50_000, startedAt: day(2026, 1, 3) })];
    const km = evaluateAwards(acts, ctx).achievements.find((a) => a.id === 'distancia')!;
    expect(km.value).toBeCloseTo(110);
    expect(km.tier).toBe('bronce');
    expect(km.next).toBe(500);
    expect(km.unlockedAt[0]).toBe(day(2026, 1, 3));
    expect(km.unlockedAt[1]).toBeNull();
  });

  it('sin actividades no hay nivel', () => {
    const r = evaluateAwards([], ctx);
    expect(r.achievements.every((a) => a.tier == null)).toBe(true);
    expect(r.trophies.every((t) => t.unlockedAt == null)).toBe(true);
  });

  it('racha de semanas seguidas (dos salidas en la misma semana cuentan una)', () => {
    // Semanas del 5 (dos salidas), 12 y 19 de enero (el 25 es domingo) seguidas; luego hueco hasta el 9 de febrero.
    const acts = [day(2026, 1, 5), day(2026, 1, 7), day(2026, 1, 12), day(2026, 1, 25), day(2026, 2, 9)].map((t) => act({ startedAt: t }));
    const r = evaluateAwards(acts, ctx).achievements.find((a) => a.id === 'racha')!;
    expect(r.value).toBe(3); // semanas del 5, 12 y 19 de enero
    expect(r.tier).toBe('bronce');
    expect(r.unlockedAt[0]).toBe(day(2026, 1, 12));
  });

  it('cuenta los entrenos', () => {
    const r = evaluateAwards([act({ workoutId: 'lib:sweet-spot' }), act({})], ctx);
    expect(r.achievements.find((a) => a.id === 'entrenos')!.value).toBe(1);
  });
});

describe('trofeos', () => {
  it('puerto completado sólo si se recorre entero', () => {
    const half = act({ routeId: 'builtin:alpe-dhuez', distanceM: 7000 });
    const full = act({ routeId: 'builtin:alpe-dhuez', distanceM: 13_700, startedAt: day(2026, 2, 1) });
    const get = (acts: AwardActivity[]) => evaluateAwards(acts, ctx).trophies.find((t) => t.id === 'puerto:alpe-dhuez')!;
    expect(get([half]).unlockedAt).toBeNull();
    expect(get([half, full]).activityId).toBe(full.id);
  });

  it('hazañas de una salida', () => {
    const r = evaluateAwards(
      [act({ distanceM: 101_000, ascentM: 1200, elapsedS: 7300, bests: { 5: 1050 }, startedAt: day(2026, 3, 1, 6) })],
      ctx,
    );
    const got = r.trophies.filter((t) => t.unlockedAt != null).map((t) => t.id);
    expect(got).toEqual(expect.arrayContaining(['primera', 'cincuenta', 'centenario', 'mil-metros', 'fondista', 'sprinter', 'madrugador']));
    expect(got).not.toContain('noctambulo');
  });

  it('test de FTP', () => {
    const r = evaluateAwards([act({ workoutId: 'lib:test-ramp' })], ctx);
    expect(r.trophies.find((t) => t.id === 'test-ftp')!.unlockedAt).not.toBeNull();
  });

  it('el combo de circuitos necesita los cuatro', () => {
    const r = evaluateAwards([act({ routeId: 'builtin:circuito-jarama', distanceM: 4000 })], ctx);
    expect(r.trophies.find((t) => t.id === 'circuito:circuito-jarama')!.unlockedAt).not.toBeNull();
    expect(r.trophies.find((t) => t.id === 'gran-premio')!.unlockedAt).toBeNull();
  });
});

describe('desbloqueos', () => {
  it('detecta lo nuevo al añadir una actividad', () => {
    const a1 = act({ distanceM: 20_000, startedAt: day(2026, 1, 1) });
    const a2 = act({ distanceM: 90_000, startedAt: day(2026, 1, 2) });
    const before = evaluateAwards([a1], ctx);
    const after = evaluateAwards([a1, a2], ctx);
    const keys = newUnlocks(before, after).map((u) => u.key);
    expect(keys).toEqual(expect.arrayContaining(['distancia:bronce', 'cincuenta']));
    expect(keys).not.toContain('primera');
    expect(listUnlocks(after)[0]!.at).toBe(day(2026, 1, 2));
  });
});
