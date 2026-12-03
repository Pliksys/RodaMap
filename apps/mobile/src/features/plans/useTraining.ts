import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import {
  allTimeRecords,
  dailyTss,
  fitnessSeries,
  planProgress,
  planSchedule,
  PLANS,
  sessionStatus,
  startOfDay,
} from '@mapride/core';
import { listActivities, type ActivitySummary } from '../../db/activities';
import { getActivePlan, libraryWorkoutId, type ActivePlan } from '../../db/plan';
import { useAccount } from '../../state/account';

/**
 * Estado de entrenamiento compartido por Inicio, Entrena y Perfil:
 * actividades, curva de forma, récords y plan en curso.
 */
export function useTraining(fitnessDays = 90) {
  const db = useSQLiteContext();
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const [active, setActive] = useState<ActivePlan | null>(null);

  const dataVersion = useAccount((s) => s.dataVersion);
  const reload = useCallback(() => {
    void listActivities(db).then(setActivities);
    void getActivePlan(db).then(setActive);
    // dataVersion: recarga al llegar datos del servidor
  }, [db, dataVersion]);
  useFocusEffect(reload);

  const now = Date.now();
  const fitness = useMemo(() => {
    const tss = dailyTss(activities);
    const first = activities.length ? Math.min(...activities.map((a) => a.startedAt)) : now;
    // Se calcula desde la primera actividad para que CTL/ATL sean correctos y se muestran los últimos N días.
    const all = fitnessSeries(tss, Math.min(first, now - fitnessDays * 86_400_000), now);
    return all.slice(-fitnessDays);
  }, [activities, now, fitnessDays]);
  const records = useMemo(() => allTimeRecords(activities), [activities]);

  const plan = useMemo(() => {
    if (!active) return null;
    const def = PLANS.find((p) => p.id === active.planId);
    if (!def) return null;
    const schedule = planSchedule(def, active.startMs);
    const acts = activities.map((a) => ({ startedAt: a.startedAt, workoutId: a.workoutId }));
    const withStatus = schedule.map((s) => ({ ...s, status: sessionStatus(s, acts, now, libraryWorkoutId) }));
    const today = startOfDay(now);
    const todaySession = withStatus.find((s) => s.day === today) ?? null;
    const next = withStatus.find((s) => s.day > today) ?? null;
    return { def, active, schedule: withStatus, todaySession, next, progress: planProgress(schedule, acts, now, libraryWorkoutId) };
  }, [active, activities, now]);

  return { activities, fitness, records, plan, reload };
}
