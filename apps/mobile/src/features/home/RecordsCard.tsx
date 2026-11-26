import { StyleSheet, Text, View } from 'react-native';
import { RECORD_LABEL, RECORD_WINDOWS, type PowerRecord, type RecordWindow } from '@mapride/core';
import { colors } from '../../theme';

const dateFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });

/** Récords de potencia (5″, 1′, 5′, 20′, 60′) con W/kg y fecha. */
export function RecordsCard({ records, massKg }: { records: Partial<Record<RecordWindow, PowerRecord>>; massKg: number }) {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Récords de potencia</Text>
      <View style={styles.row}>
        {RECORD_WINDOWS.map((w) => {
          const r = records[w];
          return (
            <View key={w} style={styles.cell}>
              <Text style={styles.window}>{RECORD_LABEL[w]}</Text>
              <Text style={styles.watts}>{r ? `${r.watts}` : '—'}</Text>
              <Text style={styles.sub}>{r ? `${(r.watts / massKg).toFixed(1).replace('.', ',')} W/kg` : 'sin datos'}</Text>
              {r && <Text style={styles.sub}>{dateFmt.format(new Date(r.startedAt))}</Text>}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 10 },
  title: { color: colors.text, fontWeight: '800', fontSize: 16 },
  row: { flexDirection: 'row', gap: 8 },
  cell: { flex: 1, backgroundColor: colors.surfaceAlt, borderRadius: 10, padding: 8, alignItems: 'center' },
  window: { color: colors.cta, fontWeight: '900' },
  watts: { color: colors.text, fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'] },
  sub: { color: colors.textDim, fontSize: 10 },
});
