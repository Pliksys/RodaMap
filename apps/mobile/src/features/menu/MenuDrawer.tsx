import { router, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDistance } from '@mapride/core';
import { useSQLiteContext } from 'expo-sqlite';
import { Avatar } from '../../components/Avatar';
import { Icon, type IconName } from '../../components/Icon';
import { listActivities } from '../../db/activities';
import { useSettings } from '../../state/settings';
import { colors } from '../../theme';
import { appVersionLabel } from '../../util/version';
import { Wordmark } from '../../brand/Wordmark';
import { countNew, useAwards } from '../awards/useAwards';

const WIDTH = 330;

interface Props {
  visible: boolean;
  left: number;
  onClose(): void;
  onProfile(): void;
}

/** Menú lateral que se abre desde el avatar de la barra. */
export function MenuDrawer({ visible, left, onClose, onProfile }: Props) {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const settings = useSettings((s) => s.settings);
  const awards = useAwards((s) => s.result);
  const refresh = useAwards((s) => s.refresh);
  const [totals, setTotals] = useState({ n: 0, dist: 0 });
  const x = useRef(new Animated.Value(-WIDTH)).current;
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      void refresh(db);
      void listActivities(db).then((a) => setTotals({ n: a.length, dist: a.reduce((t, x) => t + x.distanceM, 0) }));
      Animated.timing(x, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else {
      Animated.timing(x, { toValue: -WIDTH, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() =>
        setMounted(false),
      );
    }
  }, [visible, db, refresh, x]);

  const go = (href: Href) => {
    onClose();
    router.push(href);
  };
  const newCount = countNew(awards, settings.awardsSeenAt);
  const trophies = awards?.trophies.filter((t) => t.unlockedAt != null).length ?? 0;
  const medals = awards?.achievements.reduce((n, a) => n + a.unlockedAt.filter((u) => u != null).length, 0) ?? 0;

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} supportedOrientations={['landscape', 'portrait']}>
      <Animated.View style={[styles.backdrop, { opacity: x.interpolate({ inputRange: [-WIDTH, 0], outputRange: [0, 1] }) }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Cerrar menú" />
      </Animated.View>
      <Animated.View style={[styles.drawer, { left, transform: [{ translateX: x }] }]}>
        <View style={[styles.header, { paddingTop: insets.top + 16 }]}>
          <Pressable onPress={() => go('/personalizacion')} style={styles.avatarWrap}>
            <Avatar config={settings.avatar} jersey={settings.jerseyColor} size={68} />
            <View style={styles.editDot}>
              <Icon name="palette" size={13} color={colors.bg} />
            </View>
          </Pressable>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.name} numberOfLines={1}>
              {settings.riderName || 'Ciclista'}
            </Text>
            <Text style={styles.sub}>
              {totals.n} salidas · {formatDistance(totals.dist)}
            </Text>
            <Text style={styles.sub}>
              🏅 {medals} medallas · 🏆 {trophies} trofeos
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10} style={styles.close}>
            <Icon name="close" size={20} color={colors.textDim} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingVertical: 6, paddingBottom: insets.bottom + 16 }}>
          <Item icon="user" label="Perfil" onPress={() => (onClose(), onProfile())} />
          <Item icon="palette" label="Personalización" onPress={() => go('/personalizacion')} />
          <Item icon="medal" label="Logros" badge={newCount} onPress={() => go({ pathname: '/logros', params: { tab: 'logros' } })} />
          <Item icon="trophy" label="Trofeos" onPress={() => go({ pathname: '/logros', params: { tab: 'trofeos' } })} />
          <Item icon="list" label="Actividades" onPress={() => go('/activities')} />
          <Item icon="bluetooth" label="Dispositivos" onPress={() => go('/devices')} />
          <Item icon="route" label="Garmin Connect" onPress={() => go('/garmin')} />
          <Item icon="gear" label="Ajustes" onPress={() => go('/settings')} />
          <View style={styles.sep} />
          <Item icon="lock" label="Iniciar sesión" hint="Pronto: con el servidor de casa" disabled />
          <View style={styles.footer}>
            <Wordmark size={18} />
            <Text style={styles.version}>{appVersionLabel()}</Text>
          </View>
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

function Item({
  icon,
  label,
  onPress,
  badge,
  hint,
  disabled,
}: {
  icon: IconName;
  label: string;
  onPress?: () => void;
  badge?: number;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.surfaceAlt }, disabled && { opacity: 0.45 }]}
    >
      <Icon name={icon} size={24} color={colors.text} />
      <View style={{ flex: 1 }}>
        <Text style={styles.itemText}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      {badge ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(6, 4, 16, 0.6)' },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: WIDTH,
    backgroundColor: '#2a1a5e',
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingBottom: 16,
    borderBottomWidth: 2,
    borderBottomColor: colors.violet,
    backgroundColor: '#24164f',
  },
  avatarWrap: { borderRadius: 34 },
  editDot: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#24164f',
  },
  name: { color: colors.text, fontSize: 20, fontWeight: '900', fontStyle: 'italic' },
  sub: { color: colors.textDim, fontSize: 12, fontWeight: '600' },
  close: { alignSelf: 'flex-start' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 22, paddingVertical: 13 },
  itemText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  hint: { color: colors.textDim, fontSize: 11 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: '#fff', fontWeight: '900', fontSize: 12 },
  sep: { height: 1, backgroundColor: colors.border, marginVertical: 6, marginHorizontal: 18 },
  footer: { alignItems: 'center', gap: 2, marginTop: 18 },
  version: { color: colors.textDim, fontSize: 11 },
});
