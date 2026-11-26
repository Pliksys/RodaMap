import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '../../components/Icon';
import { useDevices } from '../../state/devices';
import { colors } from '../../theme';

/** Fila superior estilo Rouvy: FTP y estado de rodillo y pulso con puntos de color. */
export function StatusBarRow({ ftpW, wkg }: { ftpW: number; wkg: number }) {
  const { saved, status } = useDevices();
  const dot = (has: boolean, st: string) => (st === 'connected' ? colors.ok : has ? colors.power : colors.textDim);
  return (
    <View style={styles.row}>
      <View style={styles.pill}>
        <Icon name="bolt" size={16} color={colors.cta} />
        <Text style={styles.pillText}>
          {ftpW} W · {wkg.toFixed(1).replace('.', ',')} W/kg
        </Text>
      </View>
      <Pressable style={styles.devices} onPress={() => router.push('/devices')}>
        <View style={styles.device}>
          <Icon name="bike" size={20} color={colors.text} />
          <View style={[styles.dot, { backgroundColor: dot(!!saved.trainer, status.trainer) }]} />
        </View>
        <View style={styles.device}>
          <Icon name="heart" size={20} color={colors.text} />
          <View style={[styles.dot, { backgroundColor: dot(!!saved.hr, status.hr) }]} />
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillText: { color: colors.text, fontWeight: '700' },
  devices: {
    flexDirection: 'row',
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  device: { alignItems: 'center', gap: 3 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});
