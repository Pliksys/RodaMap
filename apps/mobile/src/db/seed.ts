import type { SQLiteDatabase } from 'expo-sqlite';
import { LIBRARY, processRoute } from '@mapride/core';
import { saveWorkout } from './workouts';
import builtinRoutes from '../data/builtin-routes.json';
import { hashString } from '../util/id';
import { upsertRoute, type RouteCategory } from './routes';
import { getSetting, setSetting } from './settings';

interface BuiltinRoute {
  id: string;
  name: string;
  category: RouteCategory;
  region: string;
  description: string;
  source: string;
  points: [number, number, number | null][];
}

const ROUTES = builtinRoutes as BuiltinRoute[];
const VERSION_KEY = 'builtinRoutesVersion';

/** Inserta/actualiza las rutas precargadas cuando cambia el paquete de datos. */
export async function seedBuiltinRoutes(db: SQLiteDatabase): Promise<void> {
  const version = hashString(JSON.stringify(ROUTES));
  if ((await getSetting<string>(db, VERSION_KEY)) === version) return;
  await db.withTransactionAsync(async () => {
    // Se borran sólo las precargadas que ya no existen (así se conservan las favoritas).
    const ids = ROUTES.map((r) => `builtin:${r.id}`);
    await db.runAsync(
      `DELETE FROM routes WHERE origin = 'builtin' AND id NOT IN (${ids.map(() => '?').join(',')})`,
      ...ids,
    );
    for (const r of ROUTES) {
      const data = processRoute(r.points.map(([lat, lon, ele]) => ({ lat, lon, ele: ele ?? undefined })));
      await upsertRoute(db, {
        id: `builtin:${r.id}`,
        name: r.name,
        category: r.category,
        region: r.region,
        description: r.description,
        origin: 'builtin',
        sourceNote: r.source,
        data,
      });
    }
  });
  await setSetting(db, VERSION_KEY, version);
}

const LIBRARY_KEY = 'libraryWorkoutsVersion';

/** Inserta/actualiza la biblioteca de entrenos MapRide cuando cambia. */
export async function seedLibraryWorkouts(db: SQLiteDatabase): Promise<void> {
  const version = hashString(JSON.stringify(LIBRARY));
  if ((await getSetting<string>(db, LIBRARY_KEY)) === version) return;
  await db.withTransactionAsync(async () => {
    const ids = LIBRARY.map((w) => `lib:${w.id}`);
    await db.runAsync(
      `DELETE FROM workouts WHERE origin = 'builtin' AND id NOT IN (${ids.map(() => '?').join(',')})`,
      ...ids,
    );
    for (const [i, w] of LIBRARY.entries()) {
      await saveWorkout(db, { ...w, id: `lib:${w.id}`, origin: 'builtin', category: w.category, test: w.test ?? null, createdAt: i });
    }
  });
  await setSetting(db, LIBRARY_KEY, version);
}
