import type { SQLiteDatabase } from 'expo-sqlite';
import { migrate } from './migrations';
import { seedBuiltinRoutes, seedLibraryWorkouts } from './seed';
import { backfillCardData } from './routes';
import { backfillLoadMetrics } from './activities';
import { useSettings } from '../state/settings';
import { useDevices } from '../state/devices';

export const DATABASE_NAME = 'mapride.db';

/** Se ejecuta una vez al abrir la base de datos (SQLiteProvider.onInit). */
export async function initDatabase(db: SQLiteDatabase): Promise<void> {
  await migrate(db);
  await seedBuiltinRoutes(db);
  await seedLibraryWorkouts(db);
  await backfillCardData(db);
  await useSettings.getState().load(db);
  await backfillLoadMetrics(db, useSettings.getState().settings.ftpW);
  await useDevices.getState().load(db);
}
