import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { gradients, type GradientName } from '../theme';

/** Tarjeta con degradado diagonal de la paleta. */
export function Gradient({ name, style, children }: { name: GradientName; style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  return (
    <LinearGradient colors={gradients[name]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={style}>
      {children}
    </LinearGradient>
  );
}
