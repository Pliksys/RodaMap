import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDistance, formatDuration, startOfWeek, streakDays, weekSummary } from '@mapride/core';
import { Button } from '../../components/Button';
import { DeviceChips } from '../../components/DeviceChips';
import { Icon } from '../../components/Icon';
import { MiniProfile } from '../../components/MiniProfile';
import { listActivities, type ActivitySummary } from '../../db/activities';
import { CATEGORY_LABELS, listRoutes, type RouteSummary } from '../../db/routes';
import { WeekCard } from '../../features/home/WeekCard';
import { RouteCard } from '../../features/routes/RouteCard';
import { useEstimate } from '../../features/routes/useEstimate';
import { useSettings } from '../../state/settings';
import { colors } from '../../theme';

const dateFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });

export default function HomeTab() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const settings = useSettings((s) => s.settings);
  const estimate = useEstimate();
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [activities, setActivities] = useState<ActivitySummary[]>([]);

  useFocusEffect(
    useCallback(() => {
      void listRoutes(db).then(setRoutes);
      void listActivities(db).then(setActivities);
    }, [db]),
  );

  const now = Date.now();
  const week = useMemo(() => weekSummary(activities, now, settings.ftpW), [activities, settings.ftpW, now]);
  const streak = useMemo(() => streakDays(activities.map((a) => a.startedAt), now), [activities, now]);
  const todayIndex = Math.floor((now - startOfWeek(now)) / 86_400_000);

  // Ruta del día: cambia cada día; prioriza favoritas.
  const featured = useMemo(() => {
    const pool = routes.some((r) => r.favorite) ? routes.filter((r) => r.favorite) : routes.filter((r) => r.origin === 'builtin');
    if (pool.length === 0) return null;
    const day = Math.floor(now / 86_400_000);
    return pool[day % pool.length]!;
  }, [routes, now]);
  const lastRouteId = activities[0]?.routeId ?? null;
  const lastRoute = routes.find((r) => r.id === lastRouteId) ?? null;
  const highlights = routes.filter((r) => r.origin === 'builtin' && r.id !== featured?.id).slice(0, 8);

  const wkg = settings.riderMassKg > 0 ? settings.ftpW / settings.riderMassKg : 0;
  const openRoute = (id: string) => router.push({ pathname: '/route/[id]', params: { id } });

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}>
      {/* Cabecera */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.hello}>Hola{settings.riderName ? `, ${settings.riderName}` : ''} 👋</Text>
          <Text style={styles.sub}>
            FTP {settings.ftpW} W · {wkg.toFixed(1).replace('.', ',')} W/kg
          </Text>
        </View>
        <DeviceChips />
      </View>

      {/* Hoy */}
      <View style={styles.todayRow}>
        {featured && (
          <Pressable style={({ pressed }) => [styles.hero, pressed && { opacity: 0.8 }]} onPress={() => openRoute(featured.id)}>
            <Text style={styles.heroKicker}>RUTA DEL DÍA · {CATEGORY_LABELS[featured.category].toUpperCase()}</Text>
            <Text style={styles.heroTitle} numberOfLines={1}>
              {featured.name}
            </Text>
            <Text style={styles.heroStats}>
              {formatDistance(featured.distanceM)} · +{Math.round(featured.ascentM)} m
              {estimate(featured.profile) != null ? ` · ≈ ${formatDuration(estimate(featured.profile)!)}` : ''}
            </Text>
            <View style={styles.heroProfile}>
              <MiniProfile profile={featured.profile} height={70} />
            </View>
            <View style={{ flexDirection: 'row' }}>
              <Button title="Rodar" compact onPress={() => openRoute(featured.id)} />
            </View>
          </Pressable>
        )}
        <View style={styles.quick}>
          <QuickAction icon="route" title="Rodar una ruta" subtitle="Puertos, circuitos, importadas" onPress={() => router.push('/rutas')} />
          <QuickAction
            icon="bike"
            title="Rodar lo último"
            subtitle={lastRoute ? lastRoute.name : 'Aún no hay actividades'}
            disabled={!lastRoute}
            onPress={() => lastRoute && openRoute(lastRoute.id)}
          />
          <QuickAction icon="bolt" title="Entreno libre ERG" subtitle="Llega con los entrenos (fase 3)" disabled onPress={() => router.push('/entrena')} />
        </View>
      </View>

      <WeekCard week={week} streak={streak} todayIndex={todayIndex} />

      {/* Destacadas */}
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

      {/* Últimas actividades */}
      <View style={styles.sectionRow}>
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
              <Text style={styles.activityTitle}>{a.routeName}</Text>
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

function QuickAction(props: {
  icon: 'route' | 'bike' | 'bolt';
  title: string;
  subtitle: string;
  onPress(): void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      style={({ pressed }) => [styles.qa, pressed && { opacity: 0.7 }, props.disabled && { opacity: 0.45 }]}
    >
      <Icon name={props.icon} size={22} color={colors.accent} />
      <View style={{ flex: 1 }}>
        <Text style={styles.qaTitle}>{props.title}</Text>
        <Text style={styles.dim} numberOfLines={1}>
          {props.subtitle}
        </Text>
      </View>
      <Icon name="chevron" size={18} color={colors.textDim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  hello: { color: colors.text, fontSize: 26, fontWeight: '800' },
  sub: { color: colors.textDim, fontWeight: '600' },
  todayRow: { flexDirection: 'row', gap: 14 },
  hero: { flex: 1.4, backgroundColor: colors.surface, borderRadius: 16, padding: 16, gap: 6, borderWidth: 1, borderColor: colors.accentDim },
  heroKicker: { color: colors.accent, fontWeight: '800', fontSize: 11, letterSpacing: 0.5 },
  heroTitle: { color: colors.text, fontWeight: '800', fontSize: 22 },
  heroStats: { color: colors.textDim, fontWeight: '600' },
  heroProfile: { marginVertical: 4 },
  quick: { flex: 1, gap: 10 },
  qa: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    flex: 1,
  },
  qaTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  section: { color: colors.text, fontWeight: '800', fontSize: 18 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dim: { color: colors.textDim },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: colors.surface, borderRadius: 12, padding: 12 },
  activityTitle: { color: colors.text, fontWeight: '700' },
  activityStat: { color: colors.text, fontWeight: '600', minWidth: 64, textAlign: 'right' },
});
