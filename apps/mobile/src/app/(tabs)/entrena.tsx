import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { filterWorkouts, PLANS, WORKOUT_CATEGORIES, type WorkoutFilter } from '@mapride/core';
import { PlanCard } from '../../features/plans/PlanCard';
import { useTraining } from '../../features/plans/useTraining';
import { Button } from '../../components/Button';
import { Gradient } from '../../components/Gradient';
import { Icon } from '../../components/Icon';
import { listWorkouts, saveWorkout, type WorkoutRecord } from '../../db/workouts';
import { WorkoutCard } from '../../features/workouts/WorkoutCard';
import { trainiqDayLabel, useTrainiq } from '../../features/workouts/useTrainiq';
import { trainiqWorkoutId, type TrainiqWorkout } from '../../services/trainiq';
import { pickAndImportWorkout } from '../../services/import-workout';
import { useSettings } from '../../state/settings';
import { colors, type GradientName } from '../../theme';
import { useAccount } from '../../state/account';

type Duration = 'all' | 'short' | 'mid' | 'long';
const DURATIONS: { id: Duration; label: string; f: Pick<WorkoutFilter, 'minMinutes' | 'maxMinutes'> }[] = [
  { id: 'all', label: 'Cualquier duración', f: {} },
  { id: 'short', label: '≤ 45′', f: { maxMinutes: 45 } },
  { id: 'mid', label: '45–75′', f: { minMinutes: 45, maxMinutes: 75 } },
  { id: 'long', label: '> 75′', f: { minMinutes: 75 } },
];

/** Degradado de cabecera por tipo de entreno. */
const CATEGORY_GRADIENT: Record<string, GradientName> = {
  Recuperación: 'slate',
  'Resistencia (Z2)': 'blue',
  Tempo: 'green',
  'Sweet Spot': 'teal',
  Umbral: 'orange',
  VO2max: 'pink',
  Anaeróbico: 'violet',
  Sprints: 'violet',
  Tests: 'hero',
};

