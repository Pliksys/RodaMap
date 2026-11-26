import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LIBRARY, PLANS, startOfDay, workoutMetrics, type SessionStatus } from '@mapride/core';
import { Button } from '../../components/Button';
import { libraryWorkoutId, setActivePlan } from '../../db/plan';
import { planWeeklyTss } from '../../features/plans/PlanCard';
import { useTraining } from '../../features/plans/useTraining';
import { useSettings } from '../../state/settings';
import { colors } from '../../theme';

const DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const STATUS_STYLE: Record<SessionStatus, { bg: string; label: string }> = {
  done: { bg: '#065f46', label: '✓' },
  today: { bg: colors.accent, label: 'Hoy' },
  upcoming: { bg: colors.surfaceAlt, label: '' },
  missed: { bg: '#4b1d1d', label: '✗' },
};

function nextMonday(): number {
  const d = new Date(startOfDay(Date.now()));
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return d.getTime();
}

export default function PlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const ftpW = useSettings((s) => s.settings.ftpW);
  const { plan: current, reload } = useTraining();
  const plan = PLANS.find((p) => p.id === id);
  if (!plan) return <Text style={styles.text}>Plan no encontrado</Text>;
  const isActive = current?.def.id === plan.id;
  const name = (wid: string) => LIBRARY.find((w) => w.id === wid)?.name ?? wid;

  const start = (startMs: number) => {
    const go = async () => {
      await setActivePlan(db, { planId: plan.id, startMs });
      reload();
    };
    if (current && !isActive) {
      Alert.alert('Cambiar de plan', `Ya sigues "${current.def.name}". ¿Empezar "${plan.name}" en su lugar?`, [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Cambiar', onPress: () => void go() },
      ]);
    } else void go();
  };
  const quit = () =>
    Alert.alert('Abandonar plan', '¿Dejar de seguir este plan? Tus actividades no se borran.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Abandonar',
        style: 'destructive',
        onPress: async () => {
          await setActivePlan(db, null);
          reload();
        },
      },
    ]);

  // Estado por sesión (sólo si es el plan activo).
  const statusOf = (week: number, dow: number): SessionStatus | null =>
    isActive ? (current!.schedule.find((s) => s.week === week && s.dow === dow)?.status ?? null) : null;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: plan.name }} />
      <View style={styles.top}>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={styles.kicker}>{plan.level.toUpperCase()} · {plan.weeks.length} SEMANAS · {plan.sessionsPerWeek} DÍAS/SEMANA</Text>
          <Text style={styles.title}>{plan.name}</Text>
          <Text style={styles.dim}>{plan.description}</Text>
          <Text style={styles.dim}>~{Math.round(planWeeklyTss(plan, ftpW))} TSS por semana con tu FTP de {ftpW} W. Los días sin sesión: descanso o rodaje libre.</Text>
          {isActive && (
            <View style={styles.progressBox}>
              <Text style={styles.progressText}>
                {current!.progress.done} de {current!.progress.total} sesiones
                {current!.progress.finished ? ' · ¡plan terminado!' : ''}
              </Text>
              <View style={styles.bar}>
                <View style={[styles.barFill, { width: `${(100 * current!.progress.done) / Math.max(1, current!.progress.total)}%` }]} />
              </View>
            </View>
          )}
        </View>
        <View style={styles.actions}>
          {isActive ? (
            <Button title="Abandonar plan" variant="secondary" onPress={quit} />
          ) : (
            <>
              <Button title="Empezar hoy" onPress={() => start(Date.now())} />
              <Button title="Empezar el lunes" variant="secondary" onPress={() => start(nextMonday())} />
            </>
          )}
        </View>
      </View>

      {plan.weeks.map((wk, i) => (
        <View key={i} style={styles.week}>
          <Text style={styles.weekTitle}>
            Semana {i + 1} · <Text style={styles.focus}>{wk.focus}</Text>
          </Text>
          <View style={styles.days}>
            {DAYS.map((dl, dow) => {
              const session = wk.days.find((d) => d.dow === dow);
              const st = session ? statusOf(i + 1, dow) : null;
              const style = st ? STATUS_STYLE[st] : null;
              const lib = session ? LIBRARY.find((w) => w.id === session.workoutId) : null;
              return (
                <Pressable
                  key={dow}
                  disabled={!session}
                  onPress={() => session && router.push({ pathname: '/workout/[id]', params: { id: libraryWorkoutId(session.workoutId) } })}
                  style={({ pressed }) => [
                    styles.day,
                    session ? { backgroundColor: style?.bg ?? colors.surfaceAlt } : styles.restDay,
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <Text style={styles.dayLetter}>
                    {dl} {style?.label ? <Text style={styles.dayStatus}>{style.label}</Text> : null}
                  </Text>
                  {session ? (
                    <>
                      <Text style={styles.dayName} numberOfLines={2}>
                        {name(session.workoutId)}
                      </Text>
                      {lib && <Text style={styles.dayTss}>TSS {Math.round(workoutMetrics(lib, ftpW).tss)}</Text>}
                    </>
                  ) : (
                    <Text style={styles.rest}>Descanso</Text>
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  text: { color: colors.text, padding: 24 },
  top: { flexDirection: 'row', gap: 16 },
  kicker: { color: colors.accent, fontWeight: '800', fontSize: 11, letterSpacing: 0.5 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900' },
  dim: { color: colors.textDim },
  actions: { width: 220, gap: 10 },
  progressBox: { gap: 6, marginTop: 4 },
  progressText: { color: colors.text, fontWeight: '700' },
  bar: { height: 8, backgroundColor: colors.surfaceAlt, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 8, backgroundColor: colors.ok },
  week: { gap: 6 },
  weekTitle: { color: colors.text, fontWeight: '800' },
  focus: { color: colors.textDim, fontWeight: '600' },
  days: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, borderRadius: 10, padding: 8, minHeight: 78, gap: 2 },
  restDay: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed' },
  dayLetter: { color: colors.textDim, fontWeight: '800', fontSize: 11 },
  dayStatus: { color: '#fff' },
  dayName: { color: colors.text, fontWeight: '700', fontSize: 12 },
  dayTss: { color: colors.textDim, fontSize: 11 },
  rest: { color: colors.textDim, fontSize: 11 },
});
