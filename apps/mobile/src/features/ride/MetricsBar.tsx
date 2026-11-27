import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { formatDistance, formatDuration, formatGrade, hrZoneOf, msToKmh, powerZoneOf, type HrProfile, type RideSnapshot } from '@mapride/core';
import { MetricTile } from '../../components/MetricTile';
import { gradeColor } from '../../components/ElevationProfile';
import { colors } from '../../theme';

const dash = '—';

interface Props {
  s: RideSnapshot;
  compact?: boolean;
  ftpW: number;
  hr: HrProfile;
}

export const MetricsBar = memo(function MetricsBar({ s, compact, ftpW, hr }: Props) {
  // Zona con la potencia mostrada (media de 3 s si está activada) y el pulso.
  const pz = s.powerW != null && s.powerW > 0 ? powerZoneOf(s.powerW, ftpW) : null;
  const hz = s.heartRateBpm != null ? hrZoneOf(s.heartRateBpm, hr) : null;
  const powerBadge = pz ? { text: compact ? `Z${pz.index}` : `Z${pz.index} · ${pz.name}`, color: pz.color } : null;
  const hrBadge = hz ? { text: compact ? `Z${hz.index}` : `Z${hz.index} · ${hz.name}`, color: hz.color } : null;
  return (
    <View style={styles.bar}>
      <MetricTile compact={compact} label="Potencia" value={s.powerW != null ? String(s.powerW) : dash} unit="W" color={colors.power} large badge={powerBadge} />
      <MetricTile compact={compact} label="Velocidad" value={msToKmh(s.speedMs).toFixed(1).replace('.', ',')} unit="km/h" large />
      <MetricTile compact={compact} label="Cadencia" value={s.cadenceRpm != null ? String(s.cadenceRpm) : dash} unit="rpm" />
      <MetricTile compact={compact} label="Pulso" value={s.heartRateBpm != null ? String(s.heartRateBpm) : dash} unit="ppm" color={colors.hr} badge={hrBadge} />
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
