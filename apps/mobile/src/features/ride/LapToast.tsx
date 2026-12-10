import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { formatDuration, msToKmh, type SplitInfo } from '@mapride/core';
import { colors } from '../../theme';

const SHOW_MS = 4500;
const comma = (v: number, d = 1) => v.toFixed(d).replace('.', ',');

/**
 * Aviso de vuelta terminada: sube desde abajo en el centro de la pantalla
 * sobre un halo oscuro difuminado (el mapa se sigue viendo detrás) y se
 * desvanece a los pocos segundos. No captura toques.
 */
export const LapToast = memo(function LapToast({ split, compact }: { split: SplitInfo | null; compact?: boolean }) {
  // La vuelta que ya estaba al abrir (p. ej. al continuar una ruta) no se anuncia.
  const seen = useRef(split?.index ?? 0);
  const prev = useRef<SplitInfo | null>(null);
  const [shown, setShown] = useState<{ split: SplitInfo; deltaS: number | null } | null>(null);
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!split || split.index <= seen.current) return;
    seen.current = split.index;
    // Comparación con la vuelta anterior si miden lo mismo (vuelta automática).
    const p = prev.current;
    const deltaS = p && Math.abs(p.distanceM - split.distanceM) < split.distanceM * 0.01 ? split.timeS - p.timeS : null;
    prev.current = split;
    setShown({ split, deltaS });
    anim.stopAnimation();
    anim.setValue(0);
    Animated.sequence([
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 8, tension: 60 }),
      Animated.delay(SHOW_MS),
      Animated.timing(anim, { toValue: 2, duration: 700, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished) setShown(null);
    });
  }, [split, anim]);

  if (!shown) return null;
  const { split: s, deltaS } = shown;
  const w = compact ? 300 : 400;
  const h = compact ? 190 : 250;
  const style = {
    opacity: anim.interpolate({ inputRange: [0, 0.6, 1, 2], outputRange: [0, 1, 1, 0] }),
    transform: [
      { translateY: anim.interpolate({ inputRange: [0, 1, 2], outputRange: [90, 0, -24] }) },
      { scale: anim.interpolate({ inputRange: [0, 1, 2], outputRange: [0.92, 1, 1.04] }) },
    ],
  };
  const faster = deltaS != null && deltaS < 0;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={styles.center}>
        <Animated.View style={[{ width: w, height: h, alignItems: 'center', justifyContent: 'center' }, style]}>
          <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
            <Defs>
              <RadialGradient id="lapHalo" cx="50%" cy="50%" rx="50%" ry="50%">
                <Stop offset="0" stopColor="#0c0a1e" stopOpacity={0.72} />
                <Stop offset="0.55" stopColor="#0c0a1e" stopOpacity={0.45} />
                <Stop offset="1" stopColor="#0c0a1e" stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} fill="url(#lapHalo)" />
          </Svg>
          <Text style={[styles.label, compact && { fontSize: 12 }]}>VUELTA {s.index}</Text>
          <Text style={[styles.time, compact && { fontSize: 50 }]}>{formatDuration(s.timeS)}</Text>
          <View style={styles.rule} />
          <Text style={[styles.detail, compact && { fontSize: 13 }]}>
            {comma(s.distanceM / 1000, 2)} km · {Math.round(s.avgPowerW)} W · {comma(msToKmh(s.avgSpeedMs))} km/h
          </Text>
          {deltaS != null && Math.abs(deltaS) >= 1 ? (
            <Text style={[styles.delta, { color: faster ? colors.ok : colors.hr }, compact && { fontSize: 13 }]}>
              {faster ? '−' : '+'}
              {formatDuration(Math.abs(deltaS))} vs. vuelta {s.index - 1}
            </Text>
          ) : null}
        </Animated.View>
      </View>
    </View>
  );
});

const shadow = { textShadowColor: 'rgba(0,0,0,0.75)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 8 };

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.accent, fontSize: 15, fontWeight: '900', letterSpacing: 6, ...shadow },
  time: {
    color: colors.text,
    fontSize: 68,
    fontWeight: '900',
    fontStyle: 'italic',
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
    marginVertical: -2,
    ...shadow,
  },
  rule: { width: 64, height: 3, borderRadius: 2, backgroundColor: colors.accent, opacity: 0.9, marginVertical: 6 },
  detail: { color: 'rgba(244,242,255,0.88)', fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'], ...shadow },
  delta: { fontSize: 15, fontWeight: '800', marginTop: 4, fontVariant: ['tabular-nums'], ...shadow },
});
