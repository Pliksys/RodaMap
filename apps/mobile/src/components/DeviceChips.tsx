import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useDevices } from '../state/devices';
import { colors } from '../theme';
import { Icon } from './Icon';

/** Estado del rodillo y el pulsómetro; al tocar, abre Dispositivos. */
export function DeviceChips() {
  const { saved, status } = useDevices();
  const chip = (label: string, icon: 'bike' | 'heart', name: string | undefined, st: string) => {
    const ok = st === 'connected';
    const color = ok ? colors.ok : name ? colors.power : colors.textDim;
    return (
      <Pressable style={styles.chip} onPress={() => router.push('/devices')}>
        <Icon name={icon} size={16} color={color} />
        <Text style={[styles.text, { color }]} numberOfLines={1}>
          {name ? (ok ? name : `${label}: sin conexión`) : `${label}: emparejar`}
        </Text>
      </Pressable>
    );
  };
  return (
    <View style={styles.row}>
      {chip('Rodillo', 'bike', saved.trainer?.name, status.trainer)}
      {chip('Pulso', 'heart', saved.hr?.name, status.hr)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 260,
  },
  text: { fontWeight: '600', fontSize: 13 },
});
