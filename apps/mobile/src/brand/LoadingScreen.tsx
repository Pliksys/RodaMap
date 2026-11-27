import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';
import { Logo } from './Logo';
import { Wordmark } from './Wordmark';

/**
 * Pantalla de carga: el logo, las letras de MapRide debajo y "Cargando" con
 * una barra animada. Continúa el splash nativo (mismo fondo y logo).
 */
export function LoadingScreen({ onShown }: { onShown?: () => void }) {
  const appear = useRef(new Animated.Value(0)).current;
  const bar = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(appear, { toValue: 1, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const loop = Animated.loop(
      Animated.timing(bar, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [appear, bar]);

  const rise = appear.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
  const slide = bar.interpolate({ inputRange: [0, 1], outputRange: [-60, 160] });

  return (
    <View style={styles.screen} onLayout={onShown}>
      <Logo size={132} />
      <Animated.View style={{ opacity: appear, transform: [{ translateY: rise }], alignItems: 'center', gap: 14 }}>
        <Wordmark size={40} />
        <View style={styles.track}>
          <Animated.View style={[styles.bar, { transform: [{ translateX: slide }] }]} />
        </View>
        <Text style={styles.loading}>Cargando…</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', gap: 8 },
  track: { width: 160, height: 4, borderRadius: 2, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  bar: { width: 60, height: 4, borderRadius: 2, backgroundColor: colors.accent },
  loading: { color: colors.textDim, fontWeight: '700', letterSpacing: 1 },
});
