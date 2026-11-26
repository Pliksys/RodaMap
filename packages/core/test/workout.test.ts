import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Encoder, Profile } from '@garmin/fitsdk';
import { describe, expect, it } from 'vitest';
import {
  parseErgMrc,
  parseFitWorkout,
  parseWorkoutFile,
  parseZwo,
  WorkoutParseError,
} from '../src/parsers/workout';
import { WorkoutEngine } from '../src/workout/engine';
import { powerZone, stepTargetW, totalDurationS, workoutMetrics, type Workout } from '../src/workout/model';

/** El tipado de Mesg del SDK no admite literales: se relaja aquí. */
const onMesg = (enc: Encoder, num: number | undefined, m: Record<string, unknown>) => enc.onMesg(num!, m as never);

const fx = (n: string) => readFileSync(join(__dirname, 'fixtures/workouts', n), 'utf8');

describe('parseZwo', () => {
  const w = parseZwo(fx('sweet-spot.zwo'));

  it('lee metadatos', () => {
    expect(w.name).toBe('Sweet Spot 3x10');
    expect(w.author).toBe('MapRide');
    expect(w.description).toMatch(/Tres bloques/);
  });

  it('respeta el orden y expande IntervalsT', () => {
    expect(w.steps.map((s) => s.intensity)).toEqual([
      'warmup',
      'active', 'rest', 'active', 'rest', 'active', 'rest',
      'active',
      'free',
      'active',
      'cooldown',
    ]);
    expect(w.steps[1]).toMatchObject({ durationS: 600, target: { kind: 'ftp', start: 0.9, end: 0.9 }, repeat: { index: 1, of: 3 }, cadenceRpm: 90 });
    expect(w.steps[2]!.cadenceRpm).toBe(85);
    expect(w.steps[1]!.texts).toEqual([{ offsetS: 0, message: '¡A por el primero!' }]);
    expect(w.steps[3]!.texts).toBeUndefined();
    expect(w.steps[0]!.target).toEqual({ kind: 'ftp', start: 0.4, end: 0.75 });
    expect(w.steps[10]!.target).toEqual({ kind: 'ftp', start: 0.6, end: 0.4 });
    expect(totalDurationS(w)).toBe(600 + 3 * 900 + 300 + 120 + 60 + 300);
  });

  it('rechaza XML que no es un entreno', () => {
    expect(() => parseZwo('<gpx></gpx>')).toThrow(WorkoutParseError);
    expect(() => parseZwo('<workout_file><workout></workout></workout_file>')).toThrow(/duración/);
  });
});

describe('parseErgMrc', () => {
  it('.erg en vatios: escalones, saltos, rampas y textos', () => {
    const w = parseErgMrc(fx('test.erg'), 'erg');
    expect(w.name).toBe('Escalera ERG');
    expect(w.steps).toHaveLength(3);
    expect(w.steps[0]).toMatchObject({ durationS: 300, target: { kind: 'watts', start: 100, end: 100 } });
    expect(w.steps[2]).toMatchObject({ durationS: 300, target: { kind: 'watts', start: 150, end: 250 } });
    expect(w.steps[1]!.texts).toEqual([{ offsetS: 0, message: 'Sube a 200 W' }]);
  });

  it('.mrc en % de FTP', () => {
    const w = parseErgMrc(fx('test.mrc'), 'mrc');
    expect(w.steps.map((s) => s.durationS)).toEqual([600, 480, 240, 480]);
    expect(w.steps[1]!.target).toEqual({ kind: 'ftp', start: 1, end: 1 });
  });

  it('falla sin datos', () => {
    expect(() => parseErgMrc('[COURSE HEADER]\n[END COURSE HEADER]', 'erg')).toThrow(WorkoutParseError);
  });
});

/** Entreno FIT como lo exporta TrainingPeaks: calentamiento, 4×(5′ @ 280-300 W, 3′ @ 60 %), libre. */
function buildFitWorkout(): Uint8Array {
  const enc = new Encoder();
  onMesg(enc, Profile.MesgNum.FILE_ID, { type: 'workout', manufacturer: 'development', product: 0, timeCreated: new Date(), serialNumber: 1 });
  onMesg(enc, Profile.MesgNum.WORKOUT, { wktName: 'VO2 4x5', sport: 'cycling', numValidSteps: 5 });
  onMesg(enc, Profile.MesgNum.WORKOUT_STEP, {
    messageIndex: 0, wktStepName: 'Calentamiento', durationType: 'time', durationValue: 600_000,
    targetType: 'power', targetValue: 0, customTargetValueLow: 50, customTargetValueHigh: 60, intensity: 'warmup',
  });
  onMesg(enc, Profile.MesgNum.WORKOUT_STEP, {
    messageIndex: 1, durationType: 'time', durationValue: 300_000,
    targetType: 'power', targetValue: 0, customTargetValueLow: 1280, customTargetValueHigh: 1300, intensity: 'active',
  });
  onMesg(enc, Profile.MesgNum.WORKOUT_STEP, {
    messageIndex: 2, durationType: 'time', durationValue: 180_000,
    targetType: 'power', targetValue: 0, customTargetValueLow: 55, customTargetValueHigh: 65, intensity: 'rest',
  });
  onMesg(enc, Profile.MesgNum.WORKOUT_STEP, {
    messageIndex: 3, durationType: 'repeatUntilStepsCmplt', durationValue: 1, targetValue: 4,
  });
  onMesg(enc, Profile.MesgNum.WORKOUT_STEP, {
    messageIndex: 4, durationType: 'time', durationValue: 300_000, targetType: 'open', intensity: 'cooldown',
  });
  return enc.close();
}

