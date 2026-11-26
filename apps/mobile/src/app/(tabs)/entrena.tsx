import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../../components/Button';
import { listWorkouts, type WorkoutRecord } from '../../db/workouts';
import { WorkoutCard } from '../../features/workouts/WorkoutCard';
import { pickAndImportWorkout } from '../../services/import-workout';
import { useSettings } from '../../state/settings';
import { colors } from '../../theme';

const TYPES = ['Recuperación', 'Resistencia (Z2)', 'Tempo', 'Sweet Spot', 'Umbral', 'VO2max', 'Anaeróbico', 'Sprints'];

export default function TrainTab() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const ftpW = useSettings((s) => s.settings.ftpW);
  const [mine, setMine] = useState<WorkoutRecord[]>([]);
  const [importing, setImporting] = useState(false);

  const reload = useCallback(() => {
    void listWorkouts(db, 'imported').then(setMine);
  }, [db]);
  useFocusEffect(reload);

  const onImport = async () => {
    setImporting(true);
    try {
      const res = await pickAndImportWorkout(db);
      if (res.status === 'imported') {
        reload();
        router.push({ pathname: '/workout/[id]', params: { id: res.id } });
      }
    } catch (e) {
      Alert.alert('No se pudo importar', e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  const cardWidth = Math.min(300, Math.max(220, (width - 160) / 3));

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}>
      <View style={styles.header}>
        <Text style={styles.h1}>Entrena</Text>
        <Button title={importing ? 'Importando…' : 'Importar entreno'} compact onPress={onImport} disabled={importing} />
      </View>
      <Text style={styles.dim}>Importa archivos .zwo, .erg, .mrc o .fit (por ejemplo, exportados de TrainingPeaks).</Text>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Mis entrenamientos</Text>
        {mine.length === 0 ? (
          <Text style={styles.dim}>Aún no has importado ninguno.</Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {mine.map((w) => (
              <WorkoutCard
                key={w.id}
                workout={w}
                ftpW={ftpW}
                width={cardWidth}
                onPress={() => router.push({ pathname: '/workout/[id]', params: { id: w.id } })}
              />
            ))}
          </ScrollView>
        )}
      </View>

      <Soon title="Biblioteca MapRide" note="Entrenos en % de tu FTP, por tipo:">
        <View style={styles.chips}>
          {TYPES.map((t) => (
            <View key={t} style={styles.chip}>
              <Text style={styles.chipText}>{t}</Text>
            </View>
          ))}
        </View>
      </Soon>
      <Soon title="Tests" note="Test de rampa y test de FTP de 20′: actualizan tu FTP al terminar." />
      <Soon title="Planes" note="Planes de varias semanas con calendario y entreno del día." />
      <Soon title="Crear entreno" note="Editor por bloques en % de FTP o vatios." />
    </ScrollView>
  );
}

function Soon({ title, note, children }: { title: string; note: string; children?: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        <Text style={styles.soon}>PRÓXIMAMENTE</Text>
      </View>
      <Text style={styles.dim}>{note}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  h1: { color: colors.text, fontSize: 26, fontWeight: '800' },
  dim: { color: colors.textDim },
  section: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 10 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { color: colors.text, fontWeight: '800', fontSize: 16 },
  soon: { color: colors.power, fontWeight: '800', fontSize: 10, letterSpacing: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: colors.surfaceAlt },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 13 },
});
