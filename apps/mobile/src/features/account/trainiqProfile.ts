import type { SQLiteDatabase } from 'expo-sqlite';
import { isTrainiqConnected, trainiqAthlete, type TrainiqAthlete } from '../../services/trainiq';
import { useSettings, type AppSettings } from '../../state/settings';

/** Como mucho una consulta cada este tiempo (al abrir la app o volver a ella). */
const MIN_INTERVAL_MS = 15 * 60_000;
let lastAt = 0;
let running: Promise<SyncedFields | null> | null = null;

export type SyncedFields = Partial<Pick<AppSettings, 'ftpW' | 'riderMassKg' | 'maxHr' | 'restHr'>>;

/** Cambios que hay que aplicar a los ajustes (solo los datos que Trainiq tiene y que difieren). */
export function athletePatch(a: TrainiqAthlete, s: AppSettings): SyncedFields {
  const patch: SyncedFields = {};
  const ok = (v: number | null, lo: number, hi: number): v is number => v != null && Number.isFinite(v) && v >= lo && v <= hi;
  if (ok(a.ftp, 50, 600) && Math.round(a.ftp) !== s.ftpW) patch.ftpW = Math.round(a.ftp);
  if (ok(a.weightKg, 30, 200)) {
    const kg = Math.round(a.weightKg * 10) / 10;
    if (Math.abs(kg - s.riderMassKg) >= 0.05) patch.riderMassKg = kg;
  }
  if (ok(a.maxHr, 120, 230) && Math.round(a.maxHr) !== s.maxHr) patch.maxHr = Math.round(a.maxHr);
  if (ok(a.restHr, 30, 110) && Math.round(a.restHr) !== s.restHr) patch.restHr = Math.round(a.restHr);
  return patch;
}

/**
 * Con Trainiq conectado y la opción activada, copia en los ajustes su FTP, peso y FC
 * máxima y en reposo. Devuelve lo que cambió (o null si no se consultó). `force` se
 * salta el intervalo mínimo (al conectar o al pulsar «Actualizar ahora»).
 */
export function syncTrainiqProfile(db: SQLiteDatabase, force = false): Promise<SyncedFields | null> {
  running ??= (async () => {
    try {
      const st = useSettings.getState();
      if (!st.settings.trainiqProfile) return null;
      if (!force && Date.now() - lastAt < MIN_INTERVAL_MS) return null;
      if (!(await isTrainiqConnected())) return null;
      const athlete = await trainiqAthlete();
      lastAt = Date.now();
      const patch = athletePatch(athlete, useSettings.getState().settings);
      // Solo se escribe si cambia algo (o al forzarlo): cada cambio de ajustes se sincroniza.
      if (force || Object.keys(patch).length > 0 || useSettings.getState().settings.trainiqProfileAt === 0) {
        await useSettings.getState().update(db, { ...patch, trainiqProfileAt: lastAt });
      }
      return patch;
    } finally {
      running = null;
    }
  })();
  return running;
}
