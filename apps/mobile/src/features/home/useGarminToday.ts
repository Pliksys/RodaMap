import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { backend, backendConfig, type ScheduledWorkout } from '../../services/backend';
import { todayIso } from '../../services/garmin-import';
import { useAccount } from '../../state/account';
import { useSettings } from '../../state/settings';

/** Cada cuánto se vuelve a mirar el calendario de Garmin (al entrar en Inicio). */
const REFRESH_MS = 30 * 60_000;

let cache: { day: string; at: number; items: ScheduledWorkout[] } | null = null;

/**
 * Entrenos de ciclismo programados hoy en el calendario de Garmin Connect
 * (planes de Garmin Coach, entrenos que te pone tu entrenador, etc.).
 * Sin conexión con el servidor o sin Garmin conectado, lista vacía.
 */
export function useGarminToday(): ScheduledWorkout[] {
  const active = useAccount((s) => s.status === 'active');
  const [items, setItems] = useState<ScheduledWorkout[]>(() => (cache?.day === todayIso() ? cache.items : []));

  useFocusEffect(
    useCallback(() => {
      if (!active) return;
      const day = todayIso();
      if (cache?.day === day && Date.now() - cache.at < REFRESH_MS) {
        setItems(cache.items);
        return;
      }
      let alive = true;
      void (async () => {
        const cfg = await backendConfig(useSettings.getState().settings.backendUrl);
        if (!cfg) return;
        try {
          const list = await backend.scheduledWorkouts(cfg, day);
          cache = { day, at: Date.now(), items: list };
          if (alive) setItems(list);
        } catch {
          // Garmin no conectado o servidor fuera de alcance: no se muestra nada.
        }
      })();
      return () => {
        alive = false;
      };
    }, [active]),
  );
  return items;
}
