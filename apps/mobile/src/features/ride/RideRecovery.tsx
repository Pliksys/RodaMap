import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { Alert } from 'react-native';
import { useSettings } from '../../state/settings';
import { clearCheckpoint, MIN_RECOVER_S, readCheckpoint, saveCheckpointAsActivity } from './checkpoint';

const fmtDuration = (s: number) => {
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

/**
 * Al abrir la app: si la última ruta se cortó (iOS cerró la app a mitad), ofrece
 * continuarla donde se iba, guardar lo hecho o descartarla.
 */
export function RideRecovery() {
  const db = useSQLiteContext();

  useEffect(() => {
    const c = readCheckpoint();
    if (!c) return;
    if (c.engine.elapsedS < MIN_RECOVER_S) {
      clearCheckpoint();
      return;
    }
    const km = (c.engine.riddenM / 1000).toFixed(1).replace('.', ',');
    const save = async () => {
      try {
        const id = await saveCheckpointAsActivity(db, c, useSettings.getState().settings.ftpW);
        router.push({ pathname: '/activity/[id]', params: { id, upload: '1' } });
      } catch (e) {
        Alert.alert('No se pudo guardar', String(e));
      }
    };
    Alert.alert(
      'Ruta sin terminar',
      `${c.name}: ${fmtDuration(c.engine.elapsedS)} y ${km} km. La app se cerró antes de guardarla.`,
      [
        {
          text: 'Descartar',
          style: 'destructive',
          onPress: () =>
            Alert.alert('¿Descartar la ruta?', 'Se perderá lo hecho.', [
              { text: 'No', style: 'cancel', onPress: () => void save() },
              { text: 'Descartar', style: 'destructive', onPress: clearCheckpoint },
            ]),
        },
        { text: 'Guardar', onPress: () => void save() },
        {
          text: 'Continuar',
          style: 'cancel',
          onPress: () =>
            router.push({
              pathname: '/ride/[id]',
              params: {
                id: c.screenId,
                resume: '1',
                ...(c.workoutId ? { workout: c.workoutId } : {}),
                ...(c.sim ? { sim: '1' } : {}),
              },
            }),
        },
      ],
    );
  }, [db]);

  return null;
}
