import { memo, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';
import type { ProfilePoint } from '@mapride/core';
import { gradeColor } from './ElevationProfile';

/** Perfil pequeño coloreado por pendiente para tarjetas. */
export const MiniProfile = memo(function MiniProfile({ profile, height }: { profile: ProfilePoint[]; height: number }) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const polys = useMemo(() => {
    if (width === 0 || profile.length < 2) return [];
    const total = profile[profile.length - 1]!.d || 1;
    const minE = Math.min(...profile.map((p) => p.e));
    const range = Math.max(30, Math.max(...profile.map((p) => p.e)) - minE);
    const x = (d: number) => (d / total) * width;
    const y = (e: number) => height - 2 - ((e - minE) / range) * (height - 6);
    return profile.slice(1).map((b, i) => {
      const a = profile[i]!;
      const g = b.d > a.d ? (b.e - a.e) / (b.d - a.d) : 0;
      return {
        points: `${x(a.d)},${height} ${x(a.d)},${y(a.e)} ${x(b.d)},${y(b.e)} ${x(b.d)},${height}`,
        color: gradeColor(g),
      };
    });
  }, [profile, width, height]);
  return (
    <View style={{ height }} onLayout={onLayout}>
      {width > 0 && (
        <Svg width={width} height={height}>
          {polys.map((p, i) => (
            <Polygon key={i} points={p.points} fill={p.color} stroke={p.color} strokeWidth={0.5} />
          ))}
        </Svg>
      )}
    </View>
  );
});
