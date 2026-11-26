import { XMLParser } from 'fast-xml-parser';
import type { StepIntensity, TextEvent, Workout, WorkoutStep } from '../../workout/model';

export class WorkoutParseError extends Error {}

// preserveOrder: el orden de los bloques importa y son etiquetas distintas.
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  preserveOrder: true,
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
});

type Node = Record<string, unknown> & { ':@'?: Record<string, string> };

const tagOf = (n: Node): string => Object.keys(n).find((k) => k !== ':@') ?? '';
const children = (n: Node): Node[] => (n[tagOf(n)] as Node[] | undefined) ?? [];
const attrs = (n: Node): Record<string, string> => n[':@'] ?? {};
const num = (v: string | undefined): number | undefined => {
  if (v === undefined) return undefined;
  const x = Number.parseFloat(v);
  return Number.isFinite(x) ? x : undefined;
};
const textOf = (nodes: Node[], tag: string): string | undefined => {
  const n = nodes.find((c) => tagOf(c).toLowerCase() === tag);
  const t = n ? (children(n).find((c) => '#text' in c)?.['#text'] as string | undefined) : undefined;
  return t?.trim() || undefined;
};

function texts(n: Node): TextEvent[] | undefined {
  const evs = children(n)
    .filter((c) => tagOf(c).toLowerCase() === 'textevent')
    .map((c) => ({ offsetS: num(attrs(c).timeoffset) ?? 0, message: attrs(c).message ?? '' }))
    .filter((e) => e.message);
  return evs.length ? evs : undefined;
}

/** Zwift .zwo (XML). Potencias en fracción de FTP. */
export function parseZwo(xml: string): Workout {
  let doc: Node[];
  try {
    doc = parser.parse(xml) as Node[];
  } catch (e) {
    throw new WorkoutParseError(`ZWO mal formado: ${(e as Error).message}`);
  }
  const root = doc.find((n) => tagOf(n).toLowerCase() === 'workout_file');
  if (!root) throw new WorkoutParseError('El archivo no es un .zwo (falta <workout_file>)');
  const meta = children(root);
  const body = meta.find((n) => tagOf(n).toLowerCase() === 'workout');
  if (!body) throw new WorkoutParseError('El .zwo no tiene <workout>');

  const steps: WorkoutStep[] = [];
  for (const n of children(body)) {
    const tag = tagOf(n).toLowerCase();
    const a = attrs(n);
    const dur = num(a.Duration) ?? 0;
    const cad = num(a.Cadence);
    const tx = texts(n);
    const ramp = (intensity: StepIntensity) => {
      const lo = num(a.PowerLow) ?? num(a.Power) ?? 0.5;
      const hi = num(a.PowerHigh) ?? num(a.Power) ?? lo;
      steps.push({ durationS: dur, target: { kind: 'ftp', start: lo, end: hi }, intensity, cadenceRpm: cad, texts: tx });
    };
    switch (tag) {
      case 'warmup':
        ramp('warmup');
        break;
      case 'cooldown':
        ramp('cooldown');
        break;
      case 'ramp':
        ramp('active');
        break;
      case 'steadystate': {
        const p = num(a.Power) ?? ((num(a.PowerLow) ?? 0.5) + (num(a.PowerHigh) ?? num(a.PowerLow) ?? 0.5)) / 2;
        steps.push({ durationS: dur, target: { kind: 'ftp', start: p, end: p }, intensity: 'active', cadenceRpm: cad, texts: tx });
        break;
      }
      case 'intervalst': {
        const reps = Math.max(1, Math.round(num(a.Repeat) ?? 1));
        const on = num(a.OnDuration) ?? 0;
        const off = num(a.OffDuration) ?? 0;
        const onP = num(a.OnPower) ?? num(a.PowerOnHigh) ?? 1;
        const offP = num(a.OffPower) ?? num(a.PowerOffLow) ?? 0.5;
        for (let i = 1; i <= reps; i++) {
          steps.push({
            durationS: on,
            target: { kind: 'ftp', start: onP, end: onP },
            intensity: 'active',
            cadenceRpm: cad,
            repeat: { index: i, of: reps },
            texts: i === 1 ? tx : undefined,
          });
          if (off > 0) {
            steps.push({
              durationS: off,
              target: { kind: 'ftp', start: offP, end: offP },
              intensity: 'rest',
              cadenceRpm: num(a.CadenceResting),
              repeat: { index: i, of: reps },
            });
          }
        }
        break;
      }
      case 'freeride':
      case 'maxeffort':
        steps.push({ durationS: dur, target: { kind: 'free' }, intensity: 'free', texts: tx, label: tag === 'maxeffort' ? 'Máximo esfuerzo' : undefined });
        break;
      default:
        break; // etiquetas desconocidas se ignoran
    }
  }
  const valid = steps.filter((s) => s.durationS > 0);
  if (valid.length === 0) throw new WorkoutParseError('El .zwo no contiene bloques con duración');
  return {
    name: textOf(meta, 'name') ?? 'Entreno sin nombre',
    description: textOf(meta, 'description'),
    author: textOf(meta, 'author'),
    format: 'zwo',
    steps: valid,
  };
}
