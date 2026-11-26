import type { SQLiteDatabase } from 'expo-sqlite';
import type { ProcessedRoute } from '@mapride/core';

export type RouteCategory = 'puertos' | 'valencia-alicante' | 'circuitos' | 'triatlon' | 'importadas';

export const CATEGORY_LABELS: Record<RouteCategory, string> = {
  puertos: 'Puertos míticos',
  'valencia-alicante': 'Valencia / Alicante',
  circuitos: 'Circuitos',
  triatlon: 'Triatlón',
  importadas: 'Importadas',
};

export interface RouteSummary {
  id: string;
  name: string;
  category: RouteCategory;
  region: string | null;
  description: string | null;
  origin: 'builtin' | 'imported';
  sourceNote: string | null;
  distanceM: number;
  ascentM: number;
  maxEleM: number | null;
}

export interface RouteRecord extends RouteSummary {
  data: ProcessedRoute;
}

interface Row {
  id: string;
  name: string;
  category: RouteCategory;
  region: string | null;
  description: string | null;
  origin: 'builtin' | 'imported';
  source_note: string | null;
  distance_m: number;
  ascent_m: number;
  max_ele_m: number | null;
  data?: string;
}

const toSummary = (r: Row): RouteSummary => ({
  id: r.id,
  name: r.name,
  category: r.category,
  region: r.region,
  description: r.description,
  origin: r.origin,
  sourceNote: r.source_note,
  distanceM: r.distance_m,
  ascentM: r.ascent_m,
  maxEleM: r.max_ele_m,
});

const SUMMARY_COLS =
  'id, name, category, region, description, origin, source_note, distance_m, ascent_m, max_ele_m';

export async function listRoutes(db: SQLiteDatabase): Promise<RouteSummary[]> {
  const rows = await db.getAllAsync<Row>(
    `SELECT ${SUMMARY_COLS} FROM routes ORDER BY origin DESC, category, name COLLATE NOCASE`,
  );
  return rows.map(toSummary);
}

export async function getRoute(db: SQLiteDatabase, id: string): Promise<RouteRecord | null> {
  const row = await db.getFirstAsync<Row>(`SELECT ${SUMMARY_COLS}, data FROM routes WHERE id = ?`, id);
  if (!row) return null;
  return { ...toSummary(row), data: JSON.parse(row.data!) as ProcessedRoute };
}

export interface UpsertRoute {
  id: string;
  name: string;
  category: RouteCategory;
  region?: string | null;
  description?: string | null;
  origin: 'builtin' | 'imported';
  sourceNote?: string | null;
  data: ProcessedRoute;
  originalPath?: string | null;
}

export async function upsertRoute(db: SQLiteDatabase, r: UpsertRoute): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO routes
      (id, name, category, region, description, origin, source_note, distance_m, ascent_m, max_ele_m, data, original_path, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    r.id,
    r.name,
    r.category,
    r.region ?? null,
    r.description ?? null,
    r.origin,
    r.sourceNote ?? null,
    r.data.totalDistanceM,
    r.data.totalAscentM,
    r.data.hasElevation ? r.data.maxEleM : null,
    JSON.stringify(r.data),
    r.originalPath ?? null,
    Date.now(),
  );
}

export async function deleteRoute(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM routes WHERE id = ? AND origin = ?', id, 'imported');
}
