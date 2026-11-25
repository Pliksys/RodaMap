import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { getRoute, type RouteRecord } from '../../db/routes';
import { RideView } from '../../features/ride/RideView';
import { useDevices } from '../../state/devices';
import { colors } from '../../theme';

export default function RideScreen() {
  const { id, sim } = useLocalSearchParams<{ id: string; sim?: string }>();
  const hasTrainer = useDevices((d) => d.saved.trainer != null);
  const db = useSQLiteContext();
  const [route, setRoute] = useState<RouteRecord | null | undefined>(undefined);

  useEffect(() => {
    getRoute(db, id).then(setRoute);
  }, [db, id]);

  if (route === undefined) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }
  if (route === null) return <Text style={{ color: colors.text, padding: 24 }}>Ruta no encontrada</Text>;
  // Simulador si se pide expresamente o si no hay rodillo emparejado.
  return <RideView route={route} useSimulator={sim === '1' || !hasTrainer} />;
}
