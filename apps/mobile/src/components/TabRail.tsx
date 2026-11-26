import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { Icon, type IconName } from './Icon';

const ICONS: Record<string, IconName> = { index: 'home', rutas: 'route', entrena: 'bolt', perfil: 'user' };

interface RailProps {
  state: { index: number; routes: { key: string; name: string }[] };
  descriptors: Record<string, { options: { title?: string } }>;
  navigation: { emit(e: { type: 'tabPress'; target: string; canPreventDefault: true }): { defaultPrevented: boolean }; navigate(name: string): void };
}

/** Barra lateral estrecha (estilo Rouvy): icono en una píldora y texto debajo. */
export function TabRail({ state, descriptors, navigation }: RailProps) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.rail, { paddingTop: insets.top + 18, paddingBottom: insets.bottom + 12 }]}>
      <View style={styles.logo}>
        <Text style={styles.logoText}>M</Text>
      </View>
      <View style={styles.items}>
        {state.routes.map((route, i) => {
          const focused = state.index === i;
          const title = descriptors[route.key]?.options.title ?? route.name;
          const onPress = () => {
            const e = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !e.defaultPrevented) navigation.navigate(route.name);
          };
          return (
            <Pressable key={route.key} onPress={onPress} style={styles.item} hitSlop={6}>
              <View style={[styles.pill, focused && styles.pillActive]}>
                <Icon name={ICONS[route.name] ?? 'home'} size={24} color={focused ? colors.bg : colors.textDim} />
              </View>
              <Text style={[styles.label, focused && styles.labelActive]}>{title}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: {
    width: 84,
    backgroundColor: '#0d0b1c',
    borderRightWidth: 1,
    borderRightColor: colors.border,
    alignItems: 'center',
  },
  logo: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 28,
  },
  logoText: { color: '#fff', fontWeight: '900', fontSize: 22, fontStyle: 'italic' },
  items: { gap: 18, alignItems: 'center' },
  item: { alignItems: 'center', gap: 4 },
  pill: { width: 52, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pillActive: { backgroundColor: colors.text },
  label: { color: colors.textDim, fontSize: 11, fontWeight: '700' },
  labelActive: { color: colors.text },
});
