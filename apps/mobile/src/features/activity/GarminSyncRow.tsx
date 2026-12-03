import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { getBackendToken } from '../../services/backend';
import { getGarminSync, uploadActivityToGarmin, type GarminSync } from '../../services/garmin-sync';
import { useSettings } from '../../state/settings';
import { colors } from '../../theme';

const dateFmt = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Estado de la actividad en Garmin Connect y botón para subirla. Con `auto`
 * (recién guardada) la sube sola si está activada la subida automática.
 */
export function GarminSyncRow({ activityId, auto }: { activityId: string; auto?: boolean }) {
  const db = useSQLiteContext();
  const { backendUrl, garminAutoUpload, ftpW } = useSettings((s) => s.settings);
  const [sync, setSync] = useState<GarminSync | null>(null);
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(false);
  const autoDone = useRef(false);

  const upload = useCallback(async () => {
    setBusy(true);
    try {
      setSync(await uploadActivityToGarmin(db, backendUrl, activityId, ftpW));
    } catch {
      setSync(await getGarminSync(db, activityId));
    } finally {
      setBusy(false);
    }
  }, [db, backendUrl, activityId, ftpW]);

  useEffect(() => {
    void (async () => {
      const [s, token] = await Promise.all([getGarminSync(db, activityId), getBackendToken()]);
      setSync(s);
      const ok = !!backendUrl && !!token;
      setConfigured(ok);
      if (auto && ok && garminAutoUpload && !s.status && !autoDone.current) {
        autoDone.current = true;
        void upload();
      }
    })();
  }, [db, activityId, backendUrl, auto, garminAutoUpload, upload]);

  if (!configured) {
    return (
      <View style={styles.box}>
        <Text style={styles.dim}>Inicia sesión y conecta Garmin Connect para subir tus actividades automáticamente.</Text>
        <Button title="Configurar Garmin" variant="secondary" compact onPress={() => router.push('/garmin')} />
      </View>
    );
  }
  const done = sync?.status === 'uploaded' || sync?.status === 'duplicate';
  return (
    <View style={styles.box}>
      {busy ? (
        <View style={styles.row}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.text}>Subiendo a Garmin Connect…</Text>
        </View>
      ) : done ? (
        <Text style={styles.ok}>
          ✓ En Garmin Connect{sync?.syncedAt ? ` · ${dateFmt.format(new Date(sync.syncedAt))}` : ''}
        </Text>
      ) : (
        <>
          {sync?.status === 'error' && <Text style={styles.error}>No se pudo subir: {sync.error}</Text>}
          <Button title={sync?.status === 'error' ? 'Reintentar subida a Garmin' : 'Subir a Garmin Connect'} variant="cta" compact onPress={() => void upload()} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.surface, borderRadius: 12, padding: 12, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  text: { color: colors.text, fontWeight: '600' },
  ok: { color: colors.ok, fontWeight: '800' },
  error: { color: colors.danger, fontWeight: '600' },
  dim: { color: colors.textDim },
});
