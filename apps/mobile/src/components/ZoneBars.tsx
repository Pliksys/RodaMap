import { StyleSheet, Text, View } from 'react-native';
import { formatDuration, type Zone } from '@mapride/core';
import { colors } from '../theme';

/** Tiempo en cada zona como barras horizontales. */
export function ZoneBars({ title, zones, seconds }: { title: string; zones: Zone[]; seconds: number[] }) {
  const total = seconds.reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  const max = Math.max(...seconds);
  return (
    <View style={styles.box}>
      <Text style={styles.title}>{title}</Text>
      {zones.map((z, i) => {
        const s = seconds[i] ?? 0;
        return (
          <View key={z.index} style={styles.row}>
            <Text style={[styles.z, { color: z.color }]}>Z{z.index}</Text>
            <View style={styles.track}>
              <View style={[styles.bar, { width: `${max ? (s / max) * 100 : 0}%`, backgroundColor: z.color }]} />
            </View>
            <Text style={styles.time}>{formatDuration(s)}</Text>
            <Text style={styles.pct}>{Math.round((100 * s) / total)} %</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.surface, borderRadius: 12, padding: 12, gap: 5, flex: 1 },
  title: { color: colors.text, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  z: { width: 26, fontWeight: '900' },
  track: { flex: 1, height: 10, backgroundColor: colors.surfaceAlt, borderRadius: 5, overflow: 'hidden' },
  bar: { height: 10, borderRadius: 5 },
  time: { color: colors.text, width: 56, textAlign: 'right', fontVariant: ['tabular-nums'], fontSize: 12 },
  pct: { color: colors.textDim, width: 38, textAlign: 'right', fontSize: 12 },
});
