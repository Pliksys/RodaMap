import { memo, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Line, Polygon, Polyline, Rect } from 'react-native-svg';
import { powerZone, stepTargetW, type WorkoutStep } from '@mapride/core';

/** Colores por zona de potencia (1–7). */
export const ZONE_COLORS = ['#7a7f8c', '#7a7f8c', '#3b82f6', '#22c55e', '#facc15', '#f97316', '#ef4444', '#a21caf'];
const FREE_COLOR = '#4b5160';

export function zoneColor(ftpFraction: number | null): string {
  return ftpFraction == null ? FREE_COLOR : ZONE_COLORS[powerZone(ftpFraction)]!;
}

interface Props {
  steps: WorkoutStep[];
  ftpW: number;
  height: number;
  /** Segundos transcurridos (cursor de progreso). */
  elapsedS?: number;
  /** Potencia real (W) por segundo, para superponerla. */
  actualW?: readonly (number | null)[];
  /** Multiplicador de intensidad aplicado. */
  intensity?: number;
}

/**
 * Gráfica del entreno: bloques con altura según el objetivo (rampas como
 * trapecios) coloreados por zona, potencia real superpuesta y cursor.
 */
export const WorkoutChart = memo(function WorkoutChart({ steps, ftpW, height, elapsedS, actualW, intensity = 1 }: Props) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const total = steps.reduce((s, st) => s + st.durationS, 0) || 1;
  const maxW = Math.max(
    ftpW * 1.3,
    ...steps.map((s) => Math.max(stepTargetW(s, 0, ftpW, intensity) ?? 0, stepTargetW(s, s.durationS, ftpW, intensity) ?? 0)),
  ) * 1.05;
  const x = (t: number) => (t / total) * width;
  const y = (w: number) => height - (Math.min(w, maxW) / maxW) * height;

  const blocks = useMemo(() => {
    if (width === 0) return [];
    let t = 0;
    return steps.map((s) => {
      const a = stepTargetW(s, 0, ftpW, intensity);
      const b = stepTargetW(s, s.durationS, ftpW, intensity);
      const x0 = x(t);
      const x1 = x(t + s.durationS);
      t += s.durationS;
      const free = a == null || b == null;
      const ya = free ? y(ftpW * 0.5) : y(a);
      const yb = free ? y(ftpW * 0.5) : y(b);
      const mid = free ? null : (a + b) / 2 / ftpW;
      return { points: `${x0},${height} ${x0},${ya} ${x1},${yb} ${x1},${height}`, color: zoneColor(mid) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps, ftpW, width, height, intensity]);

  const actualPath = useMemo(() => {
    if (!actualW || width === 0 || actualW.length < 2) return null;
    const stride = Math.max(1, Math.floor(actualW.length / Math.max(50, width / 2)));
    const pts: string[] = [];
    for (let i = 0; i < actualW.length; i += stride) {
      const v = actualW[i];
      if (v != null) pts.push(`${x(i)},${y(v)}`);
    }
    return pts.join(' ');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actualW, actualW?.length, width, height, total]);

  return (
    <View style={{ height }} onLayout={onLayout}>
      {width > 0 && (
        <Svg width={width} height={height}>
          {blocks.map((b, i) => (
            <Polygon key={i} points={b.points} fill={b.color} fillOpacity={0.85} stroke="#0f1115" strokeWidth={0.5} />
          ))}
          <Line x1={0} x2={width} y1={y(ftpW)} y2={y(ftpW)} stroke="#ffffff" strokeOpacity={0.35} strokeDasharray="4 4" />
          {actualPath ? <Polyline points={actualPath} fill="none" stroke="#ffffff" strokeWidth={1.5} /> : null}
          {elapsedS != null && (
            <>
              <Rect x={0} y={0} width={x(Math.min(total, elapsedS))} height={height} fill="#000" fillOpacity={0.25} />
              <Line x1={x(Math.min(total, elapsedS))} x2={x(Math.min(total, elapsedS))} y1={0} y2={height} stroke="#fff" strokeWidth={2} />
            </>
          )}
        </Svg>
      )}
    </View>
  );
});
