import { File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import { summarizeRideState, type RideEngineState, type WorkoutEngineState } from '@mapride/core';
import { saveActivity } from '../../db/activities';
import { newId } from '../../util/id';

/**
 * Progreso de la ruta en curso, guardado en un archivo cada pocos segundos y al
 * pasar a segundo plano. Si iOS cierra la app a mitad de ruta, al volver a
 * abrirla se ofrece continuar donde se iba o guardar lo hecho.
 */
export interface RideCheckpoint {
  v: 1;
  /** Parámetros con los que se abrió la pantalla de la ruta. */
  screenId: string;
  workoutId: string | null;
  sim: boolean;
  /** Nombre con el que se guardaría la actividad. */
  name: string;
  routeId: string | null;
  workoutName: string | null;
  startedAt: number;
  savedAt: number;
  engine: RideEngineState;
  workout: WorkoutEngineState | null;
  /** Potencia real por segundo del entreno (gráfica). */
  workoutActualW: (number | null)[];
  mode: 'simulation' | 'erg';
  ergTargetW: number;
}

/** Mínimo para que merezca la pena ofrecer recuperarla (s). */
export const MIN_RECOVER_S = 60;

const file = () => new File(Paths.document, 'ride-checkpoint.json');

export function writeCheckpoint(c: RideCheckpoint): void {
  try {
    const f = file();
    if (!f.exists) f.create();
    f.writeSync(JSON.stringify(c));
  } catch {
    // Sin espacio o similar: se reintenta en el siguiente guardado.
  }
}

export function readCheckpoint(): RideCheckpoint | null {
  try {
    const f = file();
    if (!f.exists) return null;
    const c = JSON.parse(f.textSync()) as RideCheckpoint;
    return c?.v === 1 && c.engine && Array.isArray(c.engine.samples) ? c : null;
  } catch {
    return null;
  }
}

export function clearCheckpoint(): void {
  try {
    const f = file();
    if (f.exists) f.delete();
  } catch {
    // nada que hacer
  }
}

/** Guarda como actividad lo hecho hasta el último guardado. Devuelve su id. */
export async function saveCheckpointAsActivity(db: SQLiteDatabase, c: RideCheckpoint, ftpW: number): Promise<string> {
  const id = newId();
  await saveActivity(
    db,
    { id, routeId: c.routeId, routeName: c.name, startedAt: c.startedAt, workoutId: c.workoutId, workoutName: c.workoutName },
    summarizeRideState(c.engine),
    c.engine.samples,
    ftpW,
  );
  clearCheckpoint();
  return id;
}
