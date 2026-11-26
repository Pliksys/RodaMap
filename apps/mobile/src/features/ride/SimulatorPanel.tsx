import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { SimulatedRiderProfile } from '@mapride/core';
import { colors } from '../../theme';

interface Props {
  profile: SimulatedRiderProfile;
  ftpW: number;
  onAdjust(deltaW: number): void;
  onProfile(profile: SimulatedRiderProfile): void;
  compact?: boolean;
}

/** Panel lateral para controlar la potencia simulada (sin hardware). */
export const SimulatorPanel = memo(function SimulatorPanel({ profile, ftpW, onAdjust, onProfile, compact }: Props) {
  const manual = profile.kind === 'manual';
  const intervals: SimulatedRiderProfile = {
    kind: 'intervals',
    highW: Math.round(ftpW * 1.05),
    lowW: Math.round(ftpW * 0.55),
    highS: 60,
    lowS: 60,
  };
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>SIMULADOR</Text>
      {manual ? (
        <>
          {!compact && <Step label="+50" onPress={() => onAdjust(50)} />}
          <Step label="+10" onPress={() => onAdjust(10)} />
          <Text style={styles.target}>{profile.powerW}</Text>
          <Text style={styles.unit}>W objetivo</Text>
          <Step label="−10" onPress={() => onAdjust(-10)} />
          {!compact && <Step label="−50" onPress={() => onAdjust(-50)} />}
        </>
      ) : (
        <Text style={styles.intervals}>
          Series{'\n'}
          {profile.kind === 'intervals' ? `${profile.highW}/${profile.lowW} W` : ''}
          {'\n'}1′/1′
        </Text>
      )}
      <Pressable
        style={styles.toggle}
        onPress={() =>
          onProfile(manual ? intervals : { kind: 'manual', powerW: Math.round(ftpW * 0.7) })
        }
      >
        <Text style={styles.toggleText}>{manual ? 'Series' : 'Manual'}</Text>
      </Pressable>
    </View>
  );
});

function Step({ label, onPress }: { label: string; onPress(): void }) {
  return (
    <Pressable onPress={onPress} hitSlop={4} style={({ pressed }) => [styles.step, pressed && { opacity: 0.6 }]}>
      <Text style={styles.stepText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.overlay,
    borderRadius: 14,
    padding: 8,
    alignItems: 'center',
    gap: 6,
    width: 92,
  },
  title: { color: colors.textDim, fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  step: {
    backgroundColor: colors.surfaceAlt,
    borderRadius: 8,
    paddingVertical: 8,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  stepText: { color: colors.text, fontWeight: '700', fontSize: 16 },
  target: { color: colors.power, fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unit: { color: colors.textDim, fontSize: 10, marginTop: -6 },
  intervals: { color: colors.text, textAlign: 'center', fontWeight: '600' },
  toggle: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6, alignSelf: 'stretch', alignItems: 'center' },
  toggleText: { color: colors.accent, fontWeight: '700' },
});
