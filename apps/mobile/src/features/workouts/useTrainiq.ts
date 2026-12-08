import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { isTrainiqConnected, trainiqWorkouts, TrainiqError, type TrainiqWorkout } from '../../services/trainiq';

/** Cada cuánto se vuelve a pedir a Trainiq (al entrar en Entrena). */
const REFRESH_MS = 10 * 60_000;

let cache: { at: number; items: TrainiqWorkout[] } | null = null;

/** Olvida la caché (al conectar o desconectar Trainiq). */
export const resetTrainiqCache = () => {
  cache = null;
};

export interface TrainiqState {
  /** null mientras se comprueba. */
  connected: boolean | null;
  items: TrainiqWorkout[];
  loading: boolean;
  error: string | null;
  reload(): void;
}

/** Entrenos de bici de Trainiq pendientes (de hoy en adelante; los de ayer si no se hicieron). */
export function useTrainiq(): TrainiqState {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [items, setItems] = useState<TrainiqWorkout[]>(() => cache?.items ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        const ok = await isTrainiqConnected();
        if (!alive) return;
        setConnected(ok);
        if (!ok) {
          setItems([]);
          return;
        }
        if (cache && Date.now() - cache.at < REFRESH_MS && tick === 0) {
          setItems(cache.items);
          return;
        }
        setLoading(true);
        try {
          const r = await trainiqWorkouts();
          cache = { at: Date.now(), items: r.workouts };
          if (alive) {
            setItems(r.workouts);
            setError(null);
          }
        } catch (e) {
          if (!alive) return;
          if (e instanceof TrainiqError && e.code === 'not_connected') setConnected(false);
          setError(e instanceof Error ? e.message : String(e));
        } finally {
          if (alive) setLoading(false);
        }
      })();
      return () => {
        alive = false;
      };
    }, [tick]),
  );

  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  // Pendientes: lo de hoy en adelante y lo de días anteriores que no se hizo.
  const pending = items.filter((w) => w.date >= iso || !w.done);
  return {
    connected,
    items: pending,
    loading,
    error,
    reload: () => {
      cache = null;
      setTick((t) => t + 1);
    },
  };
}

/** «Hoy», «Mañana», «Ayer» o «mié 10». */
export function trainiqDayLabel(date: string, now = new Date()): string {
  const d = new Date(`${date}T12:00:00`);
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const diff = Math.round((d.getTime() - base.getTime()) / 86_400_000);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  if (diff === -1) return 'Ayer';
  return d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' }).replace('.', '');
}
