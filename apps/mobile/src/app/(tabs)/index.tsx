import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDistance, formatDuration, startOfWeek, streakDays, weekSummary } from '@mapride/core';
import { Button } from '../../components/Button';
import { Gradient } from '../../components/Gradient';
import { MiniProfile } from '../../components/MiniProfile';
import { listActivities, type ActivitySummary } from '../../db/activities';
import { CATEGORY_LABELS, listRoutes, type RouteSummary } from '../../db/routes';
import { listWorkouts, type WorkoutRecord } from '../../db/workouts';
import { StatusBarRow } from '../../features/home/StatusBarRow';
import { FormCard } from '../../features/home/FormCard';
import { useTraining } from '../../features/plans/useTraining';
import { libraryWorkoutId } from '../../db/plan';
import { Tile } from '../../features/home/Tile';
import { useGarminToday } from '../../features/home/useGarminToday';
import { saveScheduledWorkout } from '../../services/garmin-import';
import { RouteCard } from '../../features/routes/RouteCard';
import { useEstimate } from '../../features/routes/useEstimate';
import { pickAndImportRoute } from '../../services/import-route';
import { useDevices } from '../../state/devices';
import { useSettings } from '../../state/settings';
import { colors } from '../../theme';
import { useAccount } from '../../state/account';

const dateFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
const DAY_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

