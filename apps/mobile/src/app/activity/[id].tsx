import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatDistance, formatDuration, msToKmh, normalizedPower, trainingStressScore, workKj, type RideSample } from '@mapride/core';
import { shareActivityFit } from '../../services/export-fit';
import { useSettings } from '../../state/settings';
import { Button } from '../../components/Button';
import { deleteActivity, getActivity, type ActivitySummary } from '../../db/activities';
import { colors } from '../../theme';

type Activity = ActivitySummary & { samples: RideSample[] };

export default function ActivityScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const [a, setA] = useState<Activity | null>(null);
  const ftpW = useSettings((st) => st.settings.ftpW);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    getActivity(db, id).then(setA);
  }, [db, id]);

  if (!a) return null;
  const power = a.samples.map((x) => x.powerW);
  const np = normalizedPower(power);
  const tss = np != null ? trainingStressScore(a.elapsedS, np, ftpW) : null;

  const onExport = async () => {
    setExporting(true);
    try {
      await shareActivityFit({
        name: a.routeName,
        startedAt: a.startedAt,
        samples: a.samples,
        includePosition: a.routeId != null,
        ftpW,
      });
    } catch (e) {
      Alert.alert('No se pudo exportar', e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(false);
    }
  };
  const round = (v: number | null, unit: string) => (v == null ? '—' : `${Math.round(v)} ${unit}`);

  const onDelete = () =>
    Alert.alert('Borrar actividad', '¿Seguro?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          await deleteActivity(db, a.id);
          router.back();
        },
      },
    ]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: a.routeName }} />
      <Text style={styles.title}>{a.routeName}</Text>
      <Text style={styles.dim}>{new Date(a.startedAt).toLocaleString('es-ES')}</Text>
      <View style={styles.grid}>
        <Stat label="Tiempo" value={formatDuration(a.elapsedS)} />
        <Stat label="Distancia" value={formatDistance(a.distanceM)} />
        <Stat label="Desnivel +" value={`${Math.round(a.ascentM)} m`} />
        <Stat label="Vel. media" value={a.avgSpeedMs != null ? `${msToKmh(a.avgSpeedMs).toFixed(1)} km/h` : '—'} />
        <Stat label="Potencia media" value={round(a.avgPowerW, 'W')} />
        <Stat label="Potencia máx." value={round(a.maxPowerW, 'W')} />
        <Stat label="Pulso medio" value={round(a.avgHr, 'ppm')} />
        <Stat label="Pulso máx." value={round(a.maxHr, 'ppm')} />
        <Stat label="Cadencia media" value={round(a.avgCadence, 'rpm')} />
        <Stat label="Pot. normalizada" value={round(np, 'W')} />
        <Stat label="TSS" value={tss != null ? String(Math.round(tss)) : '—'} />
        <Stat label="IF" value={np != null ? (np / ftpW).toFixed(2).replace('.', ',') : '—'} />
        <Stat label="Trabajo" value={`${Math.round(workKj(power))} kJ`} />
      </View>
      <Text style={styles.dim}>
        Exporta el .fit para subirlo a Garmin Connect, Strava o TrainingPeaks (se importa como ciclismo virtual). La subida
        automática a Garmin llega en la fase 4.
      </Text>
      <View style={styles.actions}>
        <Button title={exporting ? 'Generando…' : 'Exportar .fit'} variant="cta" onPress={() => void onExport()} disabled={exporting} />
        <Button title="Volver al inicio" onPress={() => router.dismissTo('/')} />
        <Button title="Borrar" variant="secondary" onPress={onDelete} />
      </View>
    </ScrollView>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 20, gap: 14 },
  title: { color: colors.text, fontSize: 24, fontWeight: '800' },
  dim: { color: colors.textDim },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { backgroundColor: colors.surface, borderRadius: 10, padding: 12, width: 170 },
  statLabel: { color: colors.textDim, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  statValue: { color: colors.text, fontSize: 20, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 12 },
});
