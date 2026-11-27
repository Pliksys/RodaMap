import { Pressable, StyleSheet, Text, View } from 'react-native';
import { hrZones, powerZones, type HrProfile, type Zone } from '@mapride/core';
import { colors } from '../theme';

interface Props {
  ftpW: number;
  hr: HrProfile;
  onMethod(m: HrProfile['method']): void;
}

/** Zonas de potencia (Coggan) y de pulso con su rango. */
export function ZonesCard({ ftpW, hr, onMethod }: Props) {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Zonas</Text>
      <View style={styles.cols}>
        <View style={styles.col}>
          <Text style={styles.sub}>Potencia · FTP {ftpW} W</Text>
          {powerZones(ftpW).map((z) => (
            <Row key={z.index} z={z} unit="W" />
          ))}
        </View>
        <View style={styles.col}>
          <View style={styles.hrHeader}>
            <Text style={styles.sub}>Pulso · máx {hr.maxHr}</Text>
            <View style={styles.segment}>
              {(['max', 'karvonen'] as const).map((m) => (
                <Pressable key={m} onPress={() => onMethod(m)} style={[styles.seg, hr.method === m && styles.segActive]}>
                  <Text style={styles.segText}>{m === 'max' ? '% FC máx' : 'Karvonen'}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          {hrZones(hr).map((z) => (
            <Row key={z.index} z={z} unit="ppm" />
          ))}
          <Text style={styles.note}>
            {hr.method === 'max' ? 'Porcentaje de tu FC máxima.' : `Reserva cardiaca: reposo ${hr.restHr} + % × (máx − reposo).`} Cambia
            FC máx y reposo en Ajustes.
          </Text>
        </View>
      </View>
    </View>
  );
}

function Row({ z, unit }: { z: Zone; unit: string }) {
  return (
    <View style={styles.row}>
      <View style={[styles.swatch, { backgroundColor: z.color }]}>
        <Text style={styles.swatchText}>Z{z.index}</Text>
      </View>
      <Text style={styles.name} numberOfLines={1}>
        {z.name}
      </Text>
      <Text style={styles.range}>{z.max == null ? `> ${z.min - 1} ${unit}` : `${z.min}–${z.max} ${unit}`}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 10 },
  title: { color: colors.text, fontWeight: '800', fontSize: 16 },
  cols: { flexDirection: 'row', gap: 16 },
  col: { flex: 1, gap: 5 },
  sub: { color: colors.textDim, fontWeight: '700', fontSize: 12 },
  hrHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  segment: { flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: 8, padding: 2 },
  seg: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  segActive: { backgroundColor: colors.accent },
  segText: { color: colors.text, fontWeight: '700', fontSize: 11 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 30, borderRadius: 6, paddingVertical: 2, alignItems: 'center' },
  swatchText: { color: '#0d0b1c', fontWeight: '900', fontSize: 11 },
  name: { color: colors.text, flex: 1, fontSize: 13 },
  range: { color: colors.text, fontWeight: '700', fontVariant: ['tabular-nums'], fontSize: 13 },
  note: { color: colors.textDim, fontSize: 11, marginTop: 2 },
});
