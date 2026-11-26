import type { SQLiteDatabase } from 'expo-sqlite';
import { elevationProfile, type ProcessedRoute, type ProfilePoint } from '@mapride/core';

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
  /** Perfil reducido (~80 puntos) para tarjetas y estimaciones. */
  profile: ProfilePoint[];
  /** Pendiente máxima (fracción). */
  maxGrade: number;
  favorite: boolean;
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
  profile: string | null;
  max_grade: number | null;
  favorite: number;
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
  profile: r.profile ? (JSON.parse(r.profile) as ProfilePoint[]) : [],
  maxGrade: r.max_grade ?? 0,
  favorite: r.favorite === 1,
});

const SUMMARY_COLS =
  'id, name, category, region, description, origin, source_note, distance_m, ascent_m, max_ele_m, profile, max_grade, favorite';

/** Datos derivados para las tarjetas. */
export function cardData(data: ProcessedRoute): { profile: ProfilePoint[]; maxGrade: number } {
  const round = (x: number) => Math.round(x * 10) / 10;
  const profile = elevationProfile(data, 80).map((p) => ({ d: round(p.d), e: round(p.e) }));
  const maxGrade = data.grade.reduce((m, g) => Math.max(m, g), 0);
  return { profile, maxGrade };
}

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
  const card = cardData(r.data);
  const fav = await db.getFirstAsync<{ favorite: number }>('SELECT favorite FROM routes WHERE id = ?', r.id);
  await db.runAsync(
    `INSERT OR REPLACE INTO routes
      (id, name, category, region, description, origin, source_note, distance_m, ascent_m, max_ele_m, data, original_path, created_at, profile, max_grade, favorite)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    JSON.stringify(card.profile),
    card.maxGrade,
    fav?.favorite ?? 0,
  );
}

export async function setFavorite(db: SQLiteDatabase, id: string, favorite: boolean): Promise<void> {
  await db.runAsync('UPDATE routes SET favorite = ? WHERE id = ?', favorite ? 1 : 0, id);
}

/** Rellena perfil y pendiente máxima de rutas guardadas antes de la migración v2. */
export async function backfillCardData(db: SQLiteDatabase): Promise<void> {
  const rows = await db.getAllAsync<{ id: string; data: string }>('SELECT id, data FROM routes WHERE profile IS NULL');
  for (const row of rows) {
    const card = cardData(JSON.parse(row.data) as ProcessedRoute);
    await db.runAsync(
      'UPDATE routes SET profile = ?, max_grade = ? WHERE id = ?',
      JSON.stringify(card.profile),
      card.maxGrade,
      row.id,
    );
  }
}

export async function deleteRoute(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM routes WHERE id = ? AND origin = ?', id, 'imported');
}
