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
}

export const MetricTile = memo(function MetricTile({ label, value, unit, color, large, compact }: Props) {
  return (
    <View style={styles.tile}>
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
    </View>
  );
});

const styles = StyleSheet.create({
  tile: { flex: 1, minWidth: 0, paddingHorizontal: 6, paddingVertical: 4, alignItems: 'center' },
  label: { color: colors.textDim, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  value: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  valueLarge: { fontSize: 34 },
  valueCompact: { fontSize: 17 },
  valueLargeCompact: { fontSize: 23 },
  labelCompact: { fontSize: 9 },
  unit: { fontSize: 13, fontWeight: '500', color: colors.textDim },
});
