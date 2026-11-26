import type { SQLiteDatabase } from 'expo-sqlite';
import { totalDurationS, type FtpTest, type PowerUnit, type Workout, type WorkoutBlock, type WorkoutFormat, type WorkoutStep } from '@mapride/core';

export interface WorkoutRecord extends Workout {
  id: string;
  origin: 'imported' | 'builtin' | 'created';
  category: string | null;
  durationS: number;
  favorite: boolean;
  createdAt: number;
  /** Bloques editables (entrenos creados en el editor). */
  blocks: WorkoutBlock[] | null;
  unit: PowerUnit | null;
  /** Test de FTP. */
  test: FtpTest | null;
}

interface Row {
  id: string;
  name: string;
  description: string | null;
  author: string | null;
  format: WorkoutFormat;
  origin: 'imported' | 'builtin' | 'created';
  category: string | null;
  duration_s: number;
  steps: string;
  favorite: number;
  created_at: number;
  blocks: string | null;
  unit: PowerUnit | null;
  test: FtpTest | null;
}

const toRecord = (r: Row): WorkoutRecord => ({
  id: r.id,
  name: r.name,
  description: r.description ?? undefined,
  author: r.author ?? undefined,
  format: r.format,
  origin: r.origin,
  category: r.category,
  durationS: r.duration_s,
  steps: JSON.parse(r.steps) as WorkoutStep[],
  favorite: r.favorite === 1,
  createdAt: r.created_at,
  blocks: r.blocks ? (JSON.parse(r.blocks) as WorkoutBlock[]) : null,
  unit: r.unit,
  test: r.test,
});

export async function listWorkouts(db: SQLiteDatabase, origin?: WorkoutRecord['origin']): Promise<WorkoutRecord[]> {
  // La biblioteca conserva su orden de definición (created_at = índice).
  const order = "ORDER BY CASE origin WHEN 'builtin' THEN created_at ELSE -created_at END";
  const rows = origin
    ? await db.getAllAsync<Row>(`SELECT * FROM workouts WHERE origin = ? ${order}`, origin)
    : await db.getAllAsync<Row>(`SELECT * FROM workouts ${order}`);
  return rows.map(toRecord);
}

export async function getWorkout(db: SQLiteDatabase, id: string): Promise<WorkoutRecord | null> {
  const row = await db.getFirstAsync<Row>('SELECT * FROM workouts WHERE id = ?', id);
  return row ? toRecord(row) : null;
}

export async function saveWorkout(
  db: SQLiteDatabase,
  w: Workout & {
    id: string;
    origin: WorkoutRecord['origin'];
    category?: string | null;
    originalPath?: string | null;
    blocks?: WorkoutBlock[] | null;
    unit?: PowerUnit | null;
    test?: FtpTest | null;
    createdAt?: number;
  },
): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO workouts
      (id, name, description, author, format, origin, category, duration_s, steps, original_path, favorite, created_at, blocks, unit, test)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT favorite FROM workouts WHERE id = ?), 0), ?, ?, ?, ?)`,
    w.id,
    w.name,
    w.description ?? null,
    w.author ?? null,
    w.format,
    w.origin,
    w.category ?? null,
    totalDurationS(w),
    JSON.stringify(w.steps),
    w.originalPath ?? null,
    w.id,
    w.createdAt ?? Date.now(),
    w.blocks ? JSON.stringify(w.blocks) : null,
    w.unit ?? null,
    w.test ?? null,
  );
}

export async function deleteWorkout(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync("DELETE FROM workouts WHERE id = ? AND origin != 'builtin'", id);
}
