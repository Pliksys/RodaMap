import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { tierLabel, TIERS, type AchievementState, type TrophyState } from '@mapride/core';
import { Medal, TIER_COLORS } from '../features/awards/Medal';
import { useAwards } from '../features/awards/useAwards';
import { useSettings } from '../state/settings';
import { colors } from '../theme';

const dateFmt = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' });
const GROUPS: { id: TrophyState['group']; title: string }[] = [
  { id: 'hazañas', title: 'Hazañas' },
  { id: 'puertos', title: 'Puertos míticos' },
  { id: 'circuitos', title: 'Circuitos' },
];

const fmt = (v: number) => (v >= 100 ? Math.floor(v).toLocaleString('es-ES') : String(Math.floor(v * 10) / 10).replace('.', ','));

export default function AwardsScreen() {
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'logros' | 'trofeos'>(params.tab === 'trofeos' ? 'trofeos' : 'logros');
  const result = useAwards((s) => s.result);
  const refresh = useAwards((s) => s.refresh);
  const seenAt = useSettings((s) => s.settings.awardsSeenAt);
  const [seenBefore] = useState(seenAt);

  useFocusEffect(
    useCallback(() => {
      void refresh(db);
    }, [db, refresh]),
  );
  // Al abrir la pantalla, lo nuevo pasa a "visto" (se sigue marcando mientras esté abierta).
  useEffect(() => {
    void useSettings.getState().update(db, { awardsSeenAt: Date.now() });
  }, [db]);

  const isNew = (at: number | null) => at != null && at > seenBefore;
  const trophyCount = result?.trophies.filter((t) => t.unlockedAt != null).length ?? 0;
  const medalCount = result?.achievements.reduce((n, a) => n + a.unlockedAt.filter((u) => u != null).length, 0) ?? 0;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.segment}>
        {(['logros', 'trofeos'] as const).map((t) => (
          <Pressable key={t} onPress={() => setTab(t)} style={[styles.seg, tab === t && styles.segActive]}>
            <Text style={[styles.segText, tab === t && { color: colors.bg }]}>
              {t === 'logros' ? `Logros · ${medalCount}/${(result?.achievements.length ?? 0) * TIERS.length}` : `Trofeos · ${trophyCount}/${result?.trophies.length ?? 0}`}
            </Text>
          </Pressable>
        ))}
      </View>

      {tab === 'logros' ? (
        <View style={styles.grid}>
          {result?.achievements.map((a) => <AchievementCard key={a.id} a={a} isNew={a.unlockedAt.some(isNew)} />)}
        </View>
      ) : (
        GROUPS.map((g) => (
          <View key={g.id} style={{ gap: 10 }}>
            <Text style={styles.groupTitle}>{g.title}</Text>
            <View style={styles.grid}>
              {result?.trophies
                .filter((t) => t.group === g.id)
                .map((t) => <TrophyCard key={t.id} t={t} isNew={isNew(t.unlockedAt)} />)}
            </View>
          </View>
        ))
      )}
      <Text style={styles.note}>
        Se calculan con tus actividades guardadas en este móvil. Cuando tengamos el servidor se sincronizarán con tu cuenta.
      </Text>
    </ScrollView>
  );
}

function AchievementCard({ a, isNew }: { a: AchievementState; isNew: boolean }) {
  const reached = a.unlockedAt.filter((u) => u != null).length;
  const prev = reached > 0 ? (a.targets[reached - 1] ?? 0) : 0;
  const pct = a.next == null ? 1 : Math.max(0, Math.min(1, (a.value - prev) / (a.next - prev)));
  return (
    <View style={styles.card}>
      {isNew && <NewTag />}
      <View style={styles.cardTop}>
        <Medal icon={a.icon} tier={a.tier} locked={a.tier == null} size={60} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.title}>{a.title}</Text>
          <Text style={styles.dim}>{a.description}</Text>
          <Text style={[styles.tier, a.tier && { color: TIER_COLORS[a.tier][0] }]}>{a.tier ? tierLabel(a.tier) : 'Sin nivel'}</Text>
        </View>
      </View>
      <View style={styles.track}>
        <View style={[styles.bar, { width: `${pct * 100}%`, backgroundColor: a.tier ? TIER_COLORS[a.tier][0] : colors.accent }]} />
      </View>
      <Text style={styles.progress}>
        {fmt(a.value)} {a.unit} {a.next != null ? `· siguiente nivel: ${fmt(a.next)} ${a.unit}` : '· ¡nivel máximo!'}
      </Text>
      <View style={styles.tiers}>
        {TIERS.map((t, i) => (
          <View key={t} style={[styles.tierDot, { backgroundColor: a.unlockedAt[i] != null ? TIER_COLORS[t][0] : colors.surfaceAlt }]} />
        ))}
      </View>
    </View>
  );
}

function TrophyCard({ t, isNew }: { t: TrophyState; isNew: boolean }) {
  const locked = t.unlockedAt == null;
  return (
    <Pressable
      style={({ pressed }) => [styles.card, styles.trophy, pressed && !locked && { opacity: 0.8 }]}
      disabled={!t.activityId}
      onPress={() => t.activityId && router.push({ pathname: '/activity/[id]', params: { id: t.activityId } })}
    >
      {isNew && <NewTag />}
      <Medal icon={t.icon} trophy locked={locked} size={56} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.title, locked && { color: colors.textDim }]}>{t.title}</Text>
        <Text style={styles.dim}>{t.description}</Text>
        {t.unlockedAt != null && <Text style={styles.date}>{dateFmt.format(new Date(t.unlockedAt))}</Text>}
      </View>
    </Pressable>
  );
}

const NewTag = () => (
  <View style={styles.newTag}>
    <Text style={styles.newText}>NUEVO</Text>
  </View>
);

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 16 },
  segment: { flexDirection: 'row', alignSelf: 'flex-start', backgroundColor: colors.surface, borderRadius: 12, padding: 3 },
  seg: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10 },
  segActive: { backgroundColor: colors.text },
  segText: { color: colors.text, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  groupTitle: { color: colors.text, fontWeight: '800', fontSize: 17 },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 8, width: 320, flexGrow: 1 },
  trophy: { flexDirection: 'row', alignItems: 'center', gap: 12, width: 260 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: colors.text, fontWeight: '800', fontSize: 15 },
  dim: { color: colors.textDim, fontSize: 12 },
  tier: { color: colors.textDim, fontWeight: '800', fontSize: 12 },
  date: { color: colors.accent, fontWeight: '700', fontSize: 11 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4 },
  progress: { color: colors.text, fontSize: 12, fontWeight: '600' },
  tiers: { flexDirection: 'row', gap: 6 },
  tierDot: { width: 14, height: 14, borderRadius: 7 },
  newTag: { position: 'absolute', top: 8, right: 8, backgroundColor: colors.danger, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, zIndex: 1 },
  newText: { color: '#fff', fontWeight: '900', fontSize: 10 },
  note: { color: colors.textDim, fontSize: 12, textAlign: 'center' },
});
