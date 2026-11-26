import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Migraciones por versión (PRAGMA user_version). Añadir siempre al final;
 * nunca modificar una migración ya publicada.
 */
const MIGRATIONS: string[] = [
  // v1
  `
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS routes (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    region TEXT,
    description TEXT,
    origin TEXT NOT NULL,            -- 'builtin' | 'imported'
    source_note TEXT,
    distance_m REAL NOT NULL,
    ascent_m REAL NOT NULL,
    max_ele_m REAL,
    data TEXT NOT NULL,              -- ProcessedRoute en JSON
    original_path TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activities (
    id TEXT PRIMARY KEY NOT NULL,
    route_id TEXT,
    route_name TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    elapsed_s REAL NOT NULL,
    distance_m REAL NOT NULL,
    ascent_m REAL NOT NULL,
    avg_power_w REAL,
    max_power_w REAL,
    avg_speed_ms REAL,
    avg_hr REAL,
    max_hr REAL,
    avg_cadence REAL,
    samples TEXT NOT NULL,           -- RideSample[] en JSON
    fit_path TEXT,
    sync_status TEXT
  );
  CREATE INDEX IF NOT EXISTS activities_started_at ON activities (started_at DESC);
  `,
  // v2: tarjetas de rutas (perfil reducido, pendiente máxima) y favoritas
  `
  ALTER TABLE routes ADD COLUMN profile TEXT;
  ALTER TABLE routes ADD COLUMN max_grade REAL;
  ALTER TABLE routes ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
  `,
];

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version]!;
    await db.withTransactionAsync(async () => {
      await db.execAsync(sql);
    });
    version += 1;
    await db.execAsync(`PRAGMA user_version = ${version}`);
  }
}
