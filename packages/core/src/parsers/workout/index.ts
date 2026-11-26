import type { Workout } from '../../workout/model';
import { parseErgMrc } from './erg-mrc';
import { parseFitWorkout } from './fit-workout';
import { parseZwo, WorkoutParseError } from './zwo';

export { parseZwo, parseErgMrc, parseFitWorkout, WorkoutParseError };

export const WORKOUT_EXTENSIONS = ['zwo', 'erg', 'mrc', 'fit'] as const;

/** Parsea un entreno por extensión. `.fit` necesita los bytes; el resto, texto. */
export function parseWorkoutFile(fileName: string, content: string | Uint8Array): Workout {
  const ext = fileName.toLowerCase().split('.').pop();
  const text = () => (typeof content === 'string' ? content : new TextDecoder().decode(content));
  switch (ext) {
    case 'zwo':
      return parseZwo(text());
    case 'erg':
      return parseErgMrc(text(), 'erg');
    case 'mrc':
      return parseErgMrc(text(), 'mrc');
    case 'fit':
      if (typeof content === 'string') throw new WorkoutParseError('Un .fit debe leerse como binario');
      return parseFitWorkout(content);
    default:
      throw new WorkoutParseError(`Formato de entreno no soportado: .${ext ?? '?'} (usa .zwo, .erg, .mrc o .fit)`);
  }
}
