import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../theme';

const SIZE = 34;

/**
 * Marcador del ciclista fijo en pantalla. La cámara se mueve y rota
 * debajo, así que siempre apunta "hacia arriba" (sentido de la marcha).
 */
export function RiderMarker({ x, y }: { x: number; y: number }) {
  return (
    <View pointerEvents="none" style={[styles.wrap, { left: x - SIZE / 2, top: y - SIZE / 2 }]}>
      <Svg width={SIZE} height={SIZE} viewBox="0 0 24 24">
        <Path d="M12 2 L20 21 L12 16.5 L4 21 Z" fill={colors.accent} stroke="#fff" strokeWidth={1.8} strokeLinejoin="round" />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', width: SIZE, height: SIZE },
});
