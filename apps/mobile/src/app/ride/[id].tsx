import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { getRoute, type RouteRecord } from '../../db/routes';
import { RideView } from '../../features/ride/RideView';
import { colors } from '../../theme';

export default function RideScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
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
  return <RideView route={route} />;
}
