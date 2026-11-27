import Svg, { Circle, ClipPath, Defs, Ellipse, G, Path, Rect } from 'react-native-svg';
import type { AvatarConfig } from '../state/settings';

/** Oscurece un color #rrggbb (para sombras de la piel y del casco). */
function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`;
}

/** Avatar del ciclista: busto con casco, gafas, barba y maillot personalizables. */
export function Avatar({ config, jersey, size = 56 }: { config: AvatarConfig; jersey: string; size?: number }) {
  const c = config;
  const skinShadow = shade(c.skin, 0.82);
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Defs>
        <ClipPath id="av-clip">
          <Circle cx={50} cy={50} r={50} />
        </ClipPath>
      </Defs>
      <G clipPath="url(#av-clip)">
        <Rect width={100} height={100} fill={c.background} />
        {/* Maillot */}
        <Path d="M10 104 C12 80 30 71 50 71 C70 71 88 80 90 104 Z" fill={jersey} />
        <Path d="M22 90 C30 84 40 82 50 82 C60 82 70 84 78 90" stroke="#ffffff" strokeOpacity={0.35} strokeWidth={4} fill="none" />
        {/* Cuello */}
        <Path d="M42 58 H58 V73 C55 76 45 76 42 73 Z" fill={skinShadow} />
        <Path d="M40 71 L50 79 L60 71" stroke={shade(jersey, 0.7)} strokeWidth={3} fill="none" strokeLinejoin="round" />
        {/* Cabeza */}
        <Ellipse cx={50} cy={47} rx={17} ry={19.5} fill={c.skin} />
        <Ellipse cx={33.5} cy={49} rx={3} ry={4.5} fill={skinShadow} />
        <Ellipse cx={66.5} cy={49} rx={3} ry={4.5} fill={skinShadow} />
        {/* Barba */}
        {c.beard === 'short' && <Path d="M35 52 C36 64 43 67 50 67 C57 67 64 64 65 52 C62 60 56 62 50 62 C44 62 38 60 35 52 Z" fill={c.hair} opacity={0.85} />}
        {c.beard === 'full' && <Path d="M33 46 C33 66 42 70 50 70 C58 70 67 66 67 46 C64 58 58 61 50 61 C42 61 36 58 33 46 Z" fill={c.hair} />}
        {/* Boca */}
        <Path d="M45 58 C48 60.5 52 60.5 55 58" stroke={shade(c.skin, 0.55)} strokeWidth={1.8} strokeLinecap="round" fill="none" />
        {/* Gafas */}
        {c.glasses === 'sport' && (
          <>
            <Path d="M31 44 C40 40.5 60 40.5 69 44 L67.5 50.5 C61 53.5 55 52 50 49 C45 52 39 53.5 32.5 50.5 Z" fill={c.lens} />
            <Path d="M35 44 C42 42.5 47 42.5 49 43.5" stroke="#ffffff" strokeOpacity={0.5} strokeWidth={1.5} strokeLinecap="round" fill="none" />
          </>
        )}
        {c.glasses === 'round' && (
          <>
            <Circle cx={42.5} cy={47} r={5.5} fill={c.lens} fillOpacity={0.55} stroke="#1a1530" strokeWidth={1.8} />
            <Circle cx={57.5} cy={47} r={5.5} fill={c.lens} fillOpacity={0.55} stroke="#1a1530" strokeWidth={1.8} />
            <Path d="M48 46.5 H52" stroke="#1a1530" strokeWidth={1.8} />
          </>
        )}
        {c.glasses === 'none' && (
          <>
            <Circle cx={43} cy={47} r={1.8} fill="#1a1530" />
            <Circle cx={57} cy={47} r={1.8} fill="#1a1530" />
          </>
        )}
        {/* Casco */}
        <Path d="M29 42 C28 24 39 15 51 15 C64 15 73 25 71.5 41 C64 35 37 35 29 42 Z" fill={c.helmet} />
        <Path d="M29 42 C37 35 64 35 71.5 41" stroke={shade(c.helmet, 0.7)} strokeWidth={2.5} fill="none" />
        <Path d="M42 18 C40 24 39.5 30 40 36 M51 16 V35.5 M60 18 C62 24 62.5 30 62 36" stroke={shade(c.helmet, 0.6)} strokeWidth={2.2} strokeLinecap="round" fill="none" />
        {/* Correa */}
        <Path d="M31.5 44 C33 54 38 62 44 66 M68.5 44 C67 54 62 62 56 66" stroke="#1a1530" strokeOpacity={0.6} strokeWidth={1.5} fill="none" />
      </G>
    </Svg>
  );
}
