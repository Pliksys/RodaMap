import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDuration, type WorkoutState } from '@mapride/core';
import { colors } from '../../theme';

interface Props {
  state: WorkoutState;
  totalSteps: number;
  onSkip(): void;
  onIntensity(delta: number): void;
  compact?: boolean;
}

const KIND: Record<string, string> = {
  warmup: 'Calentamiento',
  cooldown: 'Vuelta a la calma',
  rest: 'Recuperación',
  active: 'Trabajo',
  free: 'Libre',
};

/** Panel lateral del entreno: objetivo, tiempos, siguiente bloque e intensidad. */
export const WorkoutPanel = memo(function WorkoutPanel({ state, totalSteps, onSkip, onIntensity, compact }: Props) {
  if (state.finished) {
    return (
      <View style={styles.panel}>
        <Text style={styles.title}>ENTRENO</Text>
        <Text style={styles.done}>Completado ✓</Text>
        <Text style={styles.small}>El rodillo vuelve a modo pendiente.</Text>
      </View>
    );
  }
  const st = state.step!;
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>
        BLOQUE {state.stepIndex + 1}/{totalSteps}
      </Text>
      <Text style={styles.kind} numberOfLines={1}>
        {st.label ?? KIND[st.intensity]}
        {st.repeat ? ` ${st.repeat.index}/${st.repeat.of}` : ''}
      </Text>
      <Text style={[styles.target, compact && { fontSize: 24 }]}>{state.targetW ?? 'Libre'}</Text>
      {state.targetW != null && <Text style={styles.unit}>W objetivo</Text>}
      <Text style={styles.time}>{formatDuration(state.stepRemainingS)}</Text>
      <Text style={styles.unit}>del bloque</Text>
      {!compact && (
        <>
          <Text style={styles.small}>Total: {formatDuration(state.totalRemainingS)}</Text>
          <Text style={styles.small}>Siguiente: {state.nextTargetW != null ? `${state.nextTargetW} W` : '—'}</Text>
        </>
      )}
      {st.cadenceRpm ? <Text style={styles.small}>Cadencia {Math.round(st.cadenceRpm)} rpm</Text> : null}
      <View style={styles.row}>
        <Small label="−5%" onPress={() => onIntensity(-0.05)} />
        <Small label="+5%" onPress={() => onIntensity(0.05)} />
      </View>
      <Text style={styles.small}>Intensidad {Math.round(state.intensity * 100)} %</Text>
      <Pressable style={({ pressed }) => [styles.skip, pressed && { opacity: 0.6 }]} onPress={onSkip}>
        <Text style={styles.skipText}>Saltar bloque ›</Text>
      </Pressable>
    </View>
  );
});

function Small({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} hitSlop={4} style={({ pressed }) => [styles.small_btn, pressed && { opacity: 0.6 }]}>
      <Text style={styles.small_btnText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: colors.overlay, borderRadius: 14, padding: 8, alignItems: 'center', gap: 3, width: 118 },
  title: { color: colors.textDim, fontSize: 10, fontWeight: '700', letterSpacing: 0.5 },
  kind: { color: colors.text, fontSize: 12, fontWeight: '700' },
  target: { color: colors.power, fontSize: 30, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unit: { color: colors.textDim, fontSize: 10, marginTop: -3 },
  time: { color: colors.text, fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 4 },
  small: { color: colors.textDim, fontSize: 11 },
  done: { color: colors.ok, fontSize: 16, fontWeight: '800' },
  row: { flexDirection: 'row', gap: 6, marginTop: 4, alignSelf: 'stretch' },
  small_btn: { flex: 1, backgroundColor: colors.surfaceAlt, borderRadius: 8, paddingVertical: 6, alignItems: 'center' },
  small_btnText: { color: colors.text, fontWeight: '700' },
  skip: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 5, alignSelf: 'stretch', alignItems: 'center', marginTop: 2 },
  skipText: { color: colors.accent, fontWeight: '700', fontSize: 12 },
});
