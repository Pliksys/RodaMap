import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { StyleSheet, View } from 'react-native';
import type { AwardIcon, Tier } from '@mapride/core';
import { Icon, type IconName } from '../../components/Icon';

export const TIER_COLORS: Record<Tier, [string, string]> = {
  bronce: ['#e6a26b', '#8a4b22'],
  plata: ['#eef1f6', '#8e97a8'],
  oro: ['#ffe27a', '#c48a0e'],
  platino: ['#b9f3ff', '#5b8cff'],
};
const TROPHY_COLORS: [string, string] = ['#ffb224', '#c2410c'];
const LOCKED: [string, string] = ['#3a3366', '#221d44'];

const ICON: Record<AwardIcon, IconName> = {
  road: 'road',
  mountain: 'mountain',
  bike: 'bike',
  clock: 'clock',
  calendar: 'calendar',
  bolt: 'bolt',
  flag: 'flag',
  trophy: 'trophy',
  sunrise: 'sunrise',
  moon: 'moon',
  flame: 'flame',
  gauge: 'gauge',
};

/** Medalla redonda con degradado del nivel (o gris si está bloqueada). */
export function Medal({ icon, tier, trophy, locked, size = 64 }: { icon: AwardIcon; tier?: Tier | null; trophy?: boolean; locked?: boolean; size?: number }) {
  const [a, b] = locked ? LOCKED : trophy ? TROPHY_COLORS : tier ? TIER_COLORS[tier] : LOCKED;
  const id = `md-${a.slice(1)}-${b.slice(1)}`;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={a} />
            <Stop offset="1" stopColor={b} />
          </LinearGradient>
        </Defs>
        <Circle cx={50} cy={50} r={48} fill={`url(#${id})`} />
        <Circle cx={50} cy={50} r={38} fill="none" stroke="#ffffff" strokeOpacity={locked ? 0.08 : 0.35} strokeWidth={3} />
      </Svg>
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <Icon name={locked ? 'lock' : ICON[icon]} size={size * 0.42} color={locked ? '#6f68a0' : '#1a1530'} />
      </View>
    </View>
  );
}
