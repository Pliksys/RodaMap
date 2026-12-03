import type { SQLiteDatabase } from 'expo-sqlite';
import { backend, type BackendConfig, type SyncItem, type SyncKind } from './backend';
import { useSettings } from '../state/settings';

/**
 * Copia de los datos de la app en el servidor (para no perderlos al reinstalar
 * o al cambiar de móvil).
 *
 * - Los triggers de SQLite (migración v7) anotan cada cambio en `sync_outbox`.
 * - `syncNow` baja primero lo nuevo del servidor y luego sube lo pendiente.
 * - Gana el cambio más reciente (hora del cambio en el móvil).
 * - La primera vez que un usuario sincroniza en esta instalación se marca todo
 *   lo local como pendiente pero "antiguo": si el servidor ya tiene ese dato,
 *   gana el del servidor; si no lo tiene, se sube.
 */

interface Table {
  table: string;
  /** Condición de las filas que se sincronizan. */
  where: string;
  /** Columnas que solo valen en este móvil (rutas de archivos locales). */
  local: string[];
}

const TABLES: Record<'activity' | 'route' | 'workout', Table> = {
  activity: { table: 'activities', where: '1 = 1', local: ['fit_path', 'sync_status'] },
  route: { table: 'routes', where: "origin = 'imported'", local: ['original_path'] },
  workout: { table: 'workouts', where: "origin != 'builtin'", local: ['original_path'] },
};

const SETTING_KEYS = ['appSettings', 'activePlan'];
/** Máximo aproximado de bytes por envío. */
const PUSH_BYTES = 3_000_000;
const PUSH_ITEMS = 100;

export interface SyncResult {
  pulled: number;
  pushed: number;
}

let running: Promise<SyncResult> | null = null;

