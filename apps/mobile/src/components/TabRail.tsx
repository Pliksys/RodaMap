import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { countNew, useAwards } from '../features/awards/useAwards';
import { MenuDrawer } from '../features/menu/MenuDrawer';
import { useSettings } from '../state/settings';
import { Avatar } from './Avatar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { Icon, type IconName } from './Icon';

const ICONS: Record<string, IconName> = { index: 'home', rutas: 'route', entrena: 'bolt', perfil: 'user' };

/**
 * Barra lateral estrecha (estilo Rouvy): icono en una píldora y texto debajo.
 * Usa la misma API que la barra oficial de expo-router (`emitter` y
 * `navigateToTab`; aquí no se recibe `navigation`).
 */
export function TabRail({ state, descriptors, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const db = useSQLiteContext();
  const settings = useSettings((s) => s.settings);
  const awards = useAwards((s) => s.result);
  const refreshAwards = useAwards((s) => s.refresh);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    void refreshAwards(db);
  }, [db, refreshAwards, state.index]);
  const newCount = countNew(awards, settings.awardsSeenAt);
  const goTo = (name: string) => {
    const route = state.routes.find((r) => r.name === name);
    if (route) navigateToTab(route.key);
  };
  return (
    <View style={[styles.rail, { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 12 }]}>
      <Pressable onPress={() => setMenu(true)} style={styles.menuButton} hitSlop={6} accessibilityLabel="Abrir menú">
        <View>
          <Avatar config={settings.avatar} jersey={settings.jerseyColor} size={48} />
          {newCount > 0 && (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{newCount > 9 ? '9+' : newCount}</Text>
            </View>
          )}
        </View>
        <Text style={styles.menuText}>Menú</Text>
      </Pressable>
      <MenuDrawer visible={menu} left={0} onClose={() => setMenu(false)} onProfile={() => goTo('perfil')} />
      <View style={styles.items}>
        {state.routes.map((route, i) => {
          const focused = state.index === i;
          const title = descriptors[route.key]?.options.title ?? route.name;
          const onPress = () => {
            const e = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !e.defaultPrevented) navigateToTab(route.key);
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
  menuButton: { alignItems: 'center', gap: 4, marginBottom: 26 },
  menuText: { color: colors.text, fontSize: 11, fontWeight: '800' },
  badge: {
    position: 'absolute',
    top: -3,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#0d0b1c',
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '900' },
  items: { gap: 18, alignItems: 'center' },
  item: { alignItems: 'center', gap: 4 },
  pill: { width: 52, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pillActive: { backgroundColor: colors.text },
  label: { color: colors.textDim, fontSize: 11, fontWeight: '700' },
  labelActive: { color: colors.text },
});
