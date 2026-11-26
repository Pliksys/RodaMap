import type { StepIntensity, Workout, WorkoutStep, WorkoutTarget } from './model';

/**
 * Bloques de alto nivel para crear entrenos (editor y biblioteca). Las
 * potencias van en fracción de FTP o en vatios según `unit`.
 */
export type WorkoutBlock =
  | { type: 'warmup' | 'cooldown' | 'ramp'; durationS: number; from: number; to: number }
  | { type: 'steady'; durationS: number; power: number }
  | { type: 'intervals'; reps: number; onS: number; onPower: number; offS: number; offPower: number }
  | { type: 'free'; durationS: number };

export type PowerUnit = 'ftp' | 'watts';

const target = (unit: PowerUnit, start: number, end = start): WorkoutTarget => ({ kind: unit, start, end });

/** Convierte bloques en pasos (repeticiones expandidas). */
export function blocksToSteps(blocks: WorkoutBlock[], unit: PowerUnit = 'ftp'): WorkoutStep[] {
  const steps: WorkoutStep[] = [];
  for (const b of blocks) {
    switch (b.type) {
      case 'warmup':
      case 'cooldown':
      case 'ramp': {
        const intensity: StepIntensity = b.type === 'ramp' ? 'active' : b.type;
        steps.push({ durationS: b.durationS, target: target(unit, b.from, b.to), intensity });
        break;
      }
      case 'steady':
        steps.push({ durationS: b.durationS, target: target(unit, b.power), intensity: 'active' });
        break;
      case 'intervals':
        for (let i = 1; i <= b.reps; i++) {
          steps.push({ durationS: b.onS, target: target(unit, b.onPower), intensity: 'active', repeat: { index: i, of: b.reps } });
          if (b.offS > 0) {
            steps.push({ durationS: b.offS, target: target(unit, b.offPower), intensity: 'rest', repeat: { index: i, of: b.reps } });
          }
        }
        break;
      case 'free':
        steps.push({ durationS: b.durationS, target: { kind: 'free' }, intensity: 'free' });
        break;
    }
  }
  return steps.filter((s) => s.durationS > 0);
}

export const blockDurationS = (b: WorkoutBlock): number =>
  b.type === 'intervals' ? b.reps * (b.onS + b.offS) : b.durationS;

/** Errores de validación de un entreno creado (vacío si es válido). */
export function validateBlocks(name: string, blocks: WorkoutBlock[], unit: PowerUnit): string[] {
  const errors: string[] = [];
  if (!name.trim()) errors.push('Ponle un nombre al entreno.');
  if (blocks.length === 0) errors.push('Añade al menos un bloque.');
  const maxPower = unit === 'ftp' ? 3 : 2500;
  blocks.forEach((b, i) => {
    const n = i + 1;
    if (blockDurationS(b) <= 0) errors.push(`Bloque ${n}: la duración debe ser mayor que 0.`);
    const powers =
      b.type === 'steady' ? [b.power] : b.type === 'intervals' ? [b.onPower, b.offPower] : b.type === 'free' ? [] : [b.from, b.to];
    if (powers.some((p) => !(p >= 0 && p <= maxPower))) errors.push(`Bloque ${n}: potencia fuera de rango.`);
    if (b.type === 'intervals' && (!Number.isInteger(b.reps) || b.reps < 1 || b.reps > 50)) {
      errors.push(`Bloque ${n}: repeticiones entre 1 y 50.`);
    }
  });
  return errors;
}

export function workoutFromBlocks(name: string, blocks: WorkoutBlock[], unit: PowerUnit, description?: string): Workout {
  return { name: name.trim(), description, format: 'mapride', steps: blocksToSteps(blocks, unit) };
}

/**
 * Convierte pasos en bloques editables (para duplicar un entreno en el
 * editor). Cada paso pasa a un bloque; las rampas mantienen su tipo.
 */
export function stepsToBlocks(steps: import('./model').WorkoutStep[]): { blocks: WorkoutBlock[]; unit: PowerUnit } {
  const unit: PowerUnit = steps.some((s) => s.target.kind === 'watts') ? 'watts' : 'ftp';
  const blocks = steps.map((s): WorkoutBlock => {
    const t = s.target;
    if (t.kind === 'free') return { type: 'free', durationS: s.durationS };
    if (t.start === t.end) return { type: 'steady', durationS: s.durationS, power: t.start };
    const type = s.intensity === 'warmup' ? 'warmup' : s.intensity === 'cooldown' ? 'cooldown' : 'ramp';
    return { type, durationS: s.durationS, from: t.start, to: t.end };
  });
  return { blocks, unit };
}
