import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { getRoute, type RouteRecord } from '../../db/routes';
import { RideView } from '../../features/ride/RideView';
import { readCheckpoint } from '../../features/ride/checkpoint';
import { useDevices } from '../../state/devices';
import { getWorkout, type WorkoutRecord } from '../../db/workouts';
import { processRoute } from '@mapride/core';

/** Id especial: entreno sin mapa. */
const MAPLESS_ID = 'sin-mapa';

/** Recta llana virtual de 50 km para entrenar sin mapa (se repite en circuito). */
function virtualFlatRoute(): RouteRecord {
  const data = processRoute([
    { lat: 39.47, lon: -0.38, ele: 10 },
    { lat: 39.47 + 50_000 / 111_195, lon: -0.38, ele: 10 },
  ]);
  return {
    id: MAPLESS_ID,
    name: 'Sin mapa',
    category: 'importadas',
    region: null,
    description: null,
    origin: 'builtin',
    sourceNote: null,
    distanceM: data.totalDistanceM,
    ascentM: 0,
    maxEleM: 10,
    profile: [],
    maxGrade: 0,
    favorite: false,
    data,
  };
}
import { colors } from '../../theme';

export default function RideScreen() {
  const { id, sim, workout: workoutId, resume } = useLocalSearchParams<{ id: string; sim?: string; workout?: string; resume?: string }>();
  // Continuar una ruta que se cortó: el progreso guardado (solo si es de esta ruta).
  const [checkpoint] = useState(() => {
    if (resume !== '1') return null;
    const c = readCheckpoint();
    return c && c.screenId === id && (c.workoutId ?? undefined) === (workoutId || undefined) ? c : null;
  });
  const [workout, setWorkout] = useState<WorkoutRecord | null | undefined>(workoutId ? undefined : null);
  const hasTrainer = useDevices((d) => d.saved.trainer != null);
  const db = useSQLiteContext();
  const [route, setRoute] = useState<RouteRecord | null | undefined>(undefined);

  useEffect(() => {
    if (id === MAPLESS_ID) setRoute(virtualFlatRoute());
    else void getRoute(db, id).then(setRoute);
    if (workoutId) void getWorkout(db, workoutId).then(setWorkout);
  }, [db, id, workoutId]);

  if (route === undefined || workout === undefined) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }
  if (route === null) return <Text style={{ color: colors.text, padding: 24 }}>Ruta no encontrada</Text>;
  // Simulador si se pide expresamente o si no hay rodillo emparejado.
  return (
    <RideView
      route={route}
      useSimulator={sim === '1' || !hasTrainer}
      workout={workout}
      mapless={id === MAPLESS_ID}
      screenId={id}
      resume={checkpoint}
    />
  );
}
