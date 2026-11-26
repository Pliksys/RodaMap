import type { SQLiteDatabase } from 'expo-sqlite';
import { normalizedPower, powerBests, trainingStressScore, type PowerBests, type RideSample, type RideSummary } from '@mapride/core';

export interface ActivitySummary {
  id: string;
  routeId: string | null;
  routeName: string;
  startedAt: number;
  elapsedS: number;
  distanceM: number;
  ascentM: number;
  avgPowerW: number | null;
  maxPowerW: number | null;
  avgSpeedMs: number | null;
  avgHr: number | null;
  maxHr: number | null;
  avgCadence: number | null;
  workoutId: string | null;
  workoutName: string | null;
  npW: number | null;
  tss: number | null;
  bests: PowerBests | null;
}

interface Row {
  id: string;
  route_id: string | null;
  route_name: string;
  started_at: number;
  elapsed_s: number;
  distance_m: number;
  ascent_m: number;
  avg_power_w: number | null;
  max_power_w: number | null;
  avg_speed_ms: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  avg_cadence: number | null;
  workout_id: string | null;
  workout_name: string | null;
  np_w: number | null;
  tss: number | null;
  bests: string | null;
}

const COLS =
  'id, route_id, route_name, started_at, elapsed_s, distance_m, ascent_m, avg_power_w, max_power_w, avg_speed_ms, avg_hr, max_hr, avg_cadence';
const READ_COLS = `${COLS}, workout_id, workout_name, np_w, tss, bests`;

/** Carga y mejores marcas a partir de las muestras. */
export function loadMetrics(samples: readonly RideSample[], elapsedS: number, ftpW: number) {
  const power = samples.map((x) => x.powerW);
  const np = normalizedPower(power);
  return { npW: np, tss: np != null ? trainingStressScore(elapsedS, np, ftpW) : null, bests: powerBests(power) };
}

const toSummary = (r: Row): ActivitySummary => ({
  id: r.id,
  routeId: r.route_id,
  routeName: r.route_name,
  startedAt: r.started_at,
  elapsedS: r.elapsed_s,
  distanceM: r.distance_m,
  ascentM: r.ascent_m,
  avgPowerW: r.avg_power_w,
  maxPowerW: r.max_power_w,
  avgSpeedMs: r.avg_speed_ms,
  avgHr: r.avg_hr,
  maxHr: r.max_hr,
  avgCadence: r.avg_cadence,
  workoutId: r.workout_id,
  workoutName: r.workout_name,
  npW: r.np_w,
  tss: r.tss,
  bests: r.bests ? (JSON.parse(r.bests) as PowerBests) : null,
});

export async function saveActivity(
  db: SQLiteDatabase,
  a: {
    id: string;
    routeId: string | null;
    routeName: string;
    startedAt: number;
    workoutId?: string | null;
    workoutName?: string | null;
  },
  summary: RideSummary,
  samples: readonly RideSample[],
  ftpW: number,
): Promise<void> {
  const m = loadMetrics(samples, summary.elapsedS, ftpW);
  await db.runAsync(
    `INSERT INTO activities (${COLS}, samples, workout_id, workout_name, np_w, tss, bests) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    a.id,
    a.routeId,
    a.routeName,
    a.startedAt,
    summary.elapsedS,
    summary.distanceM,
    summary.ascentM,
    summary.avgPowerW,
    summary.maxPowerW,
    summary.avgSpeedMs,
    summary.avgHeartRateBpm,
    summary.maxHeartRateBpm,
    summary.avgCadenceRpm,
    JSON.stringify(samples),
    a.workoutId ?? null,
    a.workoutName ?? null,
    m.npW,
    m.tss,
    JSON.stringify(m.bests),
  );
}

/** Calcula TSS/NP/mejores marcas de las actividades guardadas antes de la v5. */
export async function backfillLoadMetrics(db: SQLiteDatabase, ftpW: number): Promise<void> {
  const rows = await db.getAllAsync<{ id: string; elapsed_s: number; samples: string }>(
    'SELECT id, elapsed_s, samples FROM activities WHERE bests IS NULL',
  );
  for (const r of rows) {
    const m = loadMetrics(JSON.parse(r.samples) as RideSample[], r.elapsed_s, ftpW);
    await db.runAsync('UPDATE activities SET np_w = ?, tss = ?, bests = ? WHERE id = ?', m.npW, m.tss, JSON.stringify(m.bests), r.id);
  }
}

export async function listActivities(db: SQLiteDatabase): Promise<ActivitySummary[]> {
  const rows = await db.getAllAsync<Row>(`SELECT ${READ_COLS} FROM activities ORDER BY started_at DESC`);
  return rows.map(toSummary);
}

export async function getActivity(
  db: SQLiteDatabase,
  id: string,
): Promise<(ActivitySummary & { samples: RideSample[] }) | null> {
  const row = await db.getFirstAsync<Row & { samples: string }>(
    `SELECT ${READ_COLS}, samples FROM activities WHERE id = ?`,
    id,
  );
  if (!row) return null;
  return { ...toSummary(row), samples: JSON.parse(row.samples) as RideSample[] };
}

export async function deleteActivity(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM activities WHERE id = ?', id);
}
