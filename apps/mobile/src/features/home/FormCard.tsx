import { StyleSheet, Text, View } from 'react-native';
import { formLabel, type FitnessDay } from '@mapride/core';
import { FitnessChart, FITNESS_COLORS } from '../../components/FitnessChart';
import { Gradient } from '../../components/Gradient';
import { colors } from '../../theme';

/** Tarjeta de forma: CTL, ATL, TSB y curva de los últimos días. */
export function FormCard({ series, width, height, compact }: { series: FitnessDay[]; width?: number; height: number; compact?: boolean }) {
  const last = series.at(-1);
  const ctl = last?.ctl ?? 0;
  const atl = last?.atl ?? 0;
  const tsb = ctl - atl;
  const form = formLabel(tsb);
  const toneColor = { fresh: FITNESS_COLORS.tsbUp, neutral: colors.text, tired: FITNESS_COLORS.tsbDown, overreached: colors.danger }[form.tone];
  return (
    <Gradient name="violet" style={[styles.card, { height }, width ? { width } : null]}>
      <View style={styles.row}>
        <Text style={styles.kicker}>FORMA · {series.length} DÍAS</Text>
        <Text style={[styles.form, { color: toneColor }]}>{form.label}</Text>
      </View>
      <View style={styles.values}>
        <Value label="Fitness (CTL)" value={Math.round(ctl)} color={FITNESS_COLORS.ctl} />
        <Value label="Fatiga (ATL)" value={Math.round(atl)} color={FITNESS_COLORS.atl} />
        <Value label="Forma (TSB)" value={Math.round(tsb)} color={toneColor} signed />
      </View>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <FitnessChart series={series} height={compact ? 50 : 80} />
      </View>
    </Gradient>
  );
}

function Value({ label, value, color, signed }: { label: string; value: number; color: string; signed?: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, { color }]}>{signed && value > 0 ? `+${value}` : value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, padding: 16, gap: 6, overflow: 'hidden' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  kicker: { color: 'rgba(255,255,255,0.85)', fontWeight: '800', fontSize: 11, letterSpacing: 1 },
  form: { fontWeight: '900' },
  values: { flexDirection: 'row', gap: 8 },
  label: { color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  value: { fontSize: 22, fontWeight: '900', fontVariant: ['tabular-nums'] },
});
