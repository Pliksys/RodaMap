import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LIBRARY, workoutMetrics, type TrainingPlan } from '@mapride/core';
import { Gradient } from '../../components/Gradient';
import { colors, type GradientName } from '../../theme';

const LEVEL_GRADIENT: Record<TrainingPlan['level'], GradientName> = { Iniciación: 'green', Intermedio: 'orange', Avanzado: 'pink' };

/** TSS semanal medio estimado del plan. */
export function planWeeklyTss(plan: TrainingPlan, ftpW: number): number {
  const total = plan.weeks.reduce(
    (s, w) => s + w.days.reduce((t, d) => t + workoutMetrics(LIBRARY.find((x) => x.id === d.workoutId)!, ftpW).tss, 0),
    0,
  );
  return total / plan.weeks.length;
}

export function PlanCard({ plan, ftpW, onPress, active, width }: { plan: TrainingPlan; ftpW: number; onPress(): void; active?: boolean; width?: number }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [width ? { width } : { flex: 1 }, pressed && { opacity: 0.8 }]}>
      <Gradient name={LEVEL_GRADIENT[plan.level]} style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.kicker}>{plan.level.toUpperCase()}</Text>
          {active && <Text style={styles.active}>EN CURSO</Text>}
        </View>
        <Text style={styles.title} numberOfLines={2}>
          {plan.name}
        </Text>
        <Text style={styles.desc} numberOfLines={2}>
          {plan.description}
        </Text>
        <Text style={styles.stats}>
          {plan.weeks.length} semanas · {plan.sessionsPerWeek} días/sem · ~{Math.round(planWeeklyTss(plan, ftpW))} TSS/sem
        </Text>
      </Gradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, padding: 14, gap: 4, minHeight: 150 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  kicker: { color: 'rgba(255,255,255,0.85)', fontWeight: '800', fontSize: 11, letterSpacing: 1 },
  active: { color: colors.cta, fontWeight: '900', fontSize: 11 },
  title: { color: '#fff', fontWeight: '900', fontSize: 18, fontStyle: 'italic' },
  desc: { color: 'rgba(255,255,255,0.85)', fontSize: 12 },
  stats: { color: '#fff', fontWeight: '700', fontSize: 12, marginTop: 'auto' },
});
