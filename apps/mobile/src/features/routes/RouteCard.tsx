import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatDistance, formatDuration } from '@mapride/core';
import { Icon } from '../../components/Icon';
import { MiniProfile } from '../../components/MiniProfile';
import { CATEGORY_LABELS, type RouteSummary } from '../../db/routes';
import { colors } from '../../theme';

interface Props {
  route: RouteSummary;
  estimateS: number | null;
  onPress(): void;
  onToggleFavorite?(): void;
  width?: number;
}

export const RouteCard = memo(function RouteCard({ route, estimateS, onPress, onToggleFavorite, width }: Props) {
  return (
    <Pressable style={({ pressed }) => [styles.card, width ? { width } : { flex: 1 }, pressed && { opacity: 0.75 }]} onPress={onPress}>
      <View style={styles.profile}>
        <MiniProfile profile={route.profile} height={64} />
      </View>
      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={styles.category} numberOfLines={1}>
            {CATEGORY_LABELS[route.category]}
          </Text>
          {onToggleFavorite && (
            <Pressable hitSlop={10} onPress={onToggleFavorite}>
              <Icon name={route.favorite ? 'star' : 'starOutline'} size={20} color={route.favorite ? colors.power : colors.textDim} />
            </Pressable>
          )}
        </View>
        <Text style={styles.title} numberOfLines={1}>
          {route.name}
        </Text>
        {route.region ? (
          <Text style={styles.region} numberOfLines={1}>
            {route.region}
          </Text>
        ) : null}
        <View style={styles.stats}>
          <Stat value={formatDistance(route.distanceM)} />
          <Stat value={`+${Math.round(route.ascentM)} m`} />
          <Stat value={`máx ${Math.round(route.maxGrade * 100)} %`} />
          {estimateS != null && <Stat value={`≈ ${formatDuration(estimateS)}`} dim />}
        </View>
      </View>
    </Pressable>
  );
});

function Stat({ value, dim }: { value: string; dim?: boolean }) {
  return <Text style={[styles.stat, dim && { color: colors.textDim }]}>{value}</Text>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  profile: { backgroundColor: colors.surfaceAlt, paddingTop: 8 },
  body: { padding: 12, gap: 2 },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  category: { color: colors.accent, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', flex: 1 },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  region: { color: colors.textDim, fontSize: 12 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 2, marginTop: 6 },
  stat: { color: colors.text, fontWeight: '600', fontSize: 13 },
});
