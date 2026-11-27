import { describe, expect, it } from 'vitest';
import { StaleCadenceFilter } from '../src';

/** Pasa una serie de lecturas a 1 Hz (y una intermedia a 0,5 s) y devuelve lo filtrado. */
function run(f: StaleCadenceFilter, readings: [number, number][], t0 = 0) {
  return readings.map(([p, c], i) => {
    f.push(t0 + i * 1000 + 500, p, c);
    return f.push(t0 + i * 1000 + 900, p, c);
  });
}

describe('cadencia congelada', () => {
  it('pedaleando con cadencia constante y potencia que sube y baja: no se toca', () => {
    const f = new StaleCadenceFilter();
    const out = run(f, Array.from({ length: 30 }, (_, i): [number, number] => [150 + (i % 3) * 10 - 10, 90]));
    expect(out.every((o) => o.powerW! > 0)).toBe(true);
    expect(f.isStale()).toBe(false);
  });

  it('el caso del D500: 98 rpm congeladas y la potencia bajando → 0 a los 6 s', () => {
    const f = new StaleCadenceFilter();
    // Datos reales de la salida del 27/11 (desde que dejó de pedalear).
    const p = [81, 69, 68, 67, 65, 64, 63, 62, 61, 60, 59, 57, 56, 55, 53, 52, 51, 49, 70, 65, 56, 53, 50, 47];
    const out = run(f, [[150, 92], [140, 93], ...p.map((x): [number, number] => [x, 98])]);
    const firstZero = out.findIndex((o) => o.powerW === 0);
    expect(firstZero).toBeGreaterThan(0);
    expect(firstZero).toBeLessThanOrEqual(2 + 7);
    // Se mantiene a 0 aunque haya un pequeño repunte (70 W).
    expect(out.slice(firstZero).every((o) => o.powerW === 0 && o.cadenceRpm === 0)).toBe(true);
  });

  it('al volver a pedalear (cambia la cadencia) se suelta', () => {
    const f = new StaleCadenceFilter();
    run(f, [80, 75, 70, 65, 60, 55, 50, 45].map((x): [number, number] => [x, 98]));
    expect(f.isStale()).toBe(true);
    const back = run(f, [[180, 85], [200, 88]], 20_000);
    expect(back[0]).toEqual({ powerW: 180, cadenceRpm: 85 });
    expect(f.isStale()).toBe(false);
  });

  it('sin datos se reinicia', () => {
    const f = new StaleCadenceFilter();
    run(f, [80, 75, 70, 65, 60, 55, 50, 45].map((x): [number, number] => [x, 98]));
    expect(f.push(99_000, null, null)).toEqual({ powerW: null, cadenceRpm: null });
    expect(f.isStale()).toBe(false);
  });
});
