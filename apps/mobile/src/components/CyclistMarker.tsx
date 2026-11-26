import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Ellipse, Line, Path, Rect } from 'react-native-svg';

const W = 40;
const H = 56;

/**
 * Ciclista visto desde atrás (la cámara le sigue). Las piernas pedalean al
 * ritmo de la cadencia real; con cadencia 0 se queda quieto.
 */
export function CyclistMarker({ x, y, cadenceRpm, color }: { x: number; y: number; cadenceRpm: number | null; color: string }) {
  const [phase, setPhase] = useState(0);
  const cadRef = useRef(cadenceRpm ?? 0);
  cadRef.current = cadenceRpm ?? 0;

  useEffect(() => {
    let raf = 0;
    let last = Date.now();
    let acc = 0;
    let ph = 0;
    const loop = () => {
      const now = Date.now();
      const dt = (now - last) / 1000;
      last = now;
      ph = (ph + dt * (cadRef.current / 60) * 2 * Math.PI) % (2 * Math.PI);
      acc += dt;
      // ~20 fps es suficiente y ahorra batería.
      if (acc >= 0.05) {
        acc = 0;
        setPhase(ph);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Rodillas: suben y bajan en oposición; los pies siguen la biela.
  const knee = (p: number) => ({ x: 0, y: 33 + 5 * Math.sin(p) });
  const foot = (p: number) => ({ x: 4 * Math.cos(p), y: 44 + 4 * Math.sin(p) });
  const kL = knee(phase);
  const kR = knee(phase + Math.PI);
  const fL = foot(phase);
  const fR = foot(phase + Math.PI);
  const cx = W / 2;

  return (
    <View pointerEvents="none" style={[styles.wrap, { left: x - W / 2, top: y - H / 2 }]}>
      <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        {/* sombra */}
        <Ellipse cx={cx} cy={H - 3} rx={9} ry={2.5} fill="#000" opacity={0.35} />
        {/* rueda trasera */}
        <Rect x={cx - 2} y={36} width={4} height={18} rx={2} fill="#1b1b1f" stroke="#fff" strokeWidth={0.8} />
        {/* piernas (izquierda detrás, derecha delante) */}
        <Path d={`M${cx - 4},27 L${cx - 5 + kL.x},${kL.y} L${cx - 3 + fL.x},${fL.y}`} stroke="#2a2a33" strokeWidth={4.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        <Path d={`M${cx + 4},27 L${cx + 5 + kR.x},${kR.y} L${cx + 3 + fR.x},${fR.y}`} stroke="#33333d" strokeWidth={4.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        {/* culotte */}
        <Rect x={cx - 7} y={22} width={14} height={8} rx={3} fill="#1f1f27" />
        {/* torso (maillot) inclinado */}
        <Path d={`M${cx - 8},24 Q${cx},8 ${cx + 8},24 Z`} fill={color} stroke="#fff" strokeWidth={0.8} />
        {/* brazos hacia el manillar */}
        <Line x1={cx - 7} y1={16} x2={cx - 11} y2={22} stroke={color} strokeWidth={3} strokeLinecap="round" />
        <Line x1={cx + 7} y1={16} x2={cx + 11} y2={22} stroke={color} strokeWidth={3} strokeLinecap="round" />
        {/* casco */}
        <Circle cx={cx} cy={9} r={5.2} fill="#f4f2ff" stroke="#1b1b1f" strokeWidth={0.8} />
        <Path d={`M${cx - 5},9 Q${cx},4 ${cx + 5},9`} stroke={color} strokeWidth={1.6} fill="none" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', width: W, height: H },
});
