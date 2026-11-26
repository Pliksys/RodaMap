import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatDuration, stepFtpFraction, stepTargetW, workoutMetrics, type WorkoutStep } from '@mapride/core';
import { Button } from '../../components/Button';
import { WorkoutChart, zoneColor } from '../../components/WorkoutChart';
import { listRoutes, type RouteSummary } from '../../db/routes';
import { deleteWorkout, getWorkout, type WorkoutRecord } from '../../db/workouts';
import { RouteCard } from '../../features/routes/RouteCard';
import { useEstimate } from '../../features/routes/useEstimate';
import { useSettings } from '../../state/settings';
import { colors } from '../../theme';

export default function WorkoutDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const ftpW = useSettings((s) => s.settings.ftpW);
  const estimate = useEstimate();
  const [w, setW] = useState<WorkoutRecord | null | undefined>(undefined);
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [pickRoute, setPickRoute] = useState(false);

  useEffect(() => {
    void getWorkout(db, id).then(setW);
    void listRoutes(db).then((rs) =>
      // Circuitos y favoritas primero: son las mejores para entrenar.
      setRoutes([...rs].sort((a, b) => Number(b.favorite) - Number(a.favorite) || Number(b.category === 'circuitos') - Number(a.category === 'circuitos'))),
    );
  }, [db, id]);

  const m = useMemo(() => (w ? workoutMetrics(w, ftpW) : null), [w, ftpW]);

  if (w === undefined) return <ActivityIndicator style={{ flex: 1 }} color={colors.accent} />;
  if (w === null || !m) return <Text style={styles.text}>Entreno no encontrado</Text>;

  const start = (routeId: string) =>
    router.push({ pathname: '/ride/[id]', params: { id: routeId, workout: w.id } });

  const onDelete = () =>
    Alert.alert('Borrar entreno', `¿Borrar "${w.name}"?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          await deleteWorkout(db, w.id);
          router.back();
        },
      },
    ]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: w.name }} />
      <View style={styles.top}>
        <View style={{ flex: 1, gap: 6 }}>
          {w.category ? <Text style={styles.kicker}>{w.category.toUpperCase()}</Text> : null}
          <Text style={styles.title}>{w.name}</Text>
          {w.test ? (
            <View style={styles.testBox}>
              <Text style={styles.testTitle}>Test de FTP</Text>
              <Text style={styles.text2}>
                {w.test === 'ramp'
                  ? 'Pedalea en ERG hasta no poder mantener el escalón y pulsa Terminar → Guardar. Tu FTP será el 75 % de tu mejor minuto.'
                  : 'Los 20′ son un bloque libre (modo pendiente): marca tú el ritmo, a tope y constante. Tu FTP será el 95 % de tu media de 20′.'}{' '}
                Al guardar te propondremos actualizar tu FTP.
              </Text>
            </View>
          ) : null}
          {w.description ? <Text style={styles.dim}>{w.description}</Text> : null}
          <View style={styles.metrics}>
            <Metric label="Duración" value={formatDuration(m.durationS)} />
            <Metric label="TSS" value={String(Math.round(m.tss))} />
            <Metric label="IF" value={m.intensityFactor.toFixed(2).replace('.', ',')} />
            <Metric label="Media" value={`${Math.round(m.averageFraction * ftpW)} W`} />
            <Metric label="Bloques" value={String(w.steps.length)} />
          </View>
          <Text style={styles.dim}>Calculado con tu FTP de {ftpW} W.</Text>
        </View>
        <View style={styles.actions}>
          <Button title="Empezar sin mapa" onPress={() => start('sin-mapa')} />
          <Button title={pickRoute ? 'Ocultar rutas' : 'Empezar en una ruta…'} variant="secondary" onPress={() => setPickRoute((v) => !v)} />
          {w.origin === 'created' ? (
            <Button title="Editar" variant="secondary" compact onPress={() => router.push({ pathname: '/workout/editor', params: { id: w.id } })} />
          ) : (
            <Button title="Duplicar y editar" variant="secondary" compact onPress={() => router.push({ pathname: '/workout/editor', params: { from: w.id } })} />
          )}
          {w.origin !== 'builtin' && <Button title="Borrar" variant="ghost" compact onPress={onDelete} />}
        </View>
      </View>

      <View style={styles.chartBox}>
        <WorkoutChart steps={w.steps} ftpW={ftpW} height={140} />
      </View>

      {pickRoute && (
        <View style={{ gap: 8 }}>
          <Text style={styles.section}>Elige ruta (se repite en circuito hasta acabar el entreno)</Text>
          <FlatList
            horizontal
            data={routes}
            keyExtractor={(r) => r.id}
            contentContainerStyle={{ gap: 12 }}
            showsHorizontalScrollIndicator={false}
            renderItem={({ item }) => (
              <RouteCard route={item} width={240} estimateS={estimate(item.profile)} onPress={() => start(item.id)} />
            )}
          />
        </View>
      )}

      <Text style={styles.section}>Bloques</Text>
      {w.steps.map((s, i) => (
        <StepRow key={i} step={s} ftpW={ftpW} index={i} />
      ))}
    </ScrollView>
  );
}

function StepRow({ step, ftpW, index }: { step: WorkoutStep; ftpW: number; index: number }) {
  const a = stepTargetW(step, 0, ftpW);
  const b = stepTargetW(step, step.durationS, ftpW);
  const pct = (wv: number | null) => (wv == null ? '' : `${Math.round((wv / ftpW) * 100)} %`);
  const target = a == null ? 'Libre' : a === b ? `${a} W · ${pct(a)}` : `${a} → ${b} W`;
  const kind = { warmup: 'Calentamiento', cooldown: 'Vuelta a la calma', rest: 'Recuperación', active: 'Trabajo', free: 'Libre' }[step.intensity];
  return (
    <View style={styles.step}>
      <View style={[styles.swatch, { backgroundColor: zoneColor(stepFtpFraction(step, ftpW)) }]} />
      <Text style={styles.stepIdx}>{index + 1}</Text>
      <Text style={styles.stepDur}>{formatDuration(step.durationS)}</Text>
      <Text style={styles.stepTarget}>{target}</Text>
      <Text style={styles.stepKind} numberOfLines={1}>
        {step.label ?? kind}
        {step.repeat ? ` · ${step.repeat.index}/${step.repeat.of}` : ''}
        {step.cadenceRpm ? ` · ${Math.round(step.cadenceRpm)} rpm` : ''}
      </Text>
    </View>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  text: { color: colors.text, padding: 24 },
  top: { flexDirection: 'row', gap: 16 },
  title: { color: colors.text, fontSize: 24, fontWeight: '800' },
  kicker: { color: colors.accent, fontWeight: '800', fontSize: 12, letterSpacing: 0.5 },
  testBox: { backgroundColor: colors.surfaceAlt, borderRadius: 10, padding: 10, gap: 4, borderWidth: 1, borderColor: colors.violet },
  testTitle: { color: colors.cta, fontWeight: '800' },
  text2: { color: colors.text },
  dim: { color: colors.textDim },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  metric: { backgroundColor: colors.surface, borderRadius: 10, padding: 10, minWidth: 90 },
  metricLabel: { color: colors.textDim, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  metricValue: { color: colors.text, fontSize: 18, fontWeight: '700' },
  actions: { width: 240, gap: 10 },
  chartBox: { backgroundColor: colors.surface, borderRadius: 14, padding: 10 },
  section: { color: colors.text, fontWeight: '800', fontSize: 16 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: 8, padding: 8 },
  swatch: { width: 10, height: 28, borderRadius: 3 },
  stepIdx: { color: colors.textDim, width: 22, fontVariant: ['tabular-nums'] },
  stepDur: { color: colors.text, fontWeight: '700', width: 64, fontVariant: ['tabular-nums'] },
  stepTarget: { color: colors.text, fontWeight: '600', width: 150 },
  stepKind: { color: colors.textDim, flex: 1 },
});
