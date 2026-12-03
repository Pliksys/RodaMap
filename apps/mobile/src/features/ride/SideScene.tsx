import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View, useWindowDimensions } from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';

/**
 * Fondo de los entrenos sin ruta: paisaje de perfil que avanza a tu velocidad
 * (capas de montañas y árboles a distinta velocidad) con el ciclista de lado
 * pedaleando a tu cadencia. El cielo va del atardecer a la noche según lo que
 * llevas de entreno.
 */

interface Props {
  speedMs: number;
  cadenceRpm: number | null;
  /** 0–1: parte del entreno hecha (cambia el cielo). */
  progress: number;
  jerseyColor: string;
  /** Bloque duro (zona 5+): líneas de velocidad. */
  intense: boolean;
}

/** Píxeles por metro recorrido en la capa de la carretera. */
const PX_PER_M = 28;

type Rgb = [number, number, number];
const hex = (h: string): Rgb => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];
const mix = (a: string, b: string, t: number) => {
  const A = hex(a),
    B = hex(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i]! - v) * t)).join(',')})`;
};
// Cielo al empezar (atardecer) y al terminar (noche).
const SKY_START = ['#2a1a5e', '#8b4a9c', '#ff9a5a'];
const SKY_END = ['#0b0a1f', '#241a4a', '#4a2a5e'];

/** Silueta de montañas periódica (encaja al repetirse en `w`). */
function ridgePath(w: number, h: number, base: number, amp: number, seed: number): string {
  const ks = [1 + (seed % 2), 3 + (seed % 3), 7 + (seed % 4)];
  const ph = [seed * 1.7, seed * 2.3, seed * 0.9];
  let d = `M0 ${h} L0 ${base}`;
  for (let x = 0; x <= w; x += 8) {
    const t = (2 * Math.PI * x) / w;
    const v =
      0.55 * Math.sin(ks[0]! * t + ph[0]!) +
      0.3 * Math.sin(ks[1]! * t + ph[1]!) +
      0.15 * Math.sin(ks[2]! * t + ph[2]!);
    d += ` L${x} ${(base - amp * (0.5 + 0.5 * v)).toFixed(1)}`;
  }
  return `${d} L${w} ${h} Z`;
}

/** Una capa que se repite en horizontal y se desplaza con `offset`. */
function Layer({
  w,
  h,
  offset,
  children,
}: {
  w: number;
  h: number;
  offset: Animated.AnimatedInterpolation<number> | Animated.Value;
  children: React.ReactNode;
}) {
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { width: w * 2, transform: [{ translateX: offset }] }]}
      pointerEvents="none"
    >
      <View style={{ flexDirection: 'row' }}>
        <Svg width={w} height={h}>
          {children}
        </Svg>
        <Svg width={w} height={h}>
          {children}
        </Svg>
      </View>
    </Animated.View>
  );
}

export const SideScene = memo(function SideScene({
  speedMs,
  cadenceRpm,
  progress,
  jerseyColor,
  intense,
}: Props) {
  const { width: W, height: H } = useWindowDimensions();
  const roadY = Math.round(H * 0.62);
  const speedRef = useRef(speedMs);
  speedRef.current = speedMs;
  const cadRef = useRef(cadenceRpm ?? 0);
  cadRef.current = cadenceRpm ?? 0;

  // Desplazamiento de cada capa (px), en bucle.
  const far = useRef(new Animated.Value(0)).current;
  const mid = useRef(new Animated.Value(0)).current;
  const near = useRef(new Animated.Value(0)).current;
  const trees = useRef(new Animated.Value(0)).current;
  const road = useRef(new Animated.Value(0)).current;
  const [pose, setPose] = useState({ crank: 0, wheel: 0 });

  useEffect(() => {
    let raf = 0;
    let last = Date.now();
    let dist = 0;
    let crank = 0;
    let acc = 0;
    const loop = () => {
      const now = Date.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      dist += speedRef.current * dt;
      crank = (crank + dt * (cadRef.current / 60) * 2 * Math.PI) % (2 * Math.PI);
      const px = dist * PX_PER_M;
      far.setValue(-((px * 0.04) % W));
      mid.setValue(-((px * 0.1) % W));
      near.setValue(-((px * 0.22) % W));
      trees.setValue(-((px * 0.55) % W));
      road.setValue(-(px % W));
      acc += dt;
      if (acc >= 0.05) {
        // El ciclista se redibuja a ~20 fps (suficiente y ahorra batería).
        acc = 0;
        setPose({ crank, wheel: (dist / 0.34) % (2 * Math.PI) });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [W, far, mid, near, trees, road]);

  const p = Math.max(0, Math.min(1, progress));
  const sky = SKY_START.map((c, i) => mix(c, SKY_END[i]!, p));
  const ridges = useMemo(
    () => ({
      far: ridgePath(W, H, roadY - H * 0.3, H * 0.18, 3),
      mid: ridgePath(W, H, roadY - H * 0.18, H * 0.14, 5),
      near: ridgePath(W, H, roadY - H * 0.08, H * 0.1, 8),
    }),
    [W, H, roadY],
  );
  const treeXs = useMemo(() => {
    const n = Math.max(8, Math.round(W / 40));
    return Array.from({ length: n }, (_, i) => ({
      x: (i + 0.5) * (W / n) + ((i * 37) % 11) - 5,
      s: 0.8 + ((i * 53) % 5) * 0.1,
    }));
  }, [W]);
  const dashes = useMemo(
    () => Array.from({ length: Math.ceil(W / 52) }, (_, i) => i * 52 + 10),
    [W],
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {/* cielo y sol (se pone según avanza el entreno) */}
      <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={sky[0]} />
            <Stop offset="0.55" stopColor={sky[1]} />
            <Stop offset="1" stopColor={sky[2]} />
          </LinearGradient>
          <RadialGradient id="sun">
            <Stop offset="0" stopColor="#ffe2b0" />
            <Stop offset="1" stopColor="#ffb070" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={W} height={H} fill="url(#sky)" />
        <Circle
          cx={W * 0.75}
          cy={H * (0.22 + 0.28 * p)}
          r={H * 0.15}
          fill="url(#sun)"
          opacity={1 - 0.6 * p}
        />
        <Circle
          cx={W * 0.75}
          cy={H * (0.22 + 0.28 * p)}
          r={H * 0.06}
          fill="#ffd9a0"
          opacity={1 - 0.7 * p}
        />
      </Svg>
      <Layer w={W} h={H} offset={far}>
        <Path d={ridges.far} fill={mix('#5b3a86', '#2a2050', p)} />
      </Layer>
      <Layer w={W} h={H} offset={mid}>
        <Path d={ridges.mid} fill={mix('#432c6e', '#1f1840', p)} />
      </Layer>
      <Layer w={W} h={H} offset={near}>
        <Path d={ridges.near} fill={mix('#2e2150', '#161230', p)} />
      </Layer>
      <Layer w={W} h={H} offset={trees}>
        {treeXs.map((t, i) => (
          <G key={i} transform={`translate(${t.x} ${roadY + 2}) scale(${t.s})`} fill="#1d1838">
            <Rect x={-1.5} y={-14} width={3} height={14} />
            <Path d="M0 -46 L11 -14 L-11 -14 Z" />
            <Path d="M0 -40 L13 -12 L-13 -12 Z" />
          </G>
        ))}
      </Layer>
      {/* carretera y suelo */}
      <Svg width={W} height={H} style={StyleSheet.absoluteFill}>
        <Rect x={0} y={roadY} width={W} height={H - roadY} fill="#15122a" />
        <Rect x={0} y={roadY} width={W} height={20} fill="#2c2742" />
        <Rect x={0} y={roadY} width={W} height={1.5} fill="#ffffff" opacity={0.25} />
      </Svg>
      <Layer w={W} h={H} offset={road}>
        {dashes.map((x) => (
          <Rect
            key={x}
            x={x}
            y={roadY + 9}
            width={24}
            height={2}
            rx={1}
            fill="#ffd23f"
            opacity={0.7}
          />
        ))}
      </Layer>
      <Cyclist
        x={W * 0.4}
        y={roadY + 12}
        crank={pose.crank}
        wheel={pose.wheel}
        color={jerseyColor}
        speedLines={intense && speedMs > 1}
      />
    </View>
  );
});

/** Ciclista de perfil; piernas por cinemática inversa sobre la biela. */
function Cyclist({
  x,
  y,
  crank,
  wheel,
  color,
  speedLines,
}: {
  x: number;
  y: number;
  crank: number;
  wheel: number;
  color: string;
  speedLines: boolean;
}) {
  const S = 1.25;
  const bb = { x: -4, y: 14 }; // eje de pedalier
  const hip = { x: -7, y: -8 };
  const L1 = 14.5,
    L2 = 14.5,
    R = 5;
  const leg = (a: number) => {
    const f = { x: bb.x + R * Math.cos(a), y: bb.y + R * Math.sin(a) };
    const dx = f.x - hip.x,
      dy = f.y - hip.y;
    const d = Math.min(L1 + L2 - 0.01, Math.hypot(dx, dy));
    const a1 = Math.atan2(dy, dx);
    const cosK = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d);
    const k = a1 - Math.acos(Math.max(-1, Math.min(1, cosK))); // rodilla hacia delante
    const knee = { x: hip.x + L1 * Math.cos(k), y: hip.y + L1 * Math.sin(k) };
    return { f, knee };
  };
  const far = leg(crank + Math.PI);
  const nearL = leg(crank);
  const spokes = (cx: number) =>
    [0, 1, 2].map((i) => {
      const a = wheel + (i * Math.PI) / 3;
      return (
        <Line
          key={i}
          x1={cx - 11 * Math.cos(a)}
          y1={14 - 11 * Math.sin(a)}
          x2={cx + 11 * Math.cos(a)}
          y2={14 + 11 * Math.sin(a)}
          stroke="#6b6785"
          strokeWidth={0.7}
        />
      );
    });
  return (
    // `y`: donde apoyan las ruedas. viewBox de 100×80 a 125×100 px; ruedas abajo en 32,5.
    <View
      style={{ position: 'absolute', left: x - 62.5, top: y - (32.5 + 42) * 1.25 }}
      pointerEvents="none"
    >
      <Svg width={125} height={100} viewBox="-50 -42 100 80">
        <G transform={`scale(${S})`}>
          {speedLines &&
            [0, 1, 2, 3].map((i) => (
              <Rect
                key={i}
                x={-38 - i * 4}
                y={-14 + i * 6}
                width={14 - i * 2}
                height={1.2}
                rx={0.6}
                fill="#fff"
                opacity={0.35 - i * 0.06}
              />
            ))}
          <Rect x={-34} y={25} width={68} height={2.5} rx={1.2} fill="#000" opacity={0.35} />
          {/* pierna de detrás (más oscura) */}
          <LegShape hip={hip} leg={far} shorts="#120f22" skin="#9c7448" width={4.4} />
          {/* ruedas */}
          <Circle cx={-20} cy={14} r={12} fill="none" stroke="#0b0918" strokeWidth={3} />
          <Circle cx={20} cy={14} r={12} fill="none" stroke="#0b0918" strokeWidth={3} />
          {spokes(-20)}
          {spokes(20)}
          {/* cuadro */}
          <Path
            d="M-20 14 L-4 14 L-8 -4 Z M-4 14 L14 -4 L-8 -4 M14 -4 L20 14 M14 -4 L15 -8 L21 -8 L22 -4"
            fill="none"
            stroke="#f4f2ff"
            strokeWidth={2.2}
            strokeLinejoin="round"
          />
          <Line
            x1={-11}
            y1={-6}
            x2={-4}
            y2={-6}
            stroke="#0b0918"
            strokeWidth={2.5}
            strokeLinecap="round"
          />
          {/* biela */}
          <Line
            x1={bb.x}
            y1={bb.y}
            x2={nearL.f.x}
            y2={nearL.f.y}
            stroke="#0b0918"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
          {/* pierna de delante */}
          <LegShape hip={hip} leg={nearL} shorts="#1b1730" skin="#e0ac69" width={5} />
          <Line
            x1={nearL.f.x - 1}
            y1={nearL.f.y}
            x2={nearL.f.x + 3.5}
            y2={nearL.f.y + 0.5}
            stroke="#f4f2ff"
            strokeWidth={2.6}
            strokeLinecap="round"
          />
          {/* torso, brazo, cabeza y casco */}
          <Path
            d="M-9 -9 Q2 -24 12 -19"
            stroke={color}
            strokeWidth={8}
            fill="none"
            strokeLinecap="round"
          />
          <Path
            d="M10 -19 L16 -12 L20 -8"
            stroke={color}
            strokeWidth={4}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Line
            x1={19}
            y1={-8}
            x2={21}
            y2={-7}
            stroke="#e0ac69"
            strokeWidth={3.5}
            strokeLinecap="round"
          />
          <Circle cx={15} cy={-23} r={4.5} fill="#e0ac69" />
          <Path d="M9 -24 Q14 -32 22 -25 Z" fill="#f4f2ff" />
          <Line
            x1={17}
            y1={-22}
            x2={20}
            y2={-21}
            stroke="#8b5cf6"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </G>
      </Svg>
    </View>
  );
}

/** Pierna: muslo (culote) y gemelo (piel) hasta el pedal. */
function LegShape({
  hip,
  leg,
  shorts,
  skin,
  width,
}: {
  hip: { x: number; y: number };
  leg: { knee: { x: number; y: number }; f: { x: number; y: number } };
  shorts: string;
  skin: string;
  width: number;
}) {
  return (
    <>
      <Line
        x1={leg.knee.x}
        y1={leg.knee.y}
        x2={leg.f.x}
        y2={leg.f.y}
        stroke={skin}
        strokeWidth={width * 0.8}
        strokeLinecap="round"
      />
      <Line
        x1={hip.x}
        y1={hip.y}
        x2={leg.knee.x}
        y2={leg.knee.y}
        stroke={shorts}
        strokeWidth={width * 1.15}
        strokeLinecap="round"
      />
    </>
  );
}
