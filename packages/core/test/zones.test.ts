import { describe, expect, it } from 'vitest';
import { hrZoneOf, hrZones, powerZoneOf, powerZones, timeInZones } from '../src/stats/zones';

describe('zonas de potencia', () => {
  it('7 zonas de Coggan con FTP 250', () => {
    const z = powerZones(250);
    expect(z.map((x) => [x.min, x.max])).toEqual([
      [0, 138], [139, 188], [189, 225], [226, 263], [264, 300], [301, 375], [376, null],
    ]);
    expect(z[3]!.name).toBe('Umbral');
  });
  it('zona de una potencia', () => {
    expect(powerZoneOf(250, 250).index).toBe(4);
    expect(powerZoneOf(100, 250).index).toBe(1);
    expect(powerZoneOf(900, 250).index).toBe(7);
  });
});

describe('zonas de pulso', () => {
  it('% de FC máxima', () => {
    const z = hrZones({ maxHr: 190, restHr: 50, method: 'max' });
    expect(z.map((x) => [x.min, x.max])).toEqual([[95, 114], [115, 133], [134, 152], [153, 171], [172, null]]);
  });
  it('Karvonen (reserva cardiaca)', () => {
    const z = hrZones({ maxHr: 190, restHr: 50, method: 'karvonen' });
    expect(z[0]!.min).toBe(120); // 50 + 0,5 × 140
    expect(z[3]!.max).toBe(176); // 50 + 0,9 × 140
  });
  it('zona de un pulso (por debajo de Z1 cuenta como Z1)', () => {
    const p = { maxHr: 190, restHr: 50, method: 'max' as const };
    expect(hrZoneOf(80, p).index).toBe(1);
    expect(hrZoneOf(150, p).index).toBe(3);
    expect(hrZoneOf(185, p).index).toBe(5);
  });
});

describe('tiempo en zonas', () => {
  it('cuenta segundos por zona e ignora nulos', () => {
    const t = timeInZones([100, 100, 250, null, 400], (w) => powerZoneOf(w, 250), 7);
    expect(t).toEqual([2, 0, 0, 1, 0, 0, 1]);
  });
});
