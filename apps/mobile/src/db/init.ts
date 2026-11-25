import type { SQLiteDatabase } from 'expo-sqlite';
import { migrate } from './migrations';
import { seedBuiltinRoutes } from './seed';
import { useSettings } from '../state/settings';

export const DATABASE_NAME = 'mapride.db';

/** Se ejecuta una vez al abrir la base de datos (SQLiteProvider.onInit). */
export async function initDatabase(db: SQLiteDatabase): Promise<void> {
  await migrate(db);
  await seedBuiltinRoutes(db);
  await useSettings.getState().load(db);
}
