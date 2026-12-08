import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Ellipse, Line, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

/** Tamaño en pantalla; el dibujo está hecho en una caja de 64×78. */
const W = 60;
const H = 73;
/** Punto de apoyo de la rueda en el dibujo (fracción de la altura). */
const CONTACT_Y = 0.92;

const SKIN = '#e0ac69';
const SKIN_FAR = '#b98550';
const SHORTS = '#1b1730';

/**
 * Ciclista visto desde atrás (la cámara le sigue), apoyado sobre la ruta. Las
 * piernas pedalean al ritmo de la cadencia real; con cadencia 0 se queda quieto.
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

  // Vista trasera: cada pie sube y baja con la biela (y se abre un poco hacia fuera
  // al pasar por delante); la rodilla le acompaña con la mitad de recorrido.
  const leg = (side: -1 | 1, p: number) => {
    const lift = Math.sin(p); // 1 = pie abajo, -1 = arriba
    const hip = { x: 32 + side * 6, y: 45 };
    const knee = { x: 32 + side * 8.5, y: 53 + 3.5 * lift };
    const foot = { x: 32 + side * (6.5 + 0.8 * Math.cos(p)), y: 61 + 6 * lift };
    return { hip, knee, foot };
  };
  const L = leg(-1, phase);
  const R = leg(1, phase + Math.PI);
  // La pierna con el pie más alto queda por delante de la rueda.
  const legs = [L, R].sort((a, b) => b.foot.y - a.foot.y);

  return (
    <View pointerEvents="none" style={[styles.wrap, { left: x - W / 2, top: y - H * CONTACT_Y }]}>
      <Svg width={W} height={H} viewBox="0 0 64 78">
        <Defs>
          <RadialGradient id="sh" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#000" stopOpacity={0.4} />
            <Stop offset="1" stopColor="#000" stopOpacity={0} />
          </RadialGradient>
          <LinearGradient id="jer" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={color} />
            <Stop offset="0.55" stopColor={color} />
            <Stop offset="1" stopColor="#000" stopOpacity={0.3} />
          </LinearGradient>
        </Defs>
        {/* sombra en el suelo */}
        <Ellipse cx={32} cy={73} rx={18} ry={4.5} fill="url(#sh)" />
        {/* rueda delantera (asoma por arriba de la trasera) y manillar */}
        <Rect x={30.4} y={40} width={3.2} height={16} rx={1.6} fill="#2a2a33" />
        <Line x1={17} y1={25} x2={47} y2={25} stroke="#222" strokeWidth={2.6} strokeLinecap="round" />
        {/* brazos */}
        <Line x1={21} y1={25} x2={17.5} y2={26} stroke={SKIN} strokeWidth={4} strokeLinecap="round" />
        <Line x1={43} y1={25} x2={46.5} y2={26} stroke={SKIN} strokeWidth={4} strokeLinecap="round" />
        {/* pierna de detrás de la rueda */}
        <LegShape {...legs[0]} skin={SKIN_FAR} />
        {/* rueda trasera vista de canto, con el piloto rojo */}
        <Rect x={30} y={47} width={4} height={25} rx={2} fill="#15151b" stroke="#ffffff" strokeOpacity={0.5} strokeWidth={0.6} />
        <Rect x={30.9} y={49} width={2.2} height={5.5} rx={1} fill="#ff3b30" />
        {/* pierna de delante */}
        <LegShape {...legs[1]} skin={SKIN} />
        {/* culotte */}
        <Path d="M22 40 Q32 46 42 40 L41 47 Q32 50 23 47 Z" fill={SHORTS} />
        {/* espalda (maillot) con el sombreado lateral */}
        <Path d="M19 22 Q32 14 45 22 L42 41 Q32 45 22 41 Z" fill="url(#jer)" stroke="rgba(0,0,0,0.35)" strokeWidth={1} />
        <Path d="M26 24 L32 42 M38 24 L32 42" stroke="#ffffff" strokeOpacity={0.35} strokeWidth={1.4} />
        {/* casco */}
        <Ellipse cx={32} cy={15} rx={7.5} ry={8} fill="#f2f2f5" stroke="rgba(0,0,0,0.35)" strokeWidth={1} />
        <Path d="M26 13 Q32 9 38 13" stroke={color} strokeWidth={2.4} fill="none" />
        <Line x1={28} y1={18} x2={36} y2={18} stroke="#333" strokeWidth={1.2} />
      </Svg>
    </View>
  );
}

type P = { x: number; y: number };

function LegShape({ hip, knee, foot, skin }: { hip: P; knee: P; foot: P; skin: string }) {
  return (
    <>
      <Line x1={hip.x} y1={hip.y} x2={knee.x} y2={knee.y} stroke={SHORTS} strokeWidth={6.5} strokeLinecap="round" />
      <Line x1={knee.x} y1={knee.y} x2={foot.x} y2={foot.y} stroke={skin} strokeWidth={4.6} strokeLinecap="round" />
      <Rect x={foot.x - 3.5} y={foot.y - 1} width={7} height={4} rx={1.5} fill="#111" />
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', width: W, height: H },
});
