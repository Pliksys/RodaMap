import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatGrade } from '@mapride/core';
import { colors } from '../../theme';
import type { TrainerControlMode, TrainerStatus } from './useRideSession';

interface Props {
  status: TrainerStatus;
  difficultyPct: number;
  onMode(mode: TrainerControlMode): void;
  onAdjustErg(deltaW: number): void;
  compact?: boolean;
}

/** Panel lateral con el rodillo real: modo pendiente/ERG y objetivo. */
export const TrainerPanel = memo(function TrainerPanel({ status, difficultyPct, onMode, onAdjustErg, compact }: Props) {
  const erg = status.mode === 'erg';
  return (
    <View style={styles.panel}>
      <Text style={styles.title} numberOfLines={1}>
        {status.source === 'waiting' ? 'RODILLO · SIN CONEXIÓN' : `RODILLO · ${(status.name ?? '').toUpperCase()}`}
      </Text>
      <View style={styles.segment}>
        <Seg label="Pend." active={!erg} disabled={!status.canSimulate} onPress={() => onMode('simulation')} />
        <Seg label="ERG" active={erg} disabled={!status.canErg} onPress={() => onMode('erg')} />
      </View>
      {erg ? (
        <>
          {!compact && <Step label="+25" onPress={() => onAdjustErg(25)} />}
          <Step label="+5" onPress={() => onAdjustErg(5)} />
          <Text style={styles.target}>{status.ergTargetW}</Text>
          <Text style={styles.unit}>W objetivo</Text>
          <Step label="−5" onPress={() => onAdjustErg(-5)} />
          {!compact && <Step label="−25" onPress={() => onAdjustErg(-25)} />}
        </>
      ) : (
        <>
          <Text style={styles.target}>{formatGrade(status.trainerGrade).replace(' %', '')}</Text>
          <Text style={styles.unit}>% en rodillo</Text>
          <Text style={styles.small}>dificultad {difficultyPct} %</Text>
        </>
      )}
      {status.error ? <Text style={styles.error}>{status.error}</Text> : null}
    </View>
  );
});

function Seg({ label, active, disabled, onPress }: { label: string; active: boolean; disabled?: boolean; onPress(): void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.seg, active && styles.segActive, disabled && { opacity: 0.3 }]}>
      <Text style={styles.segText}>{label}</Text>
    </Pressable>
  );
}

function Step({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} hitSlop={4} style={({ pressed }) => [styles.step, pressed && { opacity: 0.6 }]}>
      <Text style={styles.stepText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: colors.overlay, borderRadius: 14, padding: 10, alignItems: 'center', gap: 7, width: 132 },
  title: { color: colors.textDim, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, alignSelf: 'stretch' },
  segment: { flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: 8, padding: 2, alignSelf: 'stretch' },
  seg: { flex: 1, paddingVertical: 6, borderRadius: 6, alignItems: 'center' },
  segActive: { backgroundColor: colors.accent },
  segText: { color: colors.text, fontWeight: '700', fontSize: 12 },
  step: { backgroundColor: colors.surfaceAlt, borderRadius: 8, paddingVertical: 8, alignSelf: 'stretch', alignItems: 'center' },
  stepText: { color: colors.text, fontWeight: '700', fontSize: 16 },
  target: { color: colors.power, fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unit: { color: colors.textDim, fontSize: 10, marginTop: -6 },
  small: { color: colors.textDim, fontSize: 11 },
  error: { color: colors.danger, fontSize: 11, textAlign: 'center' },
});