export default function TrainTab() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const ftpW = useSettings((s) => s.settings.ftpW);
  const [all, setAll] = useState<WorkoutRecord[]>([]);
  const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [duration, setDuration] = useState<Duration>('all');
  const { plan } = useTraining(7);
  const trainiq = useTrainiq();

  const dataVersion = useAccount((s) => s.dataVersion);
  const reload = useCallback(() => {
    void listWorkouts(db).then(setAll);
    // dataVersion: recarga al llegar datos del servidor
  }, [db, dataVersion]);
  useFocusEffect(reload);

  // Los de Trainiq tienen su apartado.
  const mine = all.filter((w) => w.origin !== 'builtin' && w.category !== 'trainiq');
  const library = all.filter((w) => w.origin === 'builtin');
  const columns = width >= 1000 ? 3 : 2;
  const searching = query.trim() !== '' || category != null || duration !== 'all';
  const results0 = useMemo(
    () =>
      searching
        ? filterWorkouts(all, { query, category, ...DURATIONS.find((d) => d.id === duration)!.f }, ftpW)
        : [],
    [all, query, category, duration, ftpW, searching],
  );
  // Huecos para que la última fila incompleta no estire las tarjetas.
  const results: (WorkoutRecord | { id: string; pad: true })[] = [
    ...results0,
    ...Array.from({ length: results0.length ? (columns - (results0.length % columns)) % columns : 0 }, (_, i) => ({ id: `pad${i}`, pad: true as const })),
  ];

  const open = (id: string) => router.push({ pathname: '/workout/[id]', params: { id } });
  const cardWidth = Math.min(280, Math.max(220, (width - 84 - 64) / 3.2));

  /** Guarda el entreno de Trainiq en la biblioteca (al día con lo último de Trainiq) y lo abre. */
  const openTrainiq = async (t: TrainiqWorkout) => {
    const id = trainiqWorkoutId(t.id);
    await saveWorkout(db, { ...t.workout, name: t.title || t.workout.name, author: 'Trainiq', id, origin: 'imported', category: 'trainiq' });
    open(id);
  };
  const trainiqCard = (t: TrainiqWorkout): WorkoutRecord => ({
    ...t.workout,
    id: trainiqWorkoutId(t.id),
    name: t.title || t.workout.name,
    origin: 'imported',
    category: `${trainiqDayLabel(t.date)}${t.done ? ' · hecho' : ''}`,
    durationS: t.workout.steps.reduce((a, st) => a + st.durationS, 0),
    favorite: false,
    createdAt: 0,
    blocks: null,
    unit: null,
    test: null,
  });

  const onImport = async () => {
    setImporting(true);
    try {
      const res = await pickAndImportWorkout(db);
      if (res.status === 'imported') {
        reload();
        open(res.id);
      }
    } catch (e) {
      Alert.alert('No se pudo importar', e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  const row = (title: string, list: WorkoutRecord[], gradient: GradientName, empty?: string) => (
    <View key={title} style={styles.section}>
      <Gradient name={gradient} style={styles.sectionTag}>
        <Text style={styles.sectionTagText}>{title}</Text>
      </Gradient>
      {list.length === 0 ? (
        <Text style={styles.dim}>{empty}</Text>
      ) : (
        <FlatList
          horizontal
          data={list}
          keyExtractor={(w) => w.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 12 }}
          renderItem={({ item }) => <WorkoutCard workout={item} ftpW={ftpW} width={cardWidth} onPress={() => open(item.id)} />}
        />
      )}
    </View>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <Text style={styles.h1}>Entrena</Text>
        <View style={styles.search}>
          <Icon name="search" size={18} color={colors.textDim} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar: sweet spot, vo2, 4x5…"
            placeholderTextColor={colors.textDim}
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
        </View>
        <Button title="Crear" compact onPress={() => router.push('/workout/editor')} />
        <Button title={importing ? 'Importando…' : 'Importar'} variant="secondary" compact onPress={onImport} disabled={importing} />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsBar} contentContainerStyle={styles.chips}>
        <Chip label="Todos" active={category == null} onPress={() => setCategory(null)} />
        {WORKOUT_CATEGORIES.map((c) => (
          <Chip key={c} label={c} active={category === c} onPress={() => setCategory(category === c ? null : c)} />
        ))}
        <View style={styles.sep} />
        {DURATIONS.map((d) => (
          <Chip key={d.id} label={d.label} active={duration === d.id} subtle onPress={() => setDuration(d.id)} />
        ))}
      </ScrollView>

      {searching ? (
        <FlatList
          key={columns}
          data={results}
          numColumns={columns}
          keyExtractor={(w) => w.id}
          columnWrapperStyle={{ gap: 12 }}
          contentContainerStyle={{ gap: 12, padding: 16, paddingTop: 4 }}
          ListHeaderComponent={<Text style={styles.dim}>{results0.length} resultados</Text>}
          ListEmptyComponent={<Text style={styles.empty}>No hay entrenos con estos filtros.</Text>}
          renderItem={({ item }) =>
            'pad' in item ? <View style={{ flex: 1 }} /> : <WorkoutCard workout={item} ftpW={ftpW} onPress={() => open(item.id)} />
          }
        />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {plan && (
            <Pressable onPress={() => router.push({ pathname: '/plan/[id]', params: { id: plan.def.id } })}>
              <Gradient name="hero" style={styles.planBanner}>
                <Text style={styles.sectionTagText}>Plan en curso · {plan.def.name}</Text>
                <Text style={styles.planBannerText}>
                  {plan.todaySession
                    ? `Hoy: ${all.find((w) => w.id === `lib:${plan.todaySession!.workoutId}`)?.name ?? plan.todaySession.workoutId}`
                    : plan.next
                      ? `Próxima sesión: ${new Date(plan.next.day).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })}`
                      : 'Plan terminado'}
                  {'  ·  '}
                  {plan.progress.done}/{plan.progress.total} sesiones
                </Text>
              </Gradient>
            </Pressable>
          )}
          {trainiq.connected === false && trainiq.error == null ? (
            <Pressable onPress={() => router.push('/trainiq')} style={styles.section}>
              <Gradient name="teal" style={styles.sectionTag}>
                <Text style={styles.sectionTagText}>Trainiq</Text>
              </Gradient>
              <Text style={styles.dim}>Conecta Trainiq para tener aquí tus entrenos de bici del calendario. Toca para conectar.</Text>
            </Pressable>
          ) : trainiq.connected ? (
            <View style={styles.section}>
              <View style={styles.sectionHead}>
                <Gradient name="teal" style={styles.sectionTag}>
                  <Text style={styles.sectionTagText}>Trainiq</Text>
                </Gradient>
                <Pressable onPress={trainiq.reload} hitSlop={8}>
                  <Text style={styles.dim}>{trainiq.loading ? 'Actualizando…' : 'Actualizar'}</Text>
                </Pressable>
              </View>
              {trainiq.error ? (
                <Text style={styles.dim}>{trainiq.error}</Text>
              ) : trainiq.items.length === 0 ? (
                <Text style={styles.dim}>{trainiq.loading ? 'Cargando…' : 'No hay entrenos de bici estructurados en las próximas dos semanas.'}</Text>
              ) : (
                <FlatList
                  horizontal
                  data={trainiq.items}
                  keyExtractor={(t) => t.id}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 12 }}
                  renderItem={({ item }) => (
                    <WorkoutCard workout={trainiqCard(item)} ftpW={ftpW} width={cardWidth} onPress={() => void openTrainiq(item)} />
                  )}
                />
              )}
            </View>
          ) : null}
          {row('Mis entrenamientos', mine, 'orange', 'Importa un .zwo/.erg/.mrc/.fit o crea uno con el editor.')}
          {row('Tests de FTP', library.filter((w) => w.category === 'Tests'), 'hero')}
          {WORKOUT_CATEGORIES.filter((c) => c !== 'Tests').map((c) =>
            row(c, library.filter((w) => w.category === c), CATEGORY_GRADIENT[c] ?? 'violet'),
          )}
          <View style={styles.section}>
            <Gradient name="hero" style={styles.sectionTag}>
              <Text style={styles.sectionTagText}>Planes</Text>
            </Gradient>
            <FlatList
              horizontal
              data={PLANS}
              keyExtractor={(p) => p.id}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 12 }}
              renderItem={({ item }) => (
                <PlanCard
                  plan={item}
                  ftpW={ftpW}
                  width={cardWidth}
                  active={plan?.def.id === item.id}
                  onPress={() => router.push({ pathname: '/plan/[id]', params: { id: item.id } })}
                />
              )}
            />
          </View>
        </ScrollView>
      )}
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
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  h1: { color: colors.text, fontSize: 26, fontWeight: '900' },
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
  chipsBar: { flexGrow: 0, flexShrink: 0, minHeight: 40, marginTop: 10, marginBottom: 4 },
  chips: { gap: 8, paddingHorizontal: 16, alignItems: 'center' },
  chip: { justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipSubtle: { backgroundColor: 'transparent' },
  chipSubtleActive: { borderColor: colors.text },
  chipText: { color: colors.textDim, fontWeight: '600' },
  sep: { width: 1, height: 20, backgroundColor: colors.border, marginHorizontal: 4 },
  content: { padding: 16, gap: 18 },
  section: { gap: 10 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  planBanner: { borderRadius: 14, padding: 14, gap: 4 },
  planBannerText: { color: '#fff', fontWeight: '700' },
  sectionTag: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  sectionTagText: { color: '#fff', fontWeight: '900', fontSize: 13, letterSpacing: 0.5, textTransform: 'uppercase' },
  dim: { color: colors.textDim },
  empty: { color: colors.textDim, textAlign: 'center', marginTop: 40 },
});
