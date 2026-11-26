import { Decoder, Stream } from '@garmin/fitsdk';
import type { StepIntensity, Workout, WorkoutStep, WorkoutTarget } from '../../workout/model';
import { WorkoutParseError } from './zwo';

/** Potencia personalizada FIT: 0–1000 = % de FTP; > 1000 = vatios + 1000. */
const customPower = (v: number): { kind: 'ftp' | 'watts'; value: number } =>
  v > 1000 ? { kind: 'watts', value: v - 1000 } : { kind: 'ftp', value: v / 100 };

/** Zonas de potencia FIT (1–7) → fracción de FTP aproximada (centro de zona). */
const ZONE_CENTER = [0, 0.5, 0.65, 0.83, 0.98, 1.13, 1.35, 1.6];

const INTENSITY: Record<string, StepIntensity> = {
  warmup: 'warmup',
  cooldown: 'cooldown',
  rest: 'rest',
  recovery: 'rest',
  active: 'active',
  interval: 'active',
};

interface RawStep {
  messageIndex?: number;
  wktStepName?: string;
  durationType?: string;
  durationTime?: number;
  durationStep?: number;
  repeatSteps?: number;
  targetType?: string;
  targetPowerZone?: number;
  customTargetPowerLow?: number;
  customTargetPowerHigh?: number;
  customTargetCadenceLow?: number;
  customTargetCadenceHigh?: number;
  targetCadenceZone?: number;
  intensity?: string;
  notes?: string;
}

function toStep(r: RawStep): WorkoutStep | null {
  if (r.durationType !== 'time' || !r.durationTime || r.durationTime <= 0) return null;
  let target: WorkoutTarget = { kind: 'free' };
  if (r.targetType === 'power') {
    if (r.customTargetPowerLow != null || r.customTargetPowerHigh != null) {
      const lo = customPower(r.customTargetPowerLow ?? r.customTargetPowerHigh!);
      const hi = customPower(r.customTargetPowerHigh ?? r.customTargetPowerLow!);
      // Rango de potencia: se usa el centro como objetivo ERG.
      const mid = (lo.value + hi.value) / 2;
      target = { kind: lo.kind, start: mid, end: mid };
    } else if (r.targetPowerZone) {
      const f = ZONE_CENTER[r.targetPowerZone] ?? 0.65;
      target = { kind: 'ftp', start: f, end: f };
    }
  }
  const cad =
    r.targetType === 'cadence' && r.customTargetCadenceLow != null
      ? (r.customTargetCadenceLow + (r.customTargetCadenceHigh ?? r.customTargetCadenceLow)) / 2
      : undefined;
  return {
    durationS: Math.round(r.durationTime),
    target,
    intensity: target.kind === 'free' ? 'free' : (INTENSITY[r.intensity ?? 'active'] ?? 'active'),
    label: r.wktStepName || r.notes || undefined,
    cadenceRpm: cad,
  };
}

/** Archivo de entreno .fit (TrainingPeaks, Garmin Connect). Expande las repeticiones. */
export function parseFitWorkout(bytes: Uint8Array): Workout {
  const stream = Stream.fromByteArray(bytes);
  if (!Decoder.isFIT(stream)) throw new WorkoutParseError('No es un archivo FIT');
  const decoder = new Decoder(stream);
  const { messages, errors } = decoder.read({ convertTypesToStrings: true, expandSubFields: true });
  const raw = ((messages as Record<string, unknown>).workoutStepMesgs as RawStep[] | undefined) ?? [];
  if (raw.length === 0) {
    throw new WorkoutParseError(
      errors.length ? `FIT ilegible: ${errors[0]!.message}` : 'El FIT no contiene un entreno (¿es una actividad o un recorrido?)',
    );
  }
  const wkt = ((messages as Record<string, unknown>).workoutMesgs as { wktName?: string }[] | undefined)?.[0];
  const ordered = [...raw].sort((a, b) => (a.messageIndex ?? 0) - (b.messageIndex ?? 0));

  // Recorre los pasos expandiendo "repetir hasta completar pasos".
  const steps: WorkoutStep[] = [];
  const out = new Map<number, WorkoutStep>();
  for (const r of ordered) {
    const s = toStep(r);
    if (s && r.messageIndex != null) out.set(r.messageIndex, s);
  }
  for (const r of ordered) {
    const idx = r.messageIndex ?? 0;
    if (r.durationType === 'repeatUntilStepsCmplt' && r.durationStep != null && (r.repeatSteps ?? 0) > 1) {
      const block: WorkoutStep[] = [];
      for (let k = r.durationStep; k < idx; k++) {
        const s = out.get(k);
        if (s) block.push(s);
      }
      const reps = r.repeatSteps!;
      // La primera vuelta ya está añadida: se marcan y se añaden las demás.
      const firstAt = steps.length - block.length;
      block.forEach((_, j) => {
        steps[firstAt + j] = { ...steps[firstAt + j]!, repeat: { index: 1, of: reps } };
      });
      for (let i = 2; i <= reps; i++) for (const s of block) steps.push({ ...s, repeat: { index: i, of: reps } });
    } else {
      const s = out.get(idx);
      if (s) steps.push(s);
    }
  }
  if (steps.length === 0) throw new WorkoutParseError('El FIT no tiene pasos por tiempo (sólo se admiten pasos con duración)');
  return { name: wkt?.wktName || 'Entreno FIT', format: 'fit', steps };
}
