import Svg, { Circle, Path } from 'react-native-svg';

export type IconName =
  | 'home'
  | 'route'
  | 'bolt'
  | 'user'
  | 'star'
  | 'starOutline'
  | 'search'
  | 'plus'
  | 'heart'
  | 'bike'
  | 'chevron'
  | 'trophy'
  | 'medal'
  | 'mountain'
  | 'road'
  | 'clock'
  | 'calendar'
  | 'flag'
  | 'sunrise'
  | 'moon'
  | 'flame'
  | 'gauge'
  | 'palette'
  | 'gear'
  | 'list'
  | 'bluetooth'
  | 'info'
  | 'close'
  | 'lock';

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
      {name === 'trophy' && <Path d="M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H4.5a3 3 0 0 0 3.6 4M16 6h3.5a3 3 0 0 1-3.6 4M12 13v4M8.5 20h7M10 17h4v3h-4z" {...stroke} />}
      {name === 'medal' && (
        <>
          <Circle cx={12} cy={15} r={5} {...stroke} />
          <Path d="M9 10.5 6 3h4l2 4 2-4h4l-3 7.5M12 13l.8 1.6 1.7.2-1.2 1.2.3 1.7-1.6-.8-1.6.8.3-1.7-1.2-1.2 1.7-.2z" {...stroke} />
        </>
      )}
      {name === 'mountain' && <Path d="M2.5 19.5 9 8l4 7 2.5-4 6 8.5zM7.3 11l1.7 1.5 1.5-1.2" {...stroke} />}
      {name === 'road' && <Path d="M8 3 4 21M16 3l4 18M12 4v2.5M12 10v3M12 17v3" {...stroke} />}
      {name === 'clock' && (
        <>
          <Circle cx={12} cy={12} r={8.5} {...stroke} />
          <Path d="M12 7.5V12l3 2" {...stroke} />
        </>
      )}
      {name === 'calendar' && <Path d="M4.5 6.5h15v13h-15zM4.5 10.5h15M8.5 4v4M15.5 4v4M8 14h2M14 14h2M8 17h2" {...stroke} />}
      {name === 'flag' && <Path d="M5 21V4M5 4h12l-2.5 4L17 12H5M9 4v8M13 4v8M5 8h12" {...stroke} />}
      {name === 'sunrise' && <Path d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 4v4M4.6 10.6l1.8 1.3M19.4 10.6l-1.8 1.3M8 21h8" {...stroke} />}
      {name === 'moon' && <Path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" {...stroke} />}
      {name === 'flame' && <Path d="M12 21a6 6 0 0 0 6-6c0-4-3-6-4-10-2 2-3 4-3 6-1-1-1.5-2-1.5-3C7 10 6 12.5 6 15a6 6 0 0 0 6 6z" {...stroke} />}
      {name === 'gauge' && <Path d="M4 16a8 8 0 1 1 16 0M12 16l4-5M4 16h2M18 16h2M12 8v2" {...stroke} />}
      {name === 'palette' && (
        <>
          <Path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.2 0 1.8-.8 1.5-1.8-.4-1.2.3-2.2 1.6-2.2H17a3.5 3.5 0 0 0 3.5-3.5c0-5-3.8-9.5-8.5-9.5z" {...stroke} />
          <Circle cx={8} cy={11} r={1.2} {...stroke} />
          <Circle cx={11} cy={7.5} r={1.2} {...stroke} />
          <Circle cx={15.5} cy={8.5} r={1.2} {...stroke} />
        </>
      )}
      {name === 'gear' && (
        <>
          <Circle cx={12} cy={12} r={3} {...stroke} />
          <Path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" {...stroke} />
        </>
      )}
      {name === 'list' && <Path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" {...stroke} />}
      {name === 'bluetooth' && <Path d="m7 7 10 10-5 4V3l5 4L7 17" {...stroke} />}
      {name === 'info' && (
        <>
          <Circle cx={12} cy={12} r={8.5} {...stroke} />
          <Path d="M12 11v5.5M12 7.8h.01" {...stroke} />
        </>
      )}
      {name === 'close' && <Path d="M6 6l12 12M18 6 6 18" {...stroke} />}
      {name === 'lock' && <Path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3" {...stroke} />}
    </Svg>
  );
}
