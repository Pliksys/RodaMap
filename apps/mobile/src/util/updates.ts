import * as Updates from 'expo-updates';
import { useEffect } from 'react';
import { AppState } from 'react-native';

/**
 * Actualizaciones en caliente (EAS Update): los cambios que solo tocan JavaScript llegan
 * sin pasar por TestFlight. expo-updates ya busca una al arrancar (y la aplica en el
 * siguiente arranque); además, al volver a primer plano se descarga para que el próximo
 * arranque la tenga. No se recarga la app en marcha (podría cortar una sesión en el rodillo).
 */
const CHECK_EVERY_MS = 30 * 60_000;
let lastCheck = 0;

async function fetchIfAny(): Promise<void> {
  if (!Updates.isEnabled || Date.now() - lastCheck < CHECK_EVERY_MS) return;
  lastCheck = Date.now();
  try {
    const r = await Updates.checkForUpdateAsync();
    if (r.isAvailable) await Updates.fetchUpdateAsync();
  } catch {
    // Sin conexión: ya se intentará.
  }
}

export function useOtaUpdates(): void {
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void fetchIfAny();
    });
    return () => sub.remove();
  }, []);
}
