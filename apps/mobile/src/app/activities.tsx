import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDistance, formatDuration } from '@mapride/core';
import { listActivities, type ActivitySummary } from '../db/activities';
import { colors } from '../theme';

const dateFmt = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' });

export default function ActivitiesScreen() {
  const db = useSQLiteContext();
  const [items, setItems] = useState<ActivitySummary[]>([]);
  useFocusEffect(
    useCallback(() => {
      listActivities(db).then(setItems);
    }, [db]),
  );

  return (
    <FlatList
      data={items}
      keyExtractor={(a) => a.id}
      contentContainerStyle={{ padding: 16, gap: 10 }}
      ListEmptyComponent={<Text style={styles.empty}>Todavía no hay actividades guardadas.</Text>}
      renderItem={({ item }) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
          onPress={() => router.push({ pathname: '/activity/[id]', params: { id: item.id } })}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{item.routeName}</Text>
            <Text style={styles.date}>{dateFmt.format(new Date(item.startedAt))}</Text>
          </View>
          <Text style={styles.stat}>{formatDuration(item.elapsedS)}</Text>
          <Text style={styles.stat}>{formatDistance(item.distanceM)}</Text>
          <Text style={styles.stat}>+{Math.round(item.ascentM)} m</Text>
          <Text style={[styles.stat, { color: colors.power }]}>{Math.round(item.avgPowerW ?? 0)} W</Text>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: 12,
  },
  title: { color: colors.text, fontWeight: '700', fontSize: 16 },
  date: { color: colors.textDim },
  stat: { color: colors.text, fontWeight: '600', minWidth: 70, textAlign: 'right' },
  empty: { color: colors.textDim, textAlign: 'center', marginTop: 40 },
});
