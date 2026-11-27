import { memo, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';
import { elevationProfile, type ProcessedRoute } from '@mapride/core';
import { colors } from '../theme';

/** Color por pendiente (fracción). */
export function gradeColor(grade: number): string {
  if (grade < -0.02) return '#5b8def';
  if (grade < 0.03) return '#3dd68c';
  if (grade < 0.06) return '#f5d90a';
  if (grade < 0.09) return '#ff9f1a';
  if (grade < 0.12) return '#e5484d';
  return '#8e1c3b';
}

interface Props {
  route: ProcessedRoute;
  /** Distancia actual (m); si se omite no se dibuja posición. */
  distanceM?: number;
  height: number;
  showLabels?: boolean;
  /** Posición del fantasma (m), si lo hay. */
  ghostM?: number | null;
}

const PAD_TOP = 8;
const PAD_BOTTOM = 4;

/** Perfil de altimetría coloreado por pendiente con la posición actual. */
export const ElevationProfile = memo(function ElevationProfile({
  route,
  distanceM,
  height,
  showLabels = true,
  ghostM,
}: Props) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);

  const profile = useMemo(() => elevationProfile(route, 400), [route]);
  const minE = route.minEleM;
  const range = Math.max(20, route.maxEleM - minE);
  const total = route.totalDistanceM;
  const plotH = height - PAD_TOP - PAD_BOTTOM;

  const x = (d: number) => (d / total) * width;
  const y = (e: number) => PAD_TOP + plotH - ((e - minE) / range) * plotH;

  // Polígonos por tramo coloreados según la pendiente. Sólo dependen del ancho.
  const segments = useMemo(() => {
    if (width === 0) return [];
    const base = height - PAD_BOTTOM;
    const out: { points: string; color: string; endD: number }[] = [];
    for (let i = 0; i < profile.length - 1; i++) {
      const a = profile[i]!;
      const b = profile[i + 1]!;
      const g = b.d > a.d ? (b.e - a.e) / (b.d - a.d) : 0;
      out.push({
        points: `${x(a.d)},${base} ${x(a.d)},${y(a.e)} ${x(b.d)},${y(b.e)} ${x(b.d)},${base}`,
        color: gradeColor(g),
        endD: b.d,
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, width, height]);

  const pos =
    distanceM !== undefined && width > 0
      ? { cx: x(Math.min(total, distanceM)), cy: y(interpEle(profile, distanceM)) }
      : null;

  return (
    <View style={{ height }} onLayout={onLayout}>
      {width > 0 && (
        <Svg width={width} height={height}>
          {segments.map((s, i) => {
            // lo ya recorrido, atenuado
            const done = distanceM !== undefined && s.endD <= distanceM;
            return <Polygon key={i} points={s.points} fill={s.color} fillOpacity={done ? 0.3 : 0.9} stroke={s.color} strokeOpacity={done ? 0.3 : 1} strokeWidth={0.5} />;
          })}
          {ghostM != null && width > 0 && (
            <Circle cx={x(Math.min(total, ghostM))} cy={y(interpEle(profile, ghostM))} r={5} fill={colors.violet} stroke="#ffffff" strokeWidth={1.5} />
          )}
          {pos && (
            <>
              <Line x1={pos.cx} x2={pos.cx} y1={0} y2={height} stroke="#ffffff" strokeWidth={2} />
              <Circle cx={pos.cx} cy={pos.cy} r={6} fill={colors.accent} stroke="#ffffff" strokeWidth={2} />
            </>
          )}
        </Svg>
      )}
      {showLabels && (
        <>
          <Text style={[styles.label, { top: 0 }]}>{Math.round(route.maxEleM)} m</Text>
          <Text style={[styles.label, { bottom: PAD_BOTTOM }]}>{Math.round(route.minEleM)} m</Text>
        </>
      )}
    </View>
  );
});

function interpEle(profile: { d: number; e: number }[], d: number): number {
  if (d <= profile[0]!.d) return profile[0]!.e;
  for (let i = 1; i < profile.length; i++) {
    const b = profile[i]!;
    if (d <= b.d) {
      const a = profile[i - 1]!;
      return a.e + ((b.e - a.e) * (d - a.d)) / Math.max(1e-9, b.d - a.d);
    }
  }
  return profile[profile.length - 1]!.e;
}

const styles = StyleSheet.create({
  label: {
    position: 'absolute',
    left: 4,
    color: colors.text,
    fontSize: 11,
    fontWeight: '600',
    textShadowColor: '#000',
    textShadowRadius: 3,
  },
});
