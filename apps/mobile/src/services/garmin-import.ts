import type { SQLiteDatabase } from 'expo-sqlite';
import { parseRouteFile, processRoute } from '@mapride/core';
import { upsertRoute } from '../db/routes';
import { saveWorkout } from '../db/workouts';
import { backend, type BackendConfig, type GarminCourse, type ScheduledWorkout } from './backend';

/** Id estable de un recorrido de Garmin en la biblioteca (para no duplicarlo). */
export const garminCourseRouteId = (courseId: number) => `import:garmin-${courseId}`;

/** Descarga el recorrido de Garmin Connect (GPX) y lo guarda como ruta importada. */
export async function importGarminCourse(db: SQLiteDatabase, cfg: BackendConfig, course: GarminCourse): Promise<string> {
  const gpx = await backend.courseGpx(cfg, course.id);
  const parsed = parseRouteFile('recorrido.gpx', gpx);
  const id = garminCourseRouteId(course.id);
  await upsertRoute(db, {
    id,
    name: course.name || parsed.name || `Recorrido ${course.id}`,
    category: 'importadas',
    description: parsed.description ?? null,
    origin: 'imported',
    sourceNote: 'Importada de Garmin Connect',
    data: processRoute(parsed.points),
  });
  return id;
}

/** Guarda el entreno del calendario de Garmin en la biblioteca y devuelve su id. */
export async function saveScheduledWorkout(db: SQLiteDatabase, s: ScheduledWorkout): Promise<string> {
  const id = `import:garmin-${s.scheduledId ?? s.date}`;
  await saveWorkout(db, {
    id,
    name: s.title || s.workout.name,
    description: s.workout.description,
    author: 'Garmin Connect',
    format: 'mapride',
    steps: s.workout.steps,
    origin: 'imported',
    category: 'garmin',
  });
  return id;
}

/** Fecha local de hoy (YYYY-MM-DD). */
export function todayIso(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
