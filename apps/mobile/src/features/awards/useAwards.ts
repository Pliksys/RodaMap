import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';
import { evaluateAwards, listUnlocks, type AwardsResult } from '@mapride/core';
import { listActivities } from '../../db/activities';
import { listRoutes } from '../../db/routes';

/** Logros y trofeos calculados a partir del historial. */
export async function computeAwards(db: SQLiteDatabase): Promise<AwardsResult> {
  const [acts, routes] = await Promise.all([listActivities(db), listRoutes(db)]);
  const routeLengthM = Object.fromEntries(routes.map((r) => [r.id, r.distanceM]));
  return evaluateAwards(acts, { routeLengthM });
}

interface AwardsStore {
  result: AwardsResult | null;
  refresh(db: SQLiteDatabase): Promise<AwardsResult>;
}

export const useAwards = create<AwardsStore>((set) => ({
  result: null,
  async refresh(db) {
    const result = await computeAwards(db);
    set({ result });
    return result;
  },
}));

/** Número de desbloqueos posteriores a la última vez que se miraron. */
export function countNew(result: AwardsResult | null, seenAt: number): number {
  if (!result) return 0;
  return listUnlocks(result).filter((u) => u.at > seenAt).length;
}
