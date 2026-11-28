import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatDistance, gradeColor, type ClimbStatus, type GhostGap } from '@mapride/core';
import { colors } from '../../theme';

const pct = (g: number) => `${(g * 100).toFixed(1).replace('.', ',')} %`;
const cat = (c: ClimbStatus['climb']['category']) => (c ? (c === 'HC' ? ' · HC' : ` · cat. ${c}`) : '');

/** Aviso de subida (próxima o en curso) y diferencia con el fantasma. */
export const RideHints = memo(function RideHints({
  climb,
  ghost,
  compact,
}: {
  climb: ClimbStatus | null;
  ghost: GhostGap | null;
  compact?: boolean;
}) {
  if (!climb && !ghost) return null;
  return (
    <View style={[styles.col, compact && { gap: 4 }]} pointerEvents="none">
      {climb?.kind === 'ahead' && (
        <View style={[styles.card, compact && styles.cardCompact, { borderLeftColor: gradeColor(climb.climb.avgGrade) }]}>
          <Text style={[styles.title, compact && { fontSize: 11 }]}>⛰️ Subida en {formatDistance(climb.inM, true)}</Text>
          {!compact && (
            <Text style={styles.sub}>
              {formatDistance(climb.climb.lengthM, true)} al {pct(climb.climb.avgGrade)} · +{Math.round(climb.climb.gainM)} m{cat(climb.climb.category)}
            </Text>
          )}
        </View>
      )}
      {climb?.kind === 'on' && (
        <View style={[styles.card, compact && styles.cardCompact, { borderLeftColor: gradeColor(climb.gradeNow) }]}>
          <Text style={[styles.title, compact && { fontSize: 11 }]}>
            ⛰️ Cima en {formatDistance(climb.remainingM, true)} · +{Math.round(climb.remainingGainM)} m
          </Text>
          {!compact && (
            <Text style={styles.sub}>
              Media {pct(climb.climb.avgGrade)} · máx. {pct(climb.climb.maxGrade)}
              {cat(climb.climb.category)}
            </Text>
          )}
          <View style={styles.track}>
            <View style={[styles.bar, { width: `${Math.round(climb.progress * 100)}%`, backgroundColor: gradeColor(climb.climb.avgGrade) }]} />
          </View>
        </View>
      )}
      {ghost && (
        <View style={[styles.card, compact && styles.cardCompact, styles.ghost]}>
          <Text style={[styles.title, compact && { fontSize: 11 }]}>
            👻{' '}
            {ghost.timeS == null ? (
              'Fantasma: ya llegó'
            ) : (
              <Text style={{ color: ghost.timeS > 0 ? colors.danger : colors.ok }}>
                {ghost.timeS > 0 ? '+' : '−'}
                {Math.abs(Math.round(ghost.timeS))} s
              </Text>
            )}
            {ghost.timeS != null && (
              <Text style={styles.sub}>
                {'  '}
                {Math.abs(ghost.aheadM) < 5
                  ? 'a la par'
                  : `${formatDistance(Math.abs(ghost.aheadM), true)} ${ghost.aheadM > 0 ? 'por delante' : 'por detrás'}`}
              </Text>
            )}
          </Text>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  col: { gap: 6, alignItems: 'flex-start' },
  card: {
    backgroundColor: colors.overlay,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderLeftWidth: 4,
    gap: 3,
    minWidth: 200,
  },
  cardCompact: { paddingHorizontal: 8, paddingVertical: 4, borderLeftWidth: 3, borderRadius: 9, minWidth: 0, backgroundColor: 'rgba(14, 11, 30, 0.62)' },
  ghost: { borderLeftColor: colors.violet },
  title: { color: colors.text, fontWeight: '800', fontSize: 14 },
  sub: { color: colors.textDim, fontWeight: '600', fontSize: 12 },
  track: { height: 5, borderRadius: 3, backgroundColor: colors.surfaceAlt, overflow: 'hidden', marginTop: 2 },
  bar: { height: 5, borderRadius: 3 },
});
