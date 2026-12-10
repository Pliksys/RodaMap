import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  formatDistance,
  formatDuration,
  hrZoneOf,
  hrZones,
  msToKmh,
  normalizedPower,
  powerZoneOf,
  powerZones,
  splitsFromSamples,
  timeInZones,
  trainingStressScore,
  workKj,
  routeToLineString,
  type RideSample,
} from '@mapride/core';
import { ZoneBars } from '../../components/ZoneBars';
import { GarminSyncRow } from '../../features/activity/GarminSyncRow';
import { RoutePreviewMap } from '../../map/maplibre/RoutePreviewMap';
import { getRoute } from '../../db/routes';
import { activityTrack } from '../../features/activity/track';
import { shareActivityFit } from '../../services/export-fit';
import { hrProfileFromSettings, useSettings } from '../../state/settings';
import { Button } from '../../components/Button';
import { deleteActivity, getActivity, type ActivitySummary } from '../../db/activities';
import { colors } from '../../theme';

type Activity = ActivitySummary & { samples: RideSample[] };

export default function ActivityScreen() {
  const { id, upload } = useLocalSearchParams<{ id: string; upload?: string }>();
  const db = useSQLiteContext();
  const [a, setA] = useState<Activity | null>(null);
  const settings = useSettings((st) => st.settings);
  const ftpW = settings.ftpW;
  const [exporting, setExporting] = useState(false);

  const [planned, setPlanned] = useState<{ type: 'LineString'; coordinates: [number, number][] } | null>(null);

  useEffect(() => {
    getActivity(db, id).then(setA);
  }, [db, id]);
  // Ruta completa de fondo si la actividad no llegó al final.
  useEffect(() => {
    if (!a?.routeId) return;
    void getRoute(db, a.routeId).then((r) => {
      if (r && a.distanceM < r.data.totalDistanceM * 0.98) setPlanned(routeToLineString(r.data));
    });
  }, [db, a?.routeId, a?.distanceM]);
  // Sin ruta (entreno sin mapa) las posiciones son virtuales: no hay mapa.
  const splits = useMemo(() => (a ? splitsFromSamples(a.samples) : []), [a]);
  const track = useMemo(() => (a?.routeId ? activityTrack(a.samples) : null), [a]);

  if (!a) return null;
  const power = a.samples.map((x) => x.powerW);
  const np = normalizedPower(power);
  const tss = np != null ? trainingStressScore(a.elapsedS, np, ftpW) : null;
  const hrP = hrProfileFromSettings(settings);
  const powerTime = timeInZones(power, (w) => powerZoneOf(w, ftpW), 7);
  const hrTime = timeInZones(a.samples.map((x) => x.heartRateBpm), (b) => hrZoneOf(b, hrP), 5);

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
      {track && (
        <View style={styles.map}>
          <RoutePreviewMap route={track.line} bbox={track.bbox} plannedRoute={planned} />
        </View>
      )}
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
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <ZoneBars title="Tiempo en zonas de potencia" zones={powerZones(ftpW)} seconds={powerTime} />
        <ZoneBars title="Tiempo en zonas de pulso" zones={hrZones(hrP)} seconds={hrTime} />
      </View>
      {splits.length > 1 && (
        <View style={styles.laps}>
          <Text style={styles.statLabel}>Vueltas</Text>
          <View style={[styles.lapRow, styles.lapHead]}>
            {['#', 'Tiempo', 'Distancia', 'Potencia', 'Velocidad'].map((h) => (
              <Text key={h} style={[styles.lapCell, styles.lapHeadText]}>{h}</Text>
            ))}
          </View>
          {splits.map((l) => (
            <View key={l.index} style={styles.lapRow}>
              <Text style={styles.lapCell}>{l.index}</Text>
              <Text style={styles.lapCell}>{formatDuration(l.timeS)}</Text>
              <Text style={styles.lapCell}>{(l.distanceM / 1000).toFixed(2).replace('.', ',')} km</Text>
              <Text style={[styles.lapCell, { color: colors.power }]}>{Math.round(l.avgPowerW)} W</Text>
              <Text style={styles.lapCell}>{msToKmh(l.avgSpeedMs).toFixed(1).replace('.', ',')} km/h</Text>
            </View>
          ))}
        </View>
      )}
      <GarminSyncRow activityId={a.id} auto={upload === '1'} />
      <Text style={styles.dim}>
        También puedes exportar el .fit para subirlo a mano a Strava, TrainingPeaks u otras apps (se importa como ciclismo
        virtual).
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
  map: { height: 260 },
  title: { color: colors.text, fontSize: 24, fontWeight: '800' },
  dim: { color: colors.textDim },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { backgroundColor: colors.surface, borderRadius: 10, padding: 12, width: 170 },
  statLabel: { color: colors.textDim, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  statValue: { color: colors.text, fontSize: 20, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 12 },
  laps: { backgroundColor: colors.surface, borderRadius: 10, padding: 12, gap: 2 },
  lapRow: { flexDirection: 'row', paddingVertical: 5 },
  lapHead: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  lapHeadText: { color: colors.textDim, fontSize: 11, fontWeight: '600' },
  lapCell: { flex: 1, color: colors.text, fontSize: 14, fontVariant: ['tabular-nums'] },
});
