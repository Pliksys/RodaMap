import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RESISTANCE,
  effectiveGrade,
  ResistanceController,
} from '../src/control/resistance-controller';
import { SensorHub } from '../src/devices/sensor-hub';
import { RollingAverage } from '../src/util/rolling-average';
import type { TrainerControl, TrainerMode } from '../src/devices/types';

class FakeTrainer implements TrainerControl {
  capabilities = { erg: true, simulation: true };
  sent: TrainerMode[] = [];
  fail = false;
  pending: (() => void)[] = [];
  manual = false;
  setMode(mode: TrainerMode): Promise<void> {
    this.sent.push(mode);
    if (this.fail) return Promise.reject(new Error('control no permitido'));
    if (this.manual) return new Promise((res) => this.pending.push(res));
    return Promise.resolve();
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('effectiveGrade', () => {
  it('aplica dificultad y opción de bajadas', () => {
    expect(effectiveGrade(0.08, { ...DEFAULT_RESISTANCE, difficulty: 0.5 })).toBeCloseTo(0.04);
    expect(effectiveGrade(-0.06, { ...DEFAULT_RESISTANCE, difficulty: 1, applyDescents: false })).toBe(0);
    expect(effectiveGrade(-0.06, { ...DEFAULT_RESISTANCE, difficulty: 1, applyDescents: true })).toBeCloseTo(-0.06);
    expect(effectiveGrade(0.1, { ...DEFAULT_RESISTANCE, difficulty: 3 })).toBeCloseTo(0.1);
  });
});

describe('ResistanceController', () => {
  const settings = { ...DEFAULT_RESISTANCE, difficulty: 1 };

  it('limita la frecuencia y no reenvía pendientes casi iguales', async () => {
    const t = new FakeTrainer();
    const c = new ResistanceController(t, settings, { minIntervalMs: 1000, gradeEpsilon: 0.001, keepAliveMs: 10_000 });
    c.simulate(0.05, 0);
    await flush();
    c.simulate(0.06, 500); // demasiado pronto
    await flush();
    expect(t.sent).toHaveLength(1);
    c.simulate(0.0505, 1500); // cambio < 0,1 %
    await flush();
    expect(t.sent).toHaveLength(1);
    c.simulate(0.06, 1600);
    await flush();
    expect(t.sent).toHaveLength(2);
    expect(t.sent[1]).toMatchObject({ kind: 'simulation', grade: 0.06 });
  });

  it('reenvía periódicamente el mismo estado (keep-alive)', async () => {
    const t = new FakeTrainer();
    const c = new ResistanceController(t, settings, { keepAliveMs: 5000 });
    c.simulate(0.03, 0);
    await flush();
    c.simulate(0.03, 4000);
    await flush();
    c.simulate(0.03, 5100);
    await flush();
    expect(t.sent).toHaveLength(2);
  });

  it('no solapa órdenes: mientras hay una en vuelo no envía otra', async () => {
    const t = new FakeTrainer();
    t.manual = true;
    const c = new ResistanceController(t, settings, { minIntervalMs: 100 });
    c.erg(200, 0);
    c.erg(250, 500);
    expect(t.sent).toHaveLength(1);
    t.pending.shift()!();
    await flush();
    c.erg(250, 600);
    expect(t.sent).toHaveLength(2);
    expect(t.sent[1]).toEqual({ kind: 'erg', targetPowerW: 250 });
  });

  it('registra errores del rodillo y reintenta', async () => {
    const t = new FakeTrainer();
    t.fail = true;
    const c = new ResistanceController(t, settings, { minIntervalMs: 1000 });
    c.erg(200, 0);
    await flush();
    expect(c.error()).toMatch(/no permitido/);
    t.fail = false;
    c.erg(200, 1200);
    await flush();
    expect(c.error()).toBeNull();
    expect(t.sent).toHaveLength(2);
  });

  it('ignora modos que el rodillo no soporta y libera a llano', async () => {
    const t = new FakeTrainer();
    t.capabilities = { erg: false, simulation: true };
    const c = new ResistanceController(t, settings);
    c.erg(200, 0);
    expect(t.sent).toHaveLength(0);
    await c.release();
    expect(t.sent[0]).toMatchObject({ kind: 'simulation', grade: 0 });
  });
});

describe('SensorHub', () => {
  it('caduca lecturas antiguas', () => {
    const h = new SensorHub(3000);
    h.set('power', 200, 1000);
    h.set('heartRate', 140, 1000);
    expect(h.readings(2000)).toEqual({ powerW: 200, cadenceRpm: null, heartRateBpm: 140 });
    expect(h.readings(4500).powerW).toBeNull();
    h.set('power', Number.NaN, 5000);
    expect(h.get('power', 5000)).toBeNull();
  });
});

describe('RollingAverage', () => {
  it('promedia la ventana temporal', () => {
    const a = new RollingAverage(3000);
    a.push(100, 0);
    a.push(200, 1000);
    expect(a.push(300, 2000)).toBe(200);
    expect(a.push(400, 4500)).toBe(350); // se caen las de antes de 1500 ms
  });
});
