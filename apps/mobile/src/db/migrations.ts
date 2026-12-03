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
  // v3: entrenamientos estructurados
  `
  CREATE TABLE IF NOT EXISTS workouts (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    author TEXT,
    format TEXT NOT NULL,            -- 'zwo' | 'erg' | 'mrc' | 'fit' | 'mapride'
    origin TEXT NOT NULL,            -- 'imported' | 'builtin' | 'created'
    category TEXT,
    duration_s REAL NOT NULL,
    steps TEXT NOT NULL,             -- WorkoutStep[] en JSON
    original_path TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  ALTER TABLE activities ADD COLUMN workout_id TEXT;
  ALTER TABLE activities ADD COLUMN workout_name TEXT;
  `,
  // v4: biblioteca, tests de FTP y entrenos creados en el editor
  `
  ALTER TABLE workouts ADD COLUMN blocks TEXT;
  ALTER TABLE workouts ADD COLUMN unit TEXT;
  ALTER TABLE workouts ADD COLUMN test TEXT;
  `,
  // v5: carga (TSS/NP) y mejores marcas por actividad (curva de forma y récords)
  `
  ALTER TABLE activities ADD COLUMN np_w REAL;
  ALTER TABLE activities ADD COLUMN tss REAL;
  ALTER TABLE activities ADD COLUMN bests TEXT;
  `,
  // v6: sincronización con Garmin Connect (fase 4)
  `
  ALTER TABLE activities ADD COLUMN garmin_status TEXT;      -- 'uploaded' | 'duplicate' | 'error'
  ALTER TABLE activities ADD COLUMN garmin_activity_id TEXT;
  ALTER TABLE activities ADD COLUMN garmin_synced_at INTEGER;
  ALTER TABLE activities ADD COLUMN garmin_error TEXT;
  `,
  // v7: copia en el servidor. Los triggers anotan en sync_outbox cada cambio de
  // lo que se sincroniza (actividades, rutas importadas, entrenos propios,
  // favoritas de las rutas precargadas y ajustes); al aplicar lo que baja del
  // servidor se pone sync_meta.applying = 1 para no volver a anotarlo.
  `
  CREATE TABLE IF NOT EXISTS sync_outbox (
    kind TEXT NOT NULL,
    item_id TEXT NOT NULL,
    changed_at INTEGER NOT NULL,
    PRIMARY KEY (kind, item_id)
  );
  CREATE TABLE IF NOT EXISTS sync_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    applying INTEGER NOT NULL DEFAULT 0,
    cursor INTEGER NOT NULL DEFAULT 0,
    user_id INTEGER
  );
  INSERT OR IGNORE INTO sync_meta (id) VALUES (1);
  CREATE TRIGGER sync_activities_ins AFTER INSERT ON activities
    WHEN (SELECT applying FROM sync_meta) = 0
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('activity', NEW.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_activities_upd AFTER UPDATE ON activities
    WHEN (SELECT applying FROM sync_meta) = 0
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('activity', NEW.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_activities_del AFTER DELETE ON activities
    WHEN (SELECT applying FROM sync_meta) = 0
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('activity', OLD.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_routes_ins AFTER INSERT ON routes
    WHEN (SELECT applying FROM sync_meta) = 0 AND NEW.origin = 'imported'
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('route', NEW.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_routes_upd AFTER UPDATE ON routes
    WHEN (SELECT applying FROM sync_meta) = 0 AND NEW.origin = 'imported'
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('route', NEW.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_routes_del AFTER DELETE ON routes
    WHEN (SELECT applying FROM sync_meta) = 0 AND OLD.origin = 'imported'
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('route', OLD.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_routes_fav AFTER UPDATE OF favorite ON routes
    WHEN (SELECT applying FROM sync_meta) = 0 AND NEW.origin = 'builtin'
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('fav', NEW.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_workouts_ins AFTER INSERT ON workouts
    WHEN (SELECT applying FROM sync_meta) = 0 AND NEW.origin != 'builtin'
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('workout', NEW.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_workouts_upd AFTER UPDATE ON workouts
    WHEN (SELECT applying FROM sync_meta) = 0 AND NEW.origin != 'builtin'
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('workout', NEW.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_workouts_del AFTER DELETE ON workouts
    WHEN (SELECT applying FROM sync_meta) = 0 AND OLD.origin != 'builtin'
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('workout', OLD.id, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_settings_ins AFTER INSERT ON settings
    WHEN (SELECT applying FROM sync_meta) = 0 AND NEW.key IN ('appSettings', 'activePlan')
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('setting', NEW.key, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
  CREATE TRIGGER sync_settings_upd AFTER UPDATE ON settings
    WHEN (SELECT applying FROM sync_meta) = 0 AND NEW.key IN ('appSettings', 'activePlan')
    BEGIN INSERT OR REPLACE INTO sync_outbox (kind, item_id, changed_at) VALUES ('setting', NEW.key, CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)); END;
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
