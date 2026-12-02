import type { SQLiteDatabase } from 'expo-sqlite';
import { File, Paths } from 'expo-file-system';
import { encodeActivityFit, fitFileName } from '@mapride/core';
import { getActivity } from '../db/activities';
import { backend, backendConfig, BackendError } from './backend';

export type GarminSyncStatus = 'uploaded' | 'duplicate' | 'error';

export interface GarminSync {
  status: GarminSyncStatus | null;
  activityId: string | null;
  syncedAt: number | null;
  error: string | null;
}

export async function getGarminSync(db: SQLiteDatabase, activityId: string): Promise<GarminSync> {
  const r = await db.getFirstAsync<{ garmin_status: string | null; garmin_activity_id: string | null; garmin_synced_at: number | null; garmin_error: string | null }>(
    'SELECT garmin_status, garmin_activity_id, garmin_synced_at, garmin_error FROM activities WHERE id = ?',
    activityId,
  );
  return {
    status: (r?.garmin_status as GarminSyncStatus | null) ?? null,
    activityId: r?.garmin_activity_id ?? null,
    syncedAt: r?.garmin_synced_at ?? null,
    error: r?.garmin_error ?? null,
  };
}

async function setSync(db: SQLiteDatabase, id: string, s: Omit<GarminSync, 'syncedAt'>): Promise<void> {
  await db.runAsync(
    'UPDATE activities SET garmin_status = ?, garmin_activity_id = ?, garmin_synced_at = ?, garmin_error = ? WHERE id = ?',
    s.status,
    s.activityId,
    Date.now(),
    s.error,
    id,
  );
}

/**
 * Sube una actividad guardada a Garmin Connect a través del backend. El id de la
 * actividad sirve de identificador externo: subirla dos veces no la duplica.
 */
export async function uploadActivityToGarmin(db: SQLiteDatabase, backendUrl: string, activityId: string, ftpW: number): Promise<GarminSync> {
  const cfg = await backendConfig(backendUrl);
  if (!cfg) throw new BackendError('Configura el servidor de MapRide en Garmin Connect (Perfil).', 'not_configured');
  const a = await getActivity(db, activityId);
  if (!a) throw new BackendError('Actividad no encontrada', 'not_found');
  const bytes = encodeActivityFit({ samples: a.samples, includePosition: a.routeId != null, ftpW });
  const name = fitFileName(a.routeName, a.startedAt);
  const file = new File(Paths.cache, `garmin-${activityId}.fit`);
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes);
  try {
    const r = await backend.uploadActivity(cfg, file.uri, name, activityId);
    const sync = { status: r.status, activityId: r.garminActivityId != null ? String(r.garminActivityId) : null, error: null };
    await setSync(db, activityId, sync);
    return { ...sync, syncedAt: Date.now() };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await setSync(db, activityId, { status: 'error', activityId: null, error: msg });
    throw e;
  } finally {
    if (file.exists) file.delete();
  }
}
