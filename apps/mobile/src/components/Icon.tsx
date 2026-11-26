import Svg, { Circle, Path } from 'react-native-svg';

export type IconName = 'home' | 'route' | 'bolt' | 'user' | 'star' | 'starOutline' | 'search' | 'plus' | 'heart' | 'bike' | 'chevron';

/** Iconos propios (trazos tipo "outline", 24×24). */
export function Icon({ name, size = 24, color = '#fff' }: { name: IconName; size?: number; color?: string }) {
  const stroke = { stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'home' && <Path d="M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-6h4v6" {...stroke} />}
      {name === 'route' && (
        <>
          <Circle cx={6} cy={19} r={2} {...stroke} />
          <Circle cx={18} cy={5} r={2} {...stroke} />
          <Path d="M8 19h7.5a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7H16" {...stroke} />
        </>
      )}
      {name === 'bolt' && <Path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" {...stroke} />}
      {name === 'user' && (
        <>
          <Circle cx={12} cy={8} r={4} {...stroke} />
          <Path d="M4 21a8 8 0 0 1 16 0" {...stroke} />
        </>
      )}
      {(name === 'star' || name === 'starOutline') && (
        <Path
          d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"
          {...stroke}
          fill={name === 'star' ? color : 'none'}
        />
      )}
      {name === 'search' && (
        <>
          <Circle cx={11} cy={11} r={7} {...stroke} />
          <Path d="m20 20-3.5-3.5" {...stroke} />
        </>
      )}
      {name === 'plus' && <Path d="M12 5v14M5 12h14" {...stroke} />}
      {name === 'heart' && <Path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" {...stroke} />}
      {name === 'bike' && (
        <>
          <Circle cx={5.5} cy={16.5} r={3.5} {...stroke} />
          <Circle cx={18.5} cy={16.5} r={3.5} {...stroke} />
          <Path d="M5.5 16.5 9 9h6l3.5 7.5M9 9 12 16.5h-6.5M14 5h2.5L15 9" {...stroke} />
        </>
      )}
      {name === 'chevron' && <Path d="m9 6 6 6-6 6" {...stroke} />}
    </Svg>
  );
}
