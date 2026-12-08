import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { resetTrainiqCache } from '../features/workouts/useTrainiq';
import { connectTrainiq, disconnectTrainiq, isTrainiqConnected, TRAINIQ_URL, TrainiqError } from '../services/trainiq';
import { colors } from '../theme';

/** Conexión con Trainiq: sus entrenos de bici estructurados aparecen en Entrena → «Trainiq». */
export default function TrainiqScreen() {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => void isTrainiqConnected().then(setConnected), []);
  useEffect(refresh, [refresh]);

  const connect = async () => {
    setError(null);
    setBusy(true);
    try {
      await connectTrainiq();
      resetTrainiqCache();
      refresh();
    } catch (e) {
      if (!(e instanceof TrainiqError && e.code === 'cancelled')) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () =>
    Alert.alert('Desconectar Trainiq', 'Dejarán de aparecer sus entrenos en Entrena. Los que ya abriste se quedan en tu biblioteca.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desconectar',
        style: 'destructive',
        onPress: () =>
          void disconnectTrainiq().then(() => {
            resetTrainiqCache();
            refresh();
          }),
      },
    ]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Trainiq</Text>
        <Text style={styles.dim}>
          Tus entrenos de bici estructurados del calendario de Trainiq (de hoy a dos semanas vista) aparecen en Entrena, en el
          apartado «Trainiq», listos para rodarlos en ERG con tu FTP de MapRide. Al guardar la actividad y subirla a Garmin, Trainiq
          la vincula sola con el entreno.
        </Text>
        {connected ? (
          <>
            <Text style={styles.ok}>Conectado a {TRAINIQ_URL.replace(/^https?:\/\//, '')}</Text>
            <Button title="Desconectar" variant="secondary" onPress={disconnect} />
          </>
        ) : (
          <>
            <Text style={styles.dim}>
              Se abrirá Trainiq para que inicies sesión y des permiso a MapRide. No se guarda tu contraseña: solo un permiso que puedes
              retirar en Trainiq (Ajustes → IA).
            </Text>
            <Button title={busy ? 'Conectando…' : 'Conectar con Trainiq'} onPress={() => void connect()} disabled={busy || connected == null} />
          </>
        )}
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 10 },
  title: { color: colors.text, fontWeight: '800', fontSize: 16 },
  dim: { color: colors.textDim, fontSize: 13 },
  ok: { color: colors.ok, fontWeight: '700' },
  error: { color: colors.danger, fontWeight: '600', textAlign: 'center' },
});