export default function HomeTab() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const compact = height < 520;
  const settings = useSettings((s) => s.settings);
  const devices = useDevices();
  const estimate = useEstimate();
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const [workouts, setWorkouts] = useState<WorkoutRecord[]>([]);
  const training = useTraining(60);
  const garminToday = useGarminToday();

  const dataVersion = useAccount((s) => s.dataVersion);
  const reload = useCallback(() => {
    void listRoutes(db).then(setRoutes);
    void listActivities(db).then(setActivities);
    void listWorkouts(db).then(setWorkouts);
    // dataVersion: recarga al llegar datos del servidor
  }, [db, dataVersion]);
  useFocusEffect(reload);

  const now = Date.now();
  // TSS semanal con la potencia normalizada guardada de cada actividad.
  const week = useMemo(
    () => weekSummary(activities.map((a) => ({ ...a, normalizedPowerW: a.npW })), now, settings.ftpW),
    [activities, settings.ftpW, now],
  );
  const streak = useMemo(() => streakDays(activities.map((a) => a.startedAt), now), [activities, now]);
  const todayIndex = Math.floor((now - startOfWeek(now)) / 86_400_000);

  // Ruta del día: cambia cada día; prioriza favoritas.
  const featured = useMemo(() => {
    const pool = routes.some((r) => r.favorite) ? routes.filter((r) => r.favorite) : routes.filter((r) => r.origin === 'builtin');
    if (pool.length === 0) return null;
    return pool[Math.floor(now / 86_400_000) % pool.length]!;
  }, [routes, now]);
  const lastRoute = routes.find((r) => r.id === activities[0]?.routeId) ?? null;
  const favorites = routes.filter((r) => r.favorite).length;
  const circuits = routes.filter((r) => r.category === 'circuitos').length;
  const connected = (devices.status.trainer === 'connected' ? 1 : 0) + (devices.status.hr === 'connected' ? 1 : 0);
  const paired = (devices.saved.trainer ? 1 : 0) + (devices.saved.hr ? 1 : 0);
  const highlights = routes.filter((r) => r.origin === 'builtin' && r.id !== featured?.id).slice(0, 8);

  const wkg = settings.riderMassKg > 0 ? settings.ftpW / settings.riderMassKg : 0;
  const openRoute = (id: string) => router.push({ pathname: '/route/[id]', params: { id } });
  const heroW = Math.max(300, Math.min(560, (width - 84 - 48) * 0.48));
  const heroH = compact ? 200 : 270;
  const maxDay = Math.max(1800, ...week.days.map((d) => d.elapsedS));

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}>
      <View style={styles.topRow}>
        <Text style={styles.hello} numberOfLines={1}>
          Hola{settings.riderName ? `, ${settings.riderName}` : ''} 👋
        </Text>
        <StatusBarRow ftpW={settings.ftpW} wkg={wkg} />
      </View>

      {/* Tarjetas grandes */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
        {garminToday.map((g) => {
          const durS = g.workout.steps.reduce((t, st) => t + st.durationS, 0);
          const savedId = `import:garmin-${g.scheduledId ?? g.date}`;
          const done = activities.some((a) => a.workoutId === savedId && a.startedAt >= startOfDay(now));
          const open = async () => {
            const id = await saveScheduledWorkout(db, g);
            router.push({ pathname: '/workout/[id]', params: { id } });
          };
          return (
            <Pressable key={savedId} onPress={() => void open()}>
              <Gradient name="blue" style={[styles.hero, { width: heroW * 0.85, height: heroH }]}>
                <Text style={styles.kicker}>HOY · GARMIN CONNECT</Text>
                <Text style={[styles.heroTitle, compact && { fontSize: 24 }]} numberOfLines={2}>
                  {done ? '¡Hecho! 💪' : g.title}
                </Text>
                <Text style={styles.heroStats}>
                  {done ? `${g.title} · ` : ''}
                  {formatDuration(durS)} · {g.workout.steps.length} pasos · en ERG
                </Text>
                <View style={styles.heroFooter}>
                  {!done && <Button title="Entrenar" variant="cta" compact onPress={() => void open()} />}
                </View>
              </Gradient>
            </Pressable>
          );
        })}
        {training.plan && (() => {
          const p = training.plan;
          const session = p.todaySession ?? p.next;
          const w = session ? workouts.find((x) => x.id === libraryWorkoutId(session.workoutId)) : null;
          const isToday = !!p.todaySession;
          return (
            <Pressable onPress={() => (w ? router.push({ pathname: '/workout/[id]', params: { id: w.id } }) : router.push({ pathname: '/plan/[id]', params: { id: p.def.id } }))}>
              <Gradient name="orange" style={[styles.hero, { width: heroW * 0.85, height: heroH }]}>
                <Text style={styles.kicker}>{isToday ? 'HOY · ' : 'PRÓXIMO · '}{p.def.name.toUpperCase()}</Text>
                <Text style={[styles.heroTitle, compact && { fontSize: 24 }]} numberOfLines={2}>
                  {p.todaySession?.status === 'done' ? '¡Hecho! 💪' : (w?.name ?? (session ? session.workoutId : 'Plan terminado'))}
                </Text>
                <Text style={styles.heroStats}>
                  {session && !isToday ? `${new Date(session.day).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })} · ` : ''}
                  Semana {session?.week ?? p.def.weeks.length} de {p.def.weeks.length} · {p.progress.done}/{p.progress.total} sesiones
                </Text>
                <View style={styles.heroFooter}>
                  {w && p.todaySession?.status !== 'done' && (
                    <Button title={isToday ? 'Entrenar' : 'Ver entreno'} variant="cta" compact onPress={() => router.push({ pathname: '/workout/[id]', params: { id: w.id } })} />
                  )}
                </View>
              </Gradient>
            </Pressable>
          );
        })()}
        {featured && (
          <Pressable onPress={() => openRoute(featured.id)}>
            <Gradient name="hero" style={[styles.hero, { width: heroW, height: heroH }]}>
              <Text style={styles.kicker}>RUTA DEL DÍA · {CATEGORY_LABELS[featured.category].toUpperCase()}</Text>
              <Text style={[styles.heroTitle, compact && { fontSize: 24 }]} numberOfLines={1}>
                {featured.name}
              </Text>
              <Text style={styles.heroStats}>
                {formatDistance(featured.distanceM)}  ·  +{Math.round(featured.ascentM)} m
                {estimate(featured.profile) != null ? `  ·  ≈ ${formatDuration(estimate(featured.profile)!)}` : ''}
              </Text>
              <View style={{ flex: 1, justifyContent: 'flex-end' }}>
                <MiniProfile profile={featured.profile} height={compact ? 50 : 80} />
              </View>
              <View style={styles.heroFooter}>
                <Button title="Rodar" variant="cta" compact onPress={() => openRoute(featured.id)} />
              </View>
            </Gradient>
          </Pressable>
        )}

        <Gradient name="week" style={[styles.hero, { width: heroW * 0.85, height: heroH }]}>
          <View style={styles.rowBetween}>
            <Text style={styles.kicker}>TU SEMANA</Text>
            <Text style={styles.streak}>{streak > 0 ? `🔥 ${streak} ${streak === 1 ? 'día' : 'días'}` : ''}</Text>
          </View>
          <View style={styles.weekTotals}>
            <Big label="Tiempo" value={formatDuration(week.elapsedS)} />
            <Big label="Km" value={(week.distanceM / 1000).toFixed(0)} />
            <Big label="TSS" value={String(Math.round(week.tss))} />
            {!compact && <Big label="Desnivel" value={`${Math.round(week.ascentM)} m`} />}
            {!compact && <Big label="kJ" value={String(Math.round(week.kJ))} />}
            {!compact && <Big label="Sesiones" value={String(week.activities)} />}
          </View>
          <View style={styles.bars}>
            {week.days.map((d, i) => (
              <View key={i} style={styles.barCol}>
                <View style={[styles.barTrack, { height: compact ? 40 : 64 }]}>
                  <View
                    style={[
                      styles.bar,
                      { height: `${Math.max(d.elapsedS > 0 ? 8 : 0, (d.elapsedS / maxDay) * 100)}%` },
                      i === todayIndex && { backgroundColor: colors.cta },
                    ]}
                  />
                </View>
                <Text style={[styles.day, i === todayIndex && { color: '#fff' }]}>{DAY_LETTERS[i]}</Text>
              </View>
            ))}
          </View>
        </Gradient>

        <Pressable onPress={() => router.push('/perfil')}>
          <FormCard series={training.fitness} width={heroW * 0.85} height={heroH} compact={compact} />
        </Pressable>

        <Pressable onPress={() => router.push('/entrena')}>
          <Gradient name="orange" style={[styles.hero, { width: heroW * 0.75, height: heroH }]}>
            <Text style={styles.kicker}>ENTRENA</Text>
            <Text style={[styles.heroTitle, compact && { fontSize: 24 }]} numberOfLines={2}>
              {workouts.length > 0 ? 'Tus entrenos' : 'Entrenos estructurados'}
            </Text>
            <Text style={styles.heroStats} numberOfLines={2}>
              {workouts.length > 0
                ? `${workouts.length} ${workouts.length === 1 ? 'entreno guardado' : 'entrenos guardados'} · en ERG, con o sin mapa`
                : 'Importa .zwo, .erg, .mrc o .fit de TrainingPeaks y ruédalos en ERG'}
            </Text>
            <View style={styles.heroFooter}>
              <Button title="Ir a entrena" variant="cta" compact onPress={() => router.push('/entrena')} />
            </View>
          </Gradient>
        </Pressable>
      </ScrollView>

      {/* Mosaicos */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
        <Tile
          icon="bike"
          gradient="green"
          title="Seguir rodando"
          subtitle={lastRoute ? lastRoute.name : 'Aún nada'}
          onPress={() => (lastRoute ? openRoute(lastRoute.id) : router.push('/rutas'))}
        />
        <Tile icon="star" gradient="pink" title="Rutas favoritas" subtitle={`${favorites} rutas`} onPress={() => router.push('/rutas')} />
        <Tile icon="bolt" gradient="violet" title="Mis entrenos" subtitle={`${workouts.length} entrenos`} onPress={() => router.push('/entrena')} />
        <Tile icon="route" gradient="blue" title="Circuitos" subtitle={`${circuits} circuitos`} onPress={() => router.push('/rutas')} />
        <Tile
          icon="plus"
          gradient="orange"
          title="Importar ruta"
          subtitle="GPX, TCX o FIT"
          onPress={() =>
            void pickAndImportRoute(db).then((r) => {
              if (r.status === 'imported') openRoute(r.id);
            })
          }
        />
        <Tile icon="home" gradient="slate" title="Ruta desde casa" subtitle="Circuito automático" onPress={() => router.push('/route/round-trip')} />
        <Tile icon="heart" gradient="teal" title="Dispositivos" subtitle={`${connected}/${paired} conectados`} onPress={() => router.push('/devices')} />
      </ScrollView>

      <Text style={styles.section}>Rutas destacadas</Text>
      <FlatList
        horizontal
        data={highlights}
        keyExtractor={(r) => r.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 12 }}
        renderItem={({ item }) => (
          <RouteCard route={item} width={260} estimateS={estimate(item.profile)} onPress={() => openRoute(item.id)} />
        )}
      />

      <View style={styles.rowBetween}>
        <Text style={styles.section}>Últimas actividades</Text>
        {activities.length > 0 && <Button title="Ver todas" variant="ghost" compact onPress={() => router.push('/activities')} />}
      </View>
      {activities.length === 0 ? (
        <Text style={styles.dim}>Cuando termines tu primera sesión aparecerá aquí.</Text>
      ) : (
        activities.slice(0, 3).map((a) => (
          <Pressable
            key={a.id}
            style={({ pressed }) => [styles.activity, pressed && { opacity: 0.7 }]}
            onPress={() => router.push({ pathname: '/activity/[id]', params: { id: a.id } })}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.activityTitle} numberOfLines={1}>
                {a.routeName}
              </Text>
              <Text style={styles.dim}>{dateFmt.format(new Date(a.startedAt))}</Text>
            </View>
            <Text style={styles.activityStat}>{formatDuration(a.elapsedS)}</Text>
            <Text style={styles.activityStat}>{formatDistance(a.distanceM)}</Text>
            <Text style={[styles.activityStat, { color: colors.power }]}>{Math.round(a.avgPowerW ?? 0)} W</Text>
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}

function Big({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.big}>
      <Text style={styles.bigLabel}>{label}</Text>
      <Text style={styles.bigValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 16 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  hello: { color: colors.text, fontSize: 24, fontWeight: '900', flexShrink: 1 },
  hero: { borderRadius: 18, padding: 16, gap: 4, overflow: 'hidden' },
  kicker: { color: 'rgba(255,255,255,0.85)', fontWeight: '800', fontSize: 11, letterSpacing: 1 },
  heroTitle: { color: '#fff', fontWeight: '900', fontStyle: 'italic', fontSize: 30, letterSpacing: -0.5 },
  heroStats: { color: 'rgba(255,255,255,0.85)', fontWeight: '700' },
  heroFooter: { flexDirection: 'row', marginTop: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  streak: { color: colors.cta, fontWeight: '800' },
  weekTotals: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6, marginTop: 6 },
  big: { width: '33%' },
  bigLabel: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  bigValue: { color: '#fff', fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  bars: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 6 },
  barCol: { flex: 1, alignItems: 'center', gap: 3 },
  barTrack: { width: '100%', justifyContent: 'flex-end', backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 4 },
  bar: { width: '100%', backgroundColor: colors.ok, borderRadius: 4 },
  day: { color: 'rgba(255,255,255,0.6)', fontSize: 10, fontWeight: '800' },
  section: { color: colors.text, fontWeight: '900', fontSize: 18 },
  dim: { color: colors.textDim },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: colors.surface, borderRadius: 12, padding: 12 },
  activityTitle: { color: colors.text, fontWeight: '700' },
  activityStat: { color: colors.text, fontWeight: '600', minWidth: 64, textAlign: 'right' },
});
