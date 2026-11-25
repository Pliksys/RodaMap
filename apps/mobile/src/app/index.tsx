import { router, useFocusEffect, Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDistance } from '@mapride/core';
import { Button } from '../components/Button';
import { CATEGORY_LABELS, listRoutes, type RouteCategory, type RouteSummary } from '../db/routes';
import { pickAndImportRoute } from '../services/import-route';
import { colors } from '../theme';

type Filter = 'todas' | RouteCategory;
const FILTERS: Filter[] = ['todas', 'puertos', 'valencia-alicante', 'circuitos', 'triatlon', 'importadas'];

export default function LibraryScreen() {
  const db = useSQLiteContext();
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [filter, setFilter] = useState<Filter>('todas');
  const [importing, setImporting] = useState(false);

  const reload = useCallback(() => {
    listRoutes(db).then(setRoutes).catch((e) => Alert.alert('Error', String(e)));
  }, [db]);
  useFocusEffect(reload);

  const visible = useMemo(
    () => (filter === 'todas' ? routes : routes.filter((r) => r.category === filter)),
    [routes, filter],
  );

  const onImport = async () => {
    setImporting(true);
    try {
      const res = await pickAndImportRoute(db);
      if (res.status === 'imported') {
        reload();
        router.push({ pathname: '/route/[id]', params: { id: res.id } });
      }
    } catch (e) {
      Alert.alert('No se pudo importar', e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={styles.headerActions}>
              <Button title="Dispositivos" variant="ghost" compact onPress={() => router.push('/devices')} />
              <Button title="Actividades" variant="ghost" compact onPress={() => router.push('/activities')} />
              <Button title="Ajustes" variant="ghost" compact onPress={() => router.push('/settings')} />
            </View>
          ),
        }}
      />
      <View style={styles.toolbar}>
        <View style={styles.filters}>
          {FILTERS.map((f) => (
            <Pressable
              key={f}
              onPress={() => setFilter(f)}
              style={[styles.chip, filter === f && styles.chipActive]}
            >
              <Text style={[styles.chipText, filter === f && styles.chipTextActive]}>
                {f === 'todas' ? 'Todas' : CATEGORY_LABELS[f]}
              </Text>
            </Pressable>
          ))}
        </View>
        <Button title={importing ? 'Importando…' : 'Importar GPX'} onPress={onImport} disabled={importing} />
      </View>
      <FlatList
        data={visible}
        keyExtractor={(r) => r.id}
        numColumns={3}
        columnWrapperStyle={{ gap: 12 }}
        contentContainerStyle={{ gap: 12, padding: 16 }}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {filter === 'triatlon'
              ? 'Aún no hay recorridos de triatlón. Añade los GPX al catálogo o impórtalos.'
              : 'No hay rutas en esta categoría.'}
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}
            onPress={() => router.push({ pathname: '/route/[id]', params: { id: item.id } })}
          >
            <Text style={styles.cardCategory}>{CATEGORY_LABELS[item.category]}</Text>
            <Text style={styles.cardTitle} numberOfLines={2}>
              {item.name}
            </Text>
            {item.region ? <Text style={styles.cardRegion}>{item.region}</Text> : null}
            <View style={styles.cardStats}>
              <Text style={styles.stat}>{formatDistance(item.distanceM)}</Text>
              <Text style={styles.stat}>+{Math.round(item.ascentM)} m</Text>
              {item.maxEleM != null ? <Text style={styles.statDim}>máx {Math.round(item.maxEleM)} m</Text> : null}
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  headerActions: { flexDirection: 'row' },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    gap: 12,
  },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, flex: 1 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textDim, fontWeight: '600' },
  chipTextActive: { color: '#fff' },
  card: {
    flex: 1 / 3,
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  cardCategory: { color: colors.accent, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
  cardRegion: { color: colors.textDim, fontSize: 13 },
  cardStats: { flexDirection: 'row', gap: 12, marginTop: 6 },
  stat: { color: colors.text, fontWeight: '600' },
  statDim: { color: colors.textDim },
  empty: { color: colors.textDim, textAlign: 'center', marginTop: 40 },
});
