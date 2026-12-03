import { memo, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Polygon, Polyline, Rect } from 'react-native-svg';
import { powerZone, stepTargetW, type WorkoutStep } from '@mapride/core';
import { colors } from '../theme';

/** Colores por zona de potencia (1–7). */
export const ZONE_COLORS = [
  '#7a7f8c',
  '#7a7f8c',
  '#3b82f6',
  '#22c55e',
  '#facc15',
  '#f97316',
  '#ef4444',
  '#a21caf',
];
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
  /**
   * Cambia cuando hay datos nuevos en `actualW` (el array se rellena sin crear
   * uno nuevo); normalmente el segundo actual.
   */
  version?: number;
  /**
   * Estilo del panel al rodar: lo ya hecho atenuado (sin sombra encima) y tu
   * potencia en rojo donde te pasas del objetivo y en azul donde te quedas corto.
   */
  deviation?: boolean;
}

/** Desvío respecto al objetivo a partir del cual se marca (fracción). */
export const DEVIATION_MARK = 0.08;
const OVER_COLOR = '#ff4d4d';
const UNDER_COLOR = '#60a5fa';

/**
 * Gráfica del entreno: bloques con altura según el objetivo (rampas como
 * trapecios) coloreados por zona, potencia real superpuesta y cursor.
 */
export const WorkoutChart = memo(function WorkoutChart({
  steps,
  ftpW,
  height,
  elapsedS,
  actualW,
  intensity = 1,
  version,
  deviation = false,
}: Props) {
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const total = steps.reduce((s, st) => s + st.durationS, 0) || 1;
  const maxW =
    Math.max(
      ftpW * 1.3,
      ...steps.map((s) =>
        Math.max(
          stepTargetW(s, 0, ftpW, intensity) ?? 0,
          stepTargetW(s, s.durationS, ftpW, intensity) ?? 0,
        ),
      ),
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
      return {
        points: `${x0},${height} ${x0},${ya} ${x1},${yb} ${x1},${height}`,
        color: zoneColor(mid),
        endS: t,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps, ftpW, width, height, intensity]);

  // Objetivo (W) en el segundo t del entreno (null en pasos libres).
  const targetAt = (t: number): number | null => {
    let acc = 0;
    for (const st of steps) {
      if (t < acc + st.durationS) return stepTargetW(st, t - acc, ftpW, intensity);
      acc += st.durationS;
    }
    return null;
  };

  // Tu potencia real, sólo hasta donde vas (media de cada tramo de unos 2 px).
  // Con `deviation`, partida en tramos de color según el desvío del objetivo.
  const actualRuns = useMemo(() => {
    if (!actualW || width === 0 || actualW.length < 2) return [];
    const until = Math.min(actualW.length, Math.ceil(elapsedS ?? actualW.length));
    const stride = Math.max(1, Math.floor(total / Math.max(50, width / 2)));
    const runs: { color: string; pts: string[] }[] = [];
    let prev: string | null = null;
    for (let i = 0; i < until; i += stride) {
      let sum = 0,
        n = 0;
      for (let k = i; k < Math.min(until, i + stride); k++) {
        const v = actualW[k];
        if (v != null) {
          sum += v;
          n++;
        }
      }
      if (n === 0) continue;
      const w = sum / n;
      const pt = `${x(i + stride / 2)},${y(w)}`;
      let color = '#ffffff';
      if (deviation) {
        const tg = targetAt(i + stride / 2);
        const d = tg ? (w - tg) / tg : 0;
        color = d > DEVIATION_MARK ? OVER_COLOR : d < -DEVIATION_MARK ? UNDER_COLOR : '#ffffff';
      }
      const last = runs[runs.length - 1];
      if (last && last.color === color) last.pts.push(pt);
      else runs.push({ color, pts: prev ? [prev, pt] : [pt] });
      prev = pt;
    }
    return runs
      .filter((r) => r.pts.length >= 2)
      .map((r) => ({ color: r.color, points: r.pts.join(' ') }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actualW, version, width, height, total, deviation, steps, ftpW, intensity]);

  // Objetivo en el instante actual (para colocar la flecha encima del bloque).
  const cursor = useMemo(() => {
    if (elapsedS == null || width === 0) return null;
    let t = 0;
    for (const st of steps) {
      if (elapsedS < t + st.durationS || st === steps[steps.length - 1]) {
        const w = stepTargetW(st, Math.min(st.durationS, elapsedS - t), ftpW, intensity);
        return { cx: x(Math.min(total, elapsedS)), targetY: y(w ?? ftpW * 0.5) };
      }
      t += st.durationS;
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsedS, steps, ftpW, intensity, width, height, total]);
  const lastActual = (() => {
    if (!actualW || elapsedS == null) return null;
    for (
      let k = Math.min(actualW.length - 1, Math.floor(elapsedS));
      k >= Math.max(0, Math.floor(elapsedS) - 3);
      k--
    ) {
      const v = actualW[k];
      if (v != null) return v;
    }
    return null;
  })();

  return (
    <View style={{ height }} onLayout={onLayout}>
      {width > 0 && (
        <Svg width={width} height={height}>
          {blocks.map((b, i) => (
            <Polygon
              key={i}
              points={b.points}
              fill={b.color}
              fillOpacity={deviation ? (elapsedS != null && b.endS <= elapsedS ? 0.3 : 0.8) : 0.85}
              stroke="#0f1115"
              strokeWidth={0.5}
            />
          ))}
          <Line
            x1={0}
            x2={width}
            y1={y(ftpW)}
            y2={y(ftpW)}
            stroke="#ffffff"
            strokeOpacity={0.35}
            strokeDasharray="4 4"
          />
          {elapsedS != null && !deviation && (
            <Rect
              x={0}
              y={0}
              width={x(Math.min(total, elapsedS))}
              height={height}
              fill="#000"
              fillOpacity={0.22}
            />
          )}
          {actualRuns.map((r, i) => (
            <Polyline
              key={`s${i}`}
              points={r.points}
              fill="none"
              stroke="#0d0b1c"
              strokeOpacity={0.5}
              strokeWidth={4}
              strokeLinejoin="round"
            />
          ))}
          {actualRuns.map((r, i) => (
            <Polyline
              key={`a${i}`}
              points={r.points}
              fill="none"
              stroke={r.color}
              strokeWidth={r.color === '#ffffff' ? 1.8 : 2.6}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {cursor && (
            <>
              <Line
                x1={cursor.cx}
                x2={cursor.cx}
                y1={0}
                y2={height}
                stroke="#fff"
                strokeOpacity={0.6}
                strokeWidth={1.5}
              />
              {/* flecha: dónde vas, apuntando al objetivo de ahora */}
              <Polygon
                points={`${cursor.cx - 7},${Math.max(0, cursor.targetY - 13)} ${cursor.cx + 7},${Math.max(0, cursor.targetY - 13)} ${cursor.cx},${Math.max(9, cursor.targetY - 2)}`}
                fill={colors.accent}
                stroke="#ffffff"
                strokeWidth={1.5}
              />
              {lastActual != null && (
                <Circle
                  cx={cursor.cx}
                  cy={y(lastActual)}
                  r={4}
                  fill="#ffffff"
                  stroke="#0d0b1c"
                  strokeWidth={1.5}
                />
              )}
            </>
          )}
        </Svg>
      )}
    </View>
  );
});