describe('parseFitWorkout', () => {
  it('lee pasos, potencia personalizada y repeticiones', () => {
    const w = parseFitWorkout(buildFitWorkout());
    expect(w.name).toBe('VO2 4x5');
    expect(w.steps).toHaveLength(1 + 4 * 2 + 1);
    expect(w.steps[0]).toMatchObject({ durationS: 600, target: { kind: 'ftp', start: 0.55, end: 0.55 }, intensity: 'warmup', label: 'Calentamiento' });
    expect(w.steps[1]).toMatchObject({ durationS: 300, target: { kind: 'watts', start: 290, end: 290 }, repeat: { index: 1, of: 4 } });
    expect(w.steps[8]).toMatchObject({ durationS: 180, repeat: { index: 4, of: 4 }, intensity: 'rest' });
    expect(w.steps[9]).toMatchObject({ target: { kind: 'free' }, intensity: 'free' });
    expect(totalDurationS(w)).toBe(600 + 4 * 480 + 300);
  });

  it('rechaza lo que no es FIT o no es un entreno', () => {
    expect(() => parseFitWorkout(new Uint8Array([1, 2, 3]))).toThrow(WorkoutParseError);
    const enc = new Encoder();
    onMesg(enc, Profile.MesgNum.FILE_ID, { type: 'activity', manufacturer: 'development', product: 0, timeCreated: new Date(), serialNumber: 1 });
    expect(() => parseFitWorkout(enc.close())).toThrow(/no contiene un entreno/);
  });

  it('parseWorkoutFile elige por extensión', () => {
    expect(parseWorkoutFile('x.FIT', buildFitWorkout()).format).toBe('fit');
    expect(parseWorkoutFile('a.zwo', fx('sweet-spot.zwo')).format).toBe('zwo');
    expect(() => parseWorkoutFile('a.txt', '')).toThrow(/no soportado/);
  });
});

const simple: Workout = {
  name: 't',
  format: 'mapride',
  steps: [
    { durationS: 60, target: { kind: 'ftp', start: 0.5, end: 1 }, intensity: 'warmup' },
    { durationS: 120, target: { kind: 'watts', start: 300, end: 300 }, intensity: 'active', texts: [{ offsetS: 5, message: 'Vamos' }] },
    { durationS: 60, target: { kind: 'free' }, intensity: 'free' },
  ],
};

describe('modelo', () => {
  it('objetivo en rampas, vatios fijos y libre', () => {
    expect(stepTargetW(simple.steps[0]!, 0, 200)).toBe(100);
    expect(stepTargetW(simple.steps[0]!, 30, 200)).toBe(150);
    expect(stepTargetW(simple.steps[1]!, 50, 200)).toBe(300);
    expect(stepTargetW(simple.steps[1]!, 50, 200, 1.1)).toBe(330);
    expect(stepTargetW(simple.steps[2]!, 0, 200)).toBeNull();
  });

  it('zonas de potencia', () => {
    expect([0.5, 0.7, 0.85, 1.0, 1.15, 1.3, 1.8].map(powerZone)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('1 h a FTP = TSS 100, IF 1', () => {
    const m = workoutMetrics({ name: 'x', format: 'mapride', steps: [{ durationS: 3600, target: { kind: 'ftp', start: 1, end: 1 }, intensity: 'active' }] }, 250);
    expect(m.tss).toBeCloseTo(100, 1);
    expect(m.intensityFactor).toBeCloseTo(1, 3);
  });

  it('las series suben el IF por encima de la media', () => {
    const m = workoutMetrics(parseZwo(fx('sweet-spot.zwo')), 250);
    expect(m.intensityFactor).toBeGreaterThan(m.averageFraction);
    expect(m.tss).toBeGreaterThan(50);
    expect(m.tss).toBeLessThan(120);
  });
});

describe('WorkoutEngine', () => {
  it('avanza por los pasos con objetivo y restantes', () => {
    const e = new WorkoutEngine(simple, 200);
    let s = e.tick(30);
    expect(s.stepIndex).toBe(0);
    expect(s.targetW).toBe(150);
    expect(s.stepRemainingS).toBeCloseTo(30);
    expect(s.totalRemainingS).toBeCloseTo(210);
    expect(s.nextTargetW).toBe(300);
    s = e.tick(36);
    expect(s.stepIndex).toBe(1);
    expect(s.message).toBe('Vamos');
    s = e.tick(200);
    expect(s.finished).toBe(true);
    expect(s.targetW).toBeNull();
  });

  it('pasos libres sin objetivo', () => {
    const e = new WorkoutEngine(simple, 200);
    expect(e.tick(190).targetW).toBeNull();
  });

  it('saltar paso e intensidad', () => {
    const e = new WorkoutEngine(simple, 200);
    e.tick(10);
    e.skipStep();
    let s = e.state();
    expect(s.stepIndex).toBe(1);
    expect(s.stepElapsedS).toBeCloseTo(0);
    e.adjustIntensity(0.05);
    s = e.tick(1);
    expect(s.targetW).toBe(315);
    expect(s.intensity).toBe(1.05);
    for (let i = 0; i < 20; i++) e.adjustIntensity(-0.05);
    expect(e.state().intensity).toBe(0.5);
  });
});
