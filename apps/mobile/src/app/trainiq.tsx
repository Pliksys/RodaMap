import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { syncTrainiqProfile, type SyncedFields } from '../features/account/trainiqProfile';
import { useSettings } from '../state/settings';
import { resetTrainiqCache } from '../features/workouts/useTrainiq';
import { connectTrainiq, disconnectTrainiq, isTrainiqConnected, TRAINIQ_URL, TrainiqError } from '../services/trainiq';
import { colors } from '../theme';

/** Conexión con Trainiq: sus entrenos de bici estructurados aparecen en Entrena → «Trainiq». */
export default function TrainiqScreen() {
  const db = useSQLiteContext();
  const settings = useSettings((s) => s.settings);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [synced, setSynced] = useState<string | null>(null);

  const syncProfile = async () => {
    setError(null);
    setBusy(true);
    try {
      const patch = await syncTrainiqProfile(db, true);
      setSynced(patch ? describe(patch) : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const refresh = useCallback(() => void isTrainiqConnected().then(setConnected), []);
  useEffect(refresh, [refresh]);

  const connect = async () => {
    setError(null);
    setBusy(true);
    try {
      await connectTrainiq();
      resetTrainiqCache();
      refresh();
      if (useSettings.getState().settings.trainiqProfile) {
        const patch = await syncTrainiqProfile(db, true).catch(() => null);
        if (patch) setSynced(describe(patch));
      }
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
          apartado «Trainiq», listos para rodarlos en ERG con tu FTP. Al guardar la actividad y subirla a Garmin, Trainiq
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
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>Usar mi FTP, peso y pulso de Trainiq</Text>
          <Switch
            value={settings.trainiqProfile}
            onValueChange={(v) => void useSettings.getState().update(db, { trainiqProfile: v })}
            trackColor={{ true: colors.accent }}
          />
        </View>
        <Text style={styles.dim}>
          Al abrir la app, MapRide copia de Trainiq tu FTP, peso y pulso máximo y en reposo: así las zonas, los vatios del ERG y la
          simulación usan siempre los mismos datos. Trainiq manda; MapRide no cambia nada allí.
        </Text>
        {settings.trainiqProfile && settings.trainiqProfileAt > 0 ? (
          <Text style={styles.dim}>
            Última actualización: {new Date(settings.trainiqProfileAt).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · FTP{' '}
            {settings.ftpW} W · {String(settings.riderMassKg).replace('.', ',')} kg · pulso {settings.restHr}–{settings.maxHr}
          </Text>
        ) : null}
        {synced ? <Text style={styles.ok}>{synced}</Text> : null}
        {connected && settings.trainiqProfile ? (
          <Button title="Actualizar ahora" variant="secondary" onPress={() => void syncProfile()} disabled={busy} />
        ) : null}
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
    </ScrollView>
  );
}

function describe(p: SyncedFields): string {
  const parts = [
    p.ftpW != null ? `FTP ${p.ftpW} W` : null,
    p.riderMassKg != null ? `peso ${String(p.riderMassKg).replace('.', ',')} kg` : null,
    p.maxHr != null ? `pulso máximo ${p.maxHr}` : null,
    p.restHr != null ? `pulso en reposo ${p.restHr}` : null,
  ].filter(Boolean);
  return parts.length ? `Actualizado: ${parts.join(', ')}.` : 'Ya estaba al día.';
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 10 },
  title: { color: colors.text, fontWeight: '800', fontSize: 16 },
  dim: { color: colors.textDim, fontSize: 13 },
  ok: { color: colors.ok, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowLabel: { color: colors.text, fontWeight: '600', flex: 1 },
  error: { color: colors.danger, fontWeight: '600', textAlign: 'center' },
});
