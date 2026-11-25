import { describe, expect, it } from 'vitest';
import { SimulatedTrainer } from '../src/devices/simulated-trainer';
import { SimulatedHeartRate } from '../src/devices/simulated-heart-rate';

const runTrainer = (t: SimulatedTrainer, seconds: number) => {
  let last = t.update(0.1);
  for (let i = 1; i < seconds * 10; i++) last = t.update(0.1);
  return last;
};

describe('SimulatedTrainer', () => {
  it('sigue la potencia manual con ruido acotado', () => {
    const t = new SimulatedTrainer({ profile: { kind: 'manual', powerW: 200 } });
    const r = runTrainer(t, 20);
    expect(r.powerW).toBeGreaterThan(190);
    expect(r.powerW).toBeLessThan(210);
    expect(r.cadenceRpm).toBeGreaterThan(80);
  });

  it('ajusta la potencia manual sin bajar de 0', () => {
    const t = new SimulatedTrainer({ profile: { kind: 'manual', powerW: 20 } });
    t.adjustManualPower(-50);
    expect(t.targetPower()).toBe(0);
    t.adjustManualPower(150);
    expect(t.targetPower()).toBe(150);
  });

  it('en ERG obedece al objetivo del rodillo', async () => {
    const t = new SimulatedTrainer({ profile: { kind: 'manual', powerW: 150 }, powerNoise: 0 });
    await t.setMode({ kind: 'erg', targetPowerW: 280 });
    expect(runTrainer(t, 20).powerW).toBe(280);
  });

  it('alterna en modo series', () => {
    const t = new SimulatedTrainer({
      profile: { kind: 'intervals', highW: 300, lowW: 100, highS: 30, lowS: 30 },
      powerNoise: 0,
    });
    t.update(10);
    expect(t.targetPower()).toBe(300);
    t.update(25);
    expect(t.targetPower()).toBe(100);
  });

  it('la cadencia baja en pendientes fuertes', async () => {
    const t = new SimulatedTrainer({ profile: { kind: 'manual', powerW: 250 }, powerNoise: 0 });
    await t.setMode({ kind: 'simulation', grade: 0.12 });
    expect(runTrainer(t, 20).cadenceRpm).toBeLessThan(65);
  });

  it('es determinista con la misma semilla', () => {
    const a = new SimulatedTrainer({ profile: { kind: 'manual', powerW: 200 }, seed: 1 });
    const b = new SimulatedTrainer({ profile: { kind: 'manual', powerW: 200 }, seed: 1 });
    expect(runTrainer(a, 5)).toEqual(runTrainer(b, 5));
  });
});

describe('SimulatedHeartRate', () => {
  it('sube con el esfuerzo y baja al parar', () => {
    const hr = new SimulatedHeartRate({ restBpm: 60, maxBpm: 190, ftpW: 250, seed: 3 });
    let bpm = 0;
    for (let i = 0; i < 3000; i++) bpm = hr.update(0.1, 250).bpm;
    expect(bpm).toBeGreaterThan(165);
    expect(bpm).toBeLessThan(180);
    for (let i = 0; i < 3000; i++) bpm = hr.update(0.1, 0).bpm;
    expect(bpm).toBeLessThan(70);
  });
});
