import { StyleSheet, Text, View } from 'react-native';
import { formatDuration, type WeekSummary } from '@mapride/core';
import { colors } from '../../theme';

const DAY_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

/** Resumen semanal: totales, barras por día y racha. */
export function WeekCard({ week, streak, todayIndex }: { week: WeekSummary; streak: number; todayIndex: number }) {
  const maxS = Math.max(1800, ...week.days.map((d) => d.elapsedS));
  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Esta semana</Text>
        <Text style={styles.streak}>{streak > 0 ? `🔥 ${streak} ${streak === 1 ? 'día' : 'días'} seguidos` : 'Sin racha'}</Text>
      </View>
      <View style={styles.row}>
        <View style={styles.totals}>
          <Total label="Tiempo" value={formatDuration(week.elapsedS)} />
          <Total label="Distancia" value={`${(week.distanceM / 1000).toFixed(0)} km`} />
          <Total label="Desnivel" value={`${Math.round(week.ascentM)} m`} />
          <Total label="Trabajo" value={`${Math.round(week.kJ)} kJ`} />
          <Total label="TSS" value={String(Math.round(week.tss))} />
          <Total label="Sesiones" value={String(week.activities)} />
        </View>
        <View style={styles.bars}>
          {week.days.map((d, i) => (
            <View key={i} style={styles.barCol}>
              <View style={styles.barTrack}>
                <View
                  style={[
                    styles.bar,
                    { height: `${Math.max(d.elapsedS > 0 ? 6 : 0, (d.elapsedS / maxS) * 100)}%` },
                    i === todayIndex && { backgroundColor: colors.accent },
                  ]}
                />
              </View>
              <Text style={[styles.day, i === todayIndex && { color: colors.text }]}>{DAY_LETTERS[i]}</Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.total}>
      <Text style={styles.totalLabel}>{label}</Text>
      <Text style={styles.totalValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 10 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.text, fontWeight: '800', fontSize: 16 },
  streak: { color: colors.power, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 16 },
  totals: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  total: { width: '33%' },
  totalLabel: { color: colors.textDim, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  totalValue: { color: colors.text, fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
  bars: { width: 180, flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  barCol: { flex: 1, alignItems: 'center', gap: 4 },
  barTrack: { height: 70, width: '100%', justifyContent: 'flex-end', backgroundColor: colors.surfaceAlt, borderRadius: 4 },
  bar: { width: '100%', backgroundColor: colors.ok, borderRadius: 4 },
  day: { color: colors.textDim, fontSize: 11, fontWeight: '700' },
});
