import { Pressable, StyleSheet, Text } from 'react-native';
import { Gradient } from '../../components/Gradient';
import { Icon, type IconName } from '../../components/Icon';
import type { GradientName } from '../../theme';

/** Mosaico de color estilo Rouvy: icono, título en mayúsculas y subtítulo. */
export function Tile(props: {
  icon: IconName;
  title: string;
  subtitle: string;
  gradient: GradientName;
  onPress(): void;
  size?: number;
}) {
  const w = props.size ?? 150;
  return (
    <Pressable onPress={props.onPress} style={({ pressed }) => [pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] }]}>
      <Gradient name={props.gradient} style={[styles.tile, { width: w, height: w * 0.72 }]}>
        <Icon name={props.icon} size={26} color="#ffffff" />
        <Text style={styles.title} numberOfLines={2}>
          {props.title}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {props.subtitle}
        </Text>
      </Gradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { borderRadius: 14, padding: 12, justifyContent: 'space-between' },
  title: { color: '#fff', fontWeight: '900', fontSize: 13, letterSpacing: 0.5, textTransform: 'uppercase' },
  subtitle: { color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: '600' },
});
