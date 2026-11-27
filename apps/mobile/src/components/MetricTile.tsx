import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

interface Props {
  label: string;
  value: string;
  unit?: string;
  color?: string;
  large?: boolean;
  compact?: boolean;
  /** Etiqueta de zona (p. ej. "Z3 · Tempo") con su color. */
  badge?: { text: string; color: string } | null;
}

export const MetricTile = memo(function MetricTile({ label, value, unit, color, large, compact, badge }: Props) {
  return (
    <View style={[styles.tile, large && styles.tileLarge, compact && styles.tileCompact]}>
      <Text style={[styles.label, compact && styles.labelCompact]} numberOfLines={1}>
        {label}
      </Text>
      <Text
        style={[
          styles.value,
          large && styles.valueLarge,
          compact && (large ? styles.valueLargeCompact : styles.valueCompact),
          color ? { color } : null,
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
        {unit ? <Text style={styles.unit}> {unit}</Text> : null}
      </Text>
      {badge ? (
        <Text style={[styles.badge, { backgroundColor: badge.color }, compact && styles.badgeCompact]} numberOfLines={1}>
          {badge.text}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  // Cada dato en su propio recuadro (fondo translúcido, etiqueta arriba a la izquierda).
  tile: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 7,
    alignItems: 'flex-start',
    backgroundColor: colors.overlay,
    borderRadius: 14,
  },
  tileCompact: { paddingHorizontal: 7, paddingTop: 4, paddingBottom: 5, borderRadius: 11 },
  tileLarge: { flex: 1.35 },
  label: { color: colors.textDim, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  value: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  valueLarge: { fontSize: 36 },
  valueCompact: { fontSize: 18 },
  valueLargeCompact: { fontSize: 24 },
  labelCompact: { fontSize: 8, letterSpacing: 0.5 },
  badge: {
    color: '#0d0b1c',
    fontSize: 10,
    fontWeight: '900',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    overflow: 'hidden',
    marginTop: 1,
  },
  badgeCompact: { fontSize: 9, paddingHorizontal: 4 },
  unit: { fontSize: 13, fontWeight: '700', color: colors.textDim },
});
