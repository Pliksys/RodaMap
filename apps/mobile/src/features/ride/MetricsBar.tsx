import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatDistance, formatDuration, formatGrade, msToKmh, type RideSnapshot } from '@mapride/core';
import { MetricTile } from '../../components/MetricTile';
import { gradeColor } from '../../components/ElevationProfile';
import { colors } from '../../theme';

const dash = '—';

export const MetricsBar = memo(function MetricsBar({ s, compact }: { s: RideSnapshot; compact?: boolean }) {
  return (
    <View style={styles.bar}>
      <MetricTile compact={compact} label="Potencia" value={s.powerW != null ? String(s.powerW) : dash} unit="W" color={colors.power} large />
      <MetricTile compact={compact} label="Velocidad" value={msToKmh(s.speedMs).toFixed(1).replace('.', ',')} unit="km/h" large />
      <MetricTile compact={compact} label="Cadencia" value={s.cadenceRpm != null ? String(s.cadenceRpm) : dash} unit="rpm" />
      <MetricTile compact={compact} label="Pulso" value={s.heartRateBpm != null ? String(s.heartRateBpm) : dash} unit="ppm" color={colors.hr} />
      <MetricTile compact={compact} label="Tiempo" value={formatDuration(s.elapsedS)} />
      <MetricTile compact={compact} label="Distancia" value={formatDistance(s.distanceM).replace(' km', '')} unit="km" />
      <MetricTile compact={compact} label="Desnivel +" value={String(Math.round(s.ascentM))} unit="m" />
      <MetricTile compact={compact} label="Pendiente" value={formatGrade(s.route.grade).replace(' %', '')} unit="%" color={gradeColor(s.route.grade)} large />
    </View>
  );
});

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.overlay,
    borderRadius: 14,
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
});
