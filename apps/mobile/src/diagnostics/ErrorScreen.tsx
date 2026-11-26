import type { ErrorBoundaryProps } from 'expo-router';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { colors } from '../theme';
import { describeError, formatError, saveError } from './errors';

/**
 * Pantalla que sustituye a una pantalla que ha fallado al dibujarse (en vez
 * de cerrar la app). Permite reintentar y compartir el error.
 */
export function ErrorScreen({ error, retry }: ErrorBoundaryProps) {
  const info = describeError(error, false);
  saveError(info);
  const text = formatError(info);
  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Algo ha fallado 😕</Text>
      <Text style={styles.text}>Esta pantalla ha dado un error. Compártelo para poder arreglarlo.</Text>
      <ScrollView style={styles.box}>
        <Text selectable style={styles.mono}>
          {text}
        </Text>
      </ScrollView>
      <View style={styles.row}>
        <Button title="Reintentar" onPress={() => void retry()} />
        <Button title="Compartir error" variant="secondary" onPress={() => void Share.share({ message: text })} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, padding: 24, gap: 12 },
  title: { color: colors.text, fontSize: 24, fontWeight: '900' },
  text: { color: colors.textDim },
  box: { flex: 1, backgroundColor: colors.surface, borderRadius: 12, padding: 12 },
  mono: { color: colors.text, fontFamily: 'Courier', fontSize: 12 },
  row: { flexDirection: 'row', gap: 12 },
});
