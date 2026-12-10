import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatDistance, formatDuration, msToKmh, normalizedPower, workKj, type RideEngine } from '@mapride/core';
import { Button } from '../../components/Button';
import { colors } from '../../theme';

interface Props {
  engine: RideEngine;
  reason: 'user' | 'auto' | null;
  autoResume: boolean;
  onResume(): void;
  onFinish(): void;
}

/** Pantalla de resumen en pausa (manual o automática). */
export const PauseSummary = memo(function PauseSummary({ engine, reason, autoResume, onResume, onFinish }: Props) {
  const sum = engine.summary();
  const power = engine.getSamples().map((x) => x.powerW);
  const np = normalizedPower(power);
  const kj = workKj(power);
  const lap = engine.snapshot().split;
  const r = (v: number | null, u: string) => (v == null ? '—' : `${Math.round(v)} ${u}`);
  return (
    <View style={styles.backdrop} pointerEvents="box-none">
      <View style={styles.card}>
        <Text style={styles.title}>{reason === 'auto' ? 'Pausa automática' : 'En pausa'}</Text>
        {autoResume && <Text style={styles.hint}>Vuelve a pedalear para seguir.</Text>}
        <View style={styles.grid}>
          <Stat label="Tiempo" value={formatDuration(sum.elapsedS)} />
          <Stat label="Distancia" value={formatDistance(sum.distanceM)} />
          <Stat label="Desnivel +" value={`${Math.round(sum.ascentM)} m`} />
          <Stat label="Vel. media" value={`${msToKmh(sum.avgSpeedMs).toFixed(1).replace('.', ',')} km/h`} />
          <Stat label="Pot. media" value={r(sum.avgPowerW, 'W')} accent />
          <Stat label="Pot. normalizada" value={r(np, 'W')} accent />
          <Stat label="Pot. máx." value={r(sum.maxPowerW, 'W')} />
          <Stat label="Trabajo" value={`${Math.round(kj)} kJ · ${Math.round(kj)} kcal`} />
          <Stat label="Pulso medio" value={r(sum.avgHeartRateBpm, 'ppm')} />
          <Stat label="Pulso máx." value={r(sum.maxHeartRateBpm, 'ppm')} />
          <Stat label="Cadencia" value={r(sum.avgCadenceRpm, 'rpm')} />
          {lap > 1 && <Stat label="Vueltas" value={String(lap - 1)} />}
        </View>
        <View style={styles.actions}>
          <Button title="Seguir" onPress={onResume} />
          <Button title="Terminar" variant="danger" onPress={onFinish} />
        </View>
      </View>
    </View>
  );
});

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, accent && { color: colors.power }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(8,6,20,0.55)', alignItems: 'center', justifyContent: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: 18, padding: 18, gap: 10, width: '62%', maxWidth: 720, borderWidth: 1, borderColor: colors.border },
  title: { color: colors.text, fontSize: 22, fontWeight: '900', fontStyle: 'italic' },
  hint: { color: colors.cta, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10 },
  stat: { width: '25%' },
  label: { color: colors.textDim, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  value: { color: colors.text, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: 12, justifyContent: 'flex-end' },
});
