import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { formatDistance } from '@mapride/core';
import { Button } from '../components/Button';
import { backend, backendConfig, type GarminCourse } from '../services/backend';
import { garminCourseRouteId, importGarminCourse } from '../services/garmin-import';
import { useSettings } from '../state/settings';
import { colors } from '../theme';

/** Recorridos guardados en Garmin Connect: se importan como rutas. */
export default function GarminCoursesScreen() {
  const db = useSQLiteContext();
  const [courses, setCourses] = useState<GarminCourse[] | null>(null);
  const [imported, setImported] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const cfg = await backendConfig(useSettings.getState().settings.backendUrl);
    if (!cfg) return setError('Inicia sesión primero.');
    try {
      const list = await backend.courses(cfg);
      setCourses(list.filter((c) => !c.activityType || /cycl|bik|road|gravel|mtb/i.test(c.activityType)));
      const rows = await db.getAllAsync<{ id: string }>("SELECT id FROM routes WHERE id LIKE 'import:garmin-%'");
      setImported(new Set(rows.map((r) => r.id)));
    } catch (e) {
      setCourses([]);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [db]);

  useEffect(() => {
    void load();
  }, [load]);

  const onImport = async (c: GarminCourse) => {
    const cfg = await backendConfig(useSettings.getState().settings.backendUrl);
    if (!cfg) return;
    setBusyId(c.id);
    setError(null);
    try {
      const id = await importGarminCourse(db, cfg, c);
      setImported((s) => new Set(s).add(id));
      router.push({ pathname: '/route/[id]', params: { id } });
    } catch (e) {
      setError(`${c.name}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusyId(null);
    }
  };

  if (courses === null) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.dim}>Pidiendo tus recorridos a Garmin Connect…</Text>
      </View>
    );
  }

  return (
    <FlatList
      data={courses}
      keyExtractor={(c) => String(c.id)}
      contentContainerStyle={styles.list}
      ListHeaderComponent={
        <View style={{ gap: 6 }}>
          <Text style={styles.dim}>Recorridos de ciclismo guardados en tu cuenta de Garmin Connect.</Text>
          {error && <Text style={styles.error}>{error}</Text>}
        </View>
      }
      ListEmptyComponent={!error ? <Text style={styles.dim}>No tienes recorridos de ciclismo en Garmin Connect.</Text> : undefined}
      renderItem={({ item: c }) => {
        const done = imported.has(garminCourseRouteId(c.id));
        return (
          <View style={styles.row}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.name} numberOfLines={1}>
                {c.name}
              </Text>
              <Text style={styles.dim}>
                {c.distanceM != null ? formatDistance(c.distanceM) : '—'}
                {c.elevationGainM != null ? `  ·  +${Math.round(c.elevationGainM)} m` : ''}
              </Text>
            </View>
            {busyId === c.id ? (
              <ActivityIndicator color={colors.accent} />
            ) : done ? (
              <Button title="Abrir" variant="secondary" compact onPress={() => router.push({ pathname: '/route/[id]', params: { id: garminCourseRouteId(c.id) } })} />
            ) : (
              <Button title="Importar" compact onPress={() => void onImport(c)} disabled={busyId != null} />
            )}
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  list: { padding: 16, gap: 10, maxWidth: 760, width: '100%', alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: 12, padding: 12 },
  name: { color: colors.text, fontWeight: '700', fontSize: 15 },
  dim: { color: colors.textDim, fontSize: 13 },
  error: { color: colors.danger, fontWeight: '600' },
});
