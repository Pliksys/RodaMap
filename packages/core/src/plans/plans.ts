import { startOfDay } from '../stats/weekly';

/**
 * Planes de entrenamiento: semanas con entrenos (ids de la biblioteca) en
 * días concretos (0 = lunes … 6 = domingo). Los días sin entreno son descanso
 * o rodaje libre.
 */
export interface PlanWeek {
  /** Tema de la semana (p. ej. "Descarga"). */
  focus: string;
  days: { dow: number; workoutId: string }[];
}

export interface TrainingPlan {
  id: string;
  name: string;
  description: string;
  level: 'Iniciación' | 'Intermedio' | 'Avanzado';
  sessionsPerWeek: number;
  weeks: PlanWeek[];
}

const w = (focus: string, days: [number, string][]): PlanWeek => ({ focus, days: days.map(([dow, workoutId]) => ({ dow, workoutId })) });

// mar = 1, jue = 3, sáb = 5, dom = 6
export const PLANS: TrainingPlan[] = [
  {
    id: 'base-4',
    name: 'Base aeróbica 4 semanas',
    description: 'Construye fondo con Z2 y algo de tempo. Ideal para empezar la temporada o volver tras un parón.',
    level: 'Iniciación',
    sessionsPerWeek: 3,
    weeks: [
      w('Adaptación', [[1, 'z2-60'], [3, 'rec-45-cad'], [5, 'z2-90']]),
      w('Volumen', [[1, 'z2-60-ondas'], [3, 'tempo-3x10'], [5, 'z2-90']]),
      w('Volumen +', [[1, 'z2-60-ondas'], [3, 'tempo-2x20'], [5, 'z2-90']]),
      w('Descarga', [[1, 'rec-30'], [3, 'z2-60'], [5, 'z2-60-ondas']]),
    ],
  },
  {
    id: 'ftp-6',
    name: 'Mejora de FTP 6 semanas',
    description: 'Sweet Spot y umbral progresivos con test al principio y al final para medir la mejora.',
    level: 'Intermedio',
    sessionsPerWeek: 3,
    weeks: [
      w('Test y base', [[1, 'test-ramp'], [3, 'ss-3x10'], [5, 'z2-90']]),
      w('Sweet Spot', [[1, 'ss-3x10'], [3, 'tempo-2x20'], [5, 'z2-90']]),
      w('Sweet Spot +', [[1, 'ss-2x15'], [3, 'ss-over-under'], [5, 'z2-90']]),
      w('Umbral', [[1, 'thr-3x12'], [3, 'ss-2x15'], [5, 'z2-90']]),
      w('Umbral +', [[1, 'thr-2x20'], [3, 'vo2-5x4'], [5, 'z2-90']]),
      w('Descarga y test', [[1, 'rec-45-cad'], [3, 'z2-60'], [5, 'test-ramp']]),
    ],
  },
  {
    id: 'vo2-4',
    name: 'Bloque VO2max 4 semanas',
    description: 'Series cortas y duras para subir el techo aeróbico. Requiere una buena base previa.',
    level: 'Avanzado',
    sessionsPerWeek: 4,
    weeks: [
      w('Introducción', [[1, 'vo2-5x4'], [3, 'z2-60'], [5, 'vo2-3030'], [6, 'z2-90']]),
      w('Carga', [[1, 'vo2-4x5'], [3, 'z2-60-ondas'], [5, 'ana-8x1'], [6, 'z2-90']]),
      w('Carga +', [[1, 'vo2-5x4'], [3, 'tempo-3x10'], [5, 'vo2-3030'], [6, 'z2-90']]),
      w('Descarga', [[1, 'rec-30'], [3, 'z2-60'], [5, 'spr-6x30']]),
    ],
  },
  {
    id: 'mant-2',
    name: 'Mantenimiento 2 días',
    description: 'Dos sesiones a la semana para mantener la forma con poco tiempo.',
    level: 'Iniciación',
    sessionsPerWeek: 2,
    weeks: [
      w('Semana A', [[1, 'ss-3x10'], [5, 'z2-90']]),
      w('Semana B', [[1, 'vo2-5x4'], [5, 'z2-60-ondas']]),
      w('Semana C', [[1, 'thr-4x8'], [5, 'z2-90']]),
      w('Semana D', [[1, 'tempo-2x20'], [5, 'spr-10x15']]),
    ],
  },
];

export interface PlannedSession {
  /** Inicio del día (ms local). */
  day: number;
  week: number;
  dow: number;
  workoutId: string;
}

/** Lunes 00:00 de la semana de `ms`. */
function mondayOf(ms: number): number {
  const d = new Date(startOfDay(ms));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

function addDays(ms: number, n: number): number {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

/**
 * Calendario del plan. La semana 1 es la semana (lunes–domingo) que contiene
 * `startMs`; las sesiones anteriores a `startMs` de esa semana se omiten.
 */
export function planSchedule(plan: TrainingPlan, startMs: number): PlannedSession[] {
  const monday = mondayOf(startMs);
  const first = startOfDay(startMs);
  const out: PlannedSession[] = [];
  plan.weeks.forEach((wk, i) => {
    for (const d of wk.days) {
      const day = addDays(monday, i * 7 + d.dow);
      if (day >= first) out.push({ day, week: i + 1, dow: d.dow, workoutId: d.workoutId });
    }
  });
  return out.sort((a, b) => a.day - b.day);
}

export type SessionStatus = 'done' | 'today' | 'upcoming' | 'missed';

/**
 * Estado de una sesión: hecha si ese día hay una actividad con ese entreno
 * (o cualquier entreno, si se cambió por otro), perdida si ya pasó.
 */
export function sessionStatus(
  s: PlannedSession,
  activities: { startedAt: number; workoutId: string | null }[],
  nowMs: number,
  matchId: (planWorkoutId: string) => string = (id) => id,
): SessionStatus {
  const sameDay = activities.filter((a) => startOfDay(a.startedAt) === s.day);
  if (sameDay.some((a) => a.workoutId === matchId(s.workoutId)) || sameDay.some((a) => a.workoutId != null)) return 'done';
  const today = startOfDay(nowMs);
  if (s.day === today) return 'today';
  return s.day < today ? 'missed' : 'upcoming';
}

/** Progreso del plan (sesiones hechas / totales) y si ha terminado. */
export function planProgress(
  schedule: PlannedSession[],
  activities: { startedAt: number; workoutId: string | null }[],
  nowMs: number,
  matchId?: (id: string) => string,
): { done: number; total: number; finished: boolean } {
  const done = schedule.filter((s) => sessionStatus(s, activities, nowMs, matchId) === 'done').length;
  const last = schedule.at(-1);
  return { done, total: schedule.length, finished: !!last && startOfDay(nowMs) > last.day };
}
