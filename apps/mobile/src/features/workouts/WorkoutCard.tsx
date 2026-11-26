import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDuration, workoutMetrics } from '@mapride/core';
import { WorkoutChart } from '../../components/WorkoutChart';
import type { WorkoutRecord } from '../../db/workouts';
import { colors } from '../../theme';

const FORMAT_LABEL: Record<string, string> = { zwo: 'ZWO', erg: 'ERG', mrc: 'MRC', fit: 'FIT', mapride: 'MapRide' };

export const WorkoutCard = memo(function WorkoutCard({
  workout,
  ftpW,
  onPress,
  width,
}: {
  workout: WorkoutRecord;
  ftpW: number;
  onPress(): void;
  width?: number;
}) {
  const m = workoutMetrics(workout, ftpW);
  return (
    <Pressable style={({ pressed }) => [styles.card, width ? { width } : { flex: 1 }, pressed && { opacity: 0.75 }]} onPress={onPress}>
      <View style={styles.chart}>
        <WorkoutChart steps={workout.steps} ftpW={ftpW} height={60} />
      </View>
      <View style={styles.body}>
        <Text style={styles.kicker}>{workout.category ?? FORMAT_LABEL[workout.format] ?? workout.format}</Text>
        <Text style={styles.title} numberOfLines={1}>
          {workout.name}
        </Text>
        <View style={styles.stats}>
          <Text style={styles.stat}>{formatDuration(m.durationS)}</Text>
          <Text style={styles.stat}>TSS {Math.round(m.tss)}</Text>
          <Text style={styles.stat}>IF {m.intensityFactor.toFixed(2).replace('.', ',')}</Text>
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  chart: { backgroundColor: colors.surfaceAlt, paddingTop: 8 },
  body: { padding: 12, gap: 2 },
  kicker: { color: colors.accent, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  stats: { flexDirection: 'row', gap: 12, marginTop: 4 },
  stat: { color: colors.text, fontWeight: '600', fontSize: 13 },
});
