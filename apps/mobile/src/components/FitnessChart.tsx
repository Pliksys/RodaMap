import { memo, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Polyline, Rect } from 'react-native-svg';
import type { FitnessDay } from '@mapride/core';

export const FITNESS_COLORS = { ctl: '#60a5fa', atl: '#f472b6', tsbUp: '#34d399', tsbDown: '#fb923c' };

/** Curva de forma: CTL (azul) y ATL (rosa) en líneas; TSB en barras alrededor del cero. */
export const FitnessChart = memo(function FitnessChart({ series, height }: { series: FitnessDay[]; height: number }) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const g = useMemo(() => {
    if (width === 0 || series.length < 2) return null;
    const maxLoad = Math.max(30, ...series.map((d) => Math.max(d.ctl, d.atl)));
    const maxTsb = Math.max(15, ...series.map((d) => Math.abs(d.tsb)));
    const topH = height * 0.65;
    const zeroY = topH + (height - topH) / 2;
    const x = (i: number) => (i / (series.length - 1)) * width;
    const yLoad = (v: number) => topH - (v / maxLoad) * (topH - 4);
    const line = (k: 'ctl' | 'atl') => series.map((d, i) => `${x(i)},${yLoad(d[k])}`).join(' ');
    const barW = Math.max(1, width / series.length - 1);
    const bars = series.map((d, i) => {
      const h = (Math.abs(d.tsb) / maxTsb) * ((height - topH) / 2 - 2);
      return { x: x(i) - barW / 2, y: d.tsb >= 0 ? zeroY - h : zeroY, h, up: d.tsb >= 0 };
    });
    return { ctl: line('ctl'), atl: line('atl'), bars, zeroY, barW };
  }, [series, width, height]);
  return (
    <View style={{ height }} onLayout={onLayout}>
      {g && (
        <Svg width={width} height={height}>
          {g.bars.map((b, i) => (
            <Rect key={i} x={b.x} y={b.y} width={g.barW} height={b.h} fill={b.up ? FITNESS_COLORS.tsbUp : FITNESS_COLORS.tsbDown} opacity={0.8} />
          ))}
          <Line x1={0} x2={width} y1={g.zeroY} y2={g.zeroY} stroke="#ffffff" strokeOpacity={0.25} />
          <Polyline points={g.atl} fill="none" stroke={FITNESS_COLORS.atl} strokeWidth={1.5} />
          <Polyline points={g.ctl} fill="none" stroke={FITNESS_COLORS.ctl} strokeWidth={2.5} />
        </Svg>
      )}
    </View>
  );
});
