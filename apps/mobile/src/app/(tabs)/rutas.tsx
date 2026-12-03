import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../components/Button';
import { Icon } from '../../components/Icon';
import { CATEGORY_LABELS, listRoutes, setFavorite, type RouteCategory, type RouteSummary } from '../../db/routes';
import { RouteCard } from '../../features/routes/RouteCard';
import { useEstimate } from '../../features/routes/useEstimate';
import { pickAndImportRoute } from '../../services/import-route';
import { colors } from '../../theme';
import { useAccount } from '../../state/account';

type Category = 'todas' | 'favoritas' | RouteCategory;
const CATEGORIES: Category[] = ['todas', 'favoritas', 'puertos', 'valencia-alicante', 'circuitos', 'triatlon', 'importadas'];
const CATEGORY_TEXT: Record<Category, string> = { todas: 'Todas', favoritas: '★ Favoritas', ...CATEGORY_LABELS };

type DistanceFilter = 'all' | 'short' | 'mid' | 'long';
const DISTANCES: { id: DistanceFilter; label: string; test(m: number): boolean }[] = [
  { id: 'all', label: 'Cualquier distancia', test: () => true },
  { id: 'short', label: '< 10 km', test: (m) => m < 10_000 },
  { id: 'mid', label: '10–30 km', test: (m) => m >= 10_000 && m <= 30_000 },
  { id: 'long', label: '> 30 km', test: (m) => m > 30_000 },
];

export default function RoutesTab() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const estimate = useEstimate();
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [category, setCategory] = useState<Category>('todas');
  const [distance, setDistance] = useState<DistanceFilter>('all');
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(false);

  const dataVersion = useAccount((s) => s.dataVersion);
  const reload = useCallback(() => {
    listRoutes(db).then(setRoutes).catch((e) => Alert.alert('Error', String(e)));
    // dataVersion: recarga al llegar datos del servidor
  }, [db, dataVersion]);
  useFocusEffect(reload);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const dist = DISTANCES.find((d) => d.id === distance)!;
    return routes.filter(
      (r) =>
        (category === 'todas' || (category === 'favoritas' ? r.favorite : r.category === category)) &&
        dist.test(r.distanceM) &&
        (!q || r.name.toLowerCase().includes(q) || (r.region ?? '').toLowerCase().includes(q)),
    );
  }, [routes, category, distance, query]);

  const columns = width >= 1000 ? 3 : 2;
  // Huecos para que la última fila incompleta no estire las tarjetas.
  const cells: (RouteSummary | { id: string; pad: true })[] = useMemo(() => {
    const pads = (columns - (visible.length % columns)) % columns;
    return [...visible, ...Array.from({ length: visible.length ? pads : 0 }, (_, i) => ({ id: `pad${i}`, pad: true as const }))];
  }, [visible, columns]);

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

  const toggleFavorite = async (r: RouteSummary) => {
    await setFavorite(db, r.id, !r.favorite);
    reload();
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <Text style={styles.h1}>Rutas</Text>
        <View style={styles.search}>
          <Icon name="search" size={18} color={colors.textDim} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar por nombre o zona"
            placeholderTextColor={colors.textDim}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
        </View>
        <Button title="Desde mi ubicación" variant="secondary" compact onPress={() => router.push('/route/round-trip')} />
        <Button title="Garmin" variant="secondary" compact onPress={() => router.push('/garmin-courses')} />
        <Button title={importing ? 'Importando…' : 'Importar'} compact onPress={onImport} disabled={importing} />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipsBar}>
        {CATEGORIES.map((c) => (
          <Chip key={c} label={CATEGORY_TEXT[c]} active={category === c} onPress={() => setCategory(c)} />
        ))}
        <View style={styles.sep} />
        {DISTANCES.map((d) => (
          <Chip key={d.id} label={d.label} active={distance === d.id} onPress={() => setDistance(d.id)} subtle />
        ))}
      </ScrollView>

      <FlatList
        key={columns}
        data={cells}
        keyExtractor={(r) => r.id}
        numColumns={columns}
        columnWrapperStyle={{ gap: 12 }}
        contentContainerStyle={{ gap: 12, padding: 16, paddingTop: 4 }}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {category === 'favoritas'
              ? 'Marca rutas con ★ para tenerlas aquí.'
              : category === 'triatlon'
                ? 'Aún no hay recorridos de triatlón. Importa un GPX o añádelo al catálogo.'
                : 'No hay rutas con estos filtros.'}
          </Text>
        }
        renderItem={({ item }) =>
          'pad' in item ? (
            <View style={{ flex: 1 }} />
          ) : (
            <RouteCard
              route={item}
              estimateS={estimate(item.profile)}
              onPress={() => router.push({ pathname: '/route/[id]', params: { id: item.id } })}
              onToggleFavorite={() => void toggleFavorite(item)}
            />
          )
        }
      />
    </View>
  );
}

function Chip({ label, active, onPress, subtle }: { label: string; active: boolean; onPress(): void; subtle?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, subtle && styles.chipSubtle, active && (subtle ? styles.chipSubtleActive : styles.chipActive)]}
    >
      <Text style={[styles.chipText, active && { color: subtle ? colors.text : '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  h1: { color: colors.text, fontSize: 26, fontWeight: '800' },
  search: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: 10,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, color: colors.text, paddingVertical: 8 },
  // flexShrink: 0 para que la lista de debajo no le quite altura (cortaba las etiquetas en iOS).
  chipsBar: { flexGrow: 0, flexShrink: 0, minHeight: 40, marginTop: 10, marginBottom: 8 },
  chips: { gap: 8, paddingHorizontal: 16, alignItems: 'center' },
  chip: {
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipSubtle: { backgroundColor: 'transparent' },
  chipSubtleActive: { borderColor: colors.text },
  chipText: { color: colors.textDim, fontWeight: '600' },
  sep: { width: 1, height: 20, backgroundColor: colors.border, marginHorizontal: 4 },
  empty: { color: colors.textDim, textAlign: 'center', marginTop: 40 },
});
