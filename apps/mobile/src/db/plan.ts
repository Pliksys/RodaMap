import type { SQLiteDatabase } from 'expo-sqlite';
import { getSetting, setSetting } from './settings';

/** Plan de entrenamiento en curso (uno a la vez). */
export interface ActivePlan {
  planId: string;
  /** Inicio (ms): la semana 1 es la que lo contiene. */
  startMs: number;
}

const KEY = 'activePlan';

export const getActivePlan = (db: SQLiteDatabase) => getSetting<ActivePlan>(db, KEY);
export const setActivePlan = (db: SQLiteDatabase, p: ActivePlan | null) => setSetting(db, KEY, p);

/** Los entrenos de los planes son de la biblioteca: id en la base de datos. */
export const libraryWorkoutId = (id: string) => `lib:${id}`;
