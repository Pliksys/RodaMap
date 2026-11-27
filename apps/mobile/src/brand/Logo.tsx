import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

/**
 * Símbolo de MapRide: una ruta que dibuja una "M" con dos puertos y el
 * ciclista (punto amarillo) en la cima. Mismo diseño que
 * `assets/brand/mark.svg` (de ahí salen el icono y el splash).
 */
export function Logo({ size = 64, background = false }: { size?: number; background?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <LinearGradient id="mr-route" x1="0" y1="1" x2="1" y2="0">
          <Stop offset="0" stopColor="#ff7a1a" />
          <Stop offset="1" stopColor="#ffb224" />
        </LinearGradient>
        <LinearGradient id="mr-bg" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#6d28d9" />
          <Stop offset="0.55" stopColor="#2a1a5e" />
          <Stop offset="1" stopColor="#120f24" />
        </LinearGradient>
      </Defs>
      {background && <Rect width={100} height={100} rx={22} fill="url(#mr-bg)" />}
      <Path d="M24 81 H76" stroke="#8b5cf6" strokeWidth={3} strokeLinecap="round" strokeDasharray="2 6" fill="none" opacity={0.8} />
      <Path
        d="M20 70 L36 34 L50 55 L64 30 L80 70"
        stroke="url(#mr-route)"
        strokeWidth={10}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Circle cx={64} cy={30} r={7.5} fill="#ffd23f" stroke="#120f24" strokeWidth={3.5} />
    </Svg>
  );
}