/** Sincroniza (una sola a la vez: si ya hay una en marcha, se espera a esa). */
export function syncNow(
  db: SQLiteDatabase,
  cfg: BackendConfig,
  userId: number,
  /** Se llama al terminar de bajar (antes de subir lo pendiente). */
  onPulled?: (pulled: number) => void,
): Promise<SyncResult> {
  running ??= (async () => {
    try {
      await prepareForUser(db, userId);
      const pulled = await pull(db, cfg);
      onPulled?.(pulled);
      const pushed = await push(db, cfg);
      return { pulled, pushed };
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Elementos pendientes de subir. */
export async function pendingCount(db: SQLiteDatabase): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM sync_outbox');
  return r?.n ?? 0;
}

async function prepareForUser(db: SQLiteDatabase, userId: number): Promise<void> {
  const meta = await db.getFirstAsync<{ user_id: number | null }>('SELECT user_id FROM sync_meta WHERE id = 1');
  if (meta?.user_id === userId) return;
  await db.withTransactionAsync(async () => {
    // Lo hecho antes de la primera sincronización cuenta como antiguo.
    await db.runAsync('UPDATE sync_outbox SET changed_at = 1');
    for (const [kind, t] of Object.entries(TABLES)) {
      await db.runAsync(
        `INSERT OR IGNORE INTO sync_outbox (kind, item_id, changed_at) SELECT ?, id, 1 FROM ${t.table} WHERE ${t.where}`,
        kind,
      );
    }
    await db.runAsync(
      "INSERT OR IGNORE INTO sync_outbox (kind, item_id, changed_at) SELECT 'fav', id, 1 FROM routes WHERE origin = 'builtin' AND favorite = 1",
    );
    await db.runAsync(
      `INSERT OR IGNORE INTO sync_outbox (kind, item_id, changed_at) SELECT 'setting', key, 1 FROM settings WHERE key IN (${SETTING_KEYS.map(() => '?').join(',')})`,
      ...SETTING_KEYS,
    );
    await db.runAsync('UPDATE sync_meta SET user_id = ?, cursor = 0 WHERE id = 1', userId);
  });
}

// --- bajar -------------------------------------------------------------------

async function pull(db: SQLiteDatabase, cfg: BackendConfig): Promise<number> {
  let applied = 0;
  let settingsChanged = false;
  const columns = new Map<string, Set<string>>();
  for (;;) {
    const meta = await db.getFirstAsync<{ cursor: number }>('SELECT cursor FROM sync_meta WHERE id = 1');
    const page = await backend.syncPull(cfg, meta?.cursor ?? 0);
    await db.withExclusiveTransactionAsync(async (tx) => {
      await tx.runAsync('UPDATE sync_meta SET applying = 1 WHERE id = 1');
      try {
        for (const item of page.items) {
          const local = await tx.getFirstAsync<{ changed_at: number }>(
            'SELECT changed_at FROM sync_outbox WHERE kind = ? AND item_id = ?',
            item.kind,
            item.id,
          );
          // Cambio local más reciente pendiente de subir: gana el local.
          if (local && local.changed_at > item.updatedAt) continue;
          await apply(tx, item, columns);
          await tx.runAsync('DELETE FROM sync_outbox WHERE kind = ? AND item_id = ?', item.kind, item.id);
          if (item.kind === 'setting') settingsChanged = true;
          applied += 1;
        }
        await tx.runAsync('UPDATE sync_meta SET cursor = ? WHERE id = 1', page.cursor);
      } finally {
        await tx.runAsync('UPDATE sync_meta SET applying = 0 WHERE id = 1');
      }
    });
    if (!page.more) break;
  }
  if (settingsChanged) await useSettings.getState().load(db);
  return applied;
}

async function tableColumns(db: SQLiteDatabase, table: string, cache: Map<string, Set<string>>): Promise<Set<string>> {
  let cols = cache.get(table);
  if (!cols) {
    const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
    cols = new Set(rows.map((r) => r.name));
    cache.set(table, cols);
  }
  return cols;
}

async function apply(db: SQLiteDatabase, item: SyncItem, cache: Map<string, Set<string>>): Promise<void> {
  if (item.kind === 'setting') {
    if (!SETTING_KEYS.includes(item.id)) return;
    if (item.deleted || typeof item.data?.value !== 'string') {
      await db.runAsync('DELETE FROM settings WHERE key = ?', item.id);
      return;
    }
    let value = item.data.value;
    if (item.id === 'appSettings') {
      // La dirección del servidor es la de esta instalación (con la que se ha entrado).
      const parsed = JSON.parse(value) as Record<string, unknown>;
      parsed.backendUrl = useSettings.getState().settings.backendUrl || parsed.backendUrl;
      value = JSON.stringify(parsed);
    }
    await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', item.id, value);
    return;
  }
  if (item.kind === 'fav') {
    if (!item.deleted) await db.runAsync("UPDATE routes SET favorite = ? WHERE id = ? AND origin = 'builtin'", item.data?.favorite ? 1 : 0, item.id);
    return;
  }
  const t = TABLES[item.kind];
  if (!t) return;
  if (item.deleted || !item.data) {
    await db.runAsync(`DELETE FROM ${t.table} WHERE id = ? AND ${t.where}`, item.id);
    return;
  }
  const cols = await tableColumns(db, t.table, cache);
  const entries = Object.entries(item.data).filter(([k]) => cols.has(k) && !t.local.includes(k));
  if (!entries.some(([k]) => k === 'id')) return;
  await db.runAsync(
    `INSERT OR REPLACE INTO ${t.table} (${entries.map(([k]) => k).join(', ')}) VALUES (${entries.map(() => '?').join(', ')})`,
    ...entries.map(([, v]) => (v === undefined ? null : (v as string | number | null))),
  );
}

// --- subir -------------------------------------------------------------------

interface Pending {
  kind: SyncKind;
  item_id: string;
  changed_at: number;
}

async function readItem(db: SQLiteDatabase, p: Pending): Promise<SyncItem | null> {
  const base = { kind: p.kind, id: p.item_id, updatedAt: p.changed_at };
  if (p.kind === 'setting') {
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', p.item_id);
    return row ? { ...base, deleted: false, data: { value: row.value } } : { ...base, deleted: true, data: null };
  }
  if (p.kind === 'fav') {
    const row = await db.getFirstAsync<{ favorite: number }>("SELECT favorite FROM routes WHERE id = ? AND origin = 'builtin'", p.item_id);
    return row ? { ...base, deleted: false, data: { favorite: row.favorite === 1 } } : null;
  }
  const t = TABLES[p.kind];
  if (!t) return null;
  const row = await db.getFirstAsync<Record<string, unknown>>(`SELECT * FROM ${t.table} WHERE id = ? AND ${t.where}`, p.item_id);
  if (!row) return { ...base, deleted: true, data: null };
  for (const k of t.local) delete row[k];
  return { ...base, deleted: false, data: row };
}

async function push(db: SQLiteDatabase, cfg: BackendConfig): Promise<number> {
  const pending = await db.getAllAsync<Pending>('SELECT kind, item_id, changed_at FROM sync_outbox ORDER BY changed_at');
  let pushed = 0;
  let batch: { item: SyncItem; p: Pending }[] = [];
  let bytes = 0;

  const flush = async () => {
    if (!batch.length) return;
    await backend.syncPush(cfg, batch.map((b) => b.item));
    for (const { p } of batch) {
      // Si cambió mientras se subía, se queda pendiente para la próxima vez.
      await db.runAsync('DELETE FROM sync_outbox WHERE kind = ? AND item_id = ? AND changed_at = ?', p.kind, p.item_id, p.changed_at);
    }
    pushed += batch.length;
    batch = [];
    bytes = 0;
  };

  for (const p of pending) {
    const item = await readItem(db, p);
    if (!item) {
      await db.runAsync('DELETE FROM sync_outbox WHERE kind = ? AND item_id = ? AND changed_at = ?', p.kind, p.item_id, p.changed_at);
      continue;
    }
    const size = item.data ? JSON.stringify(item.data).length : 50;
    if (batch.length && (bytes + size > PUSH_BYTES || batch.length >= PUSH_ITEMS)) await flush();
    batch.push({ item, p });
    bytes += size;
  }
  await flush();
  return pushed;
}
