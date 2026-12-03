import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Button } from '../components/Button';
import { backend, backendConfig, type BackendConfig, type Me } from '../services/backend';
import { pendingCount } from '../services/sync';
import { useAccount } from '../state/account';
import { useSettings } from '../state/settings';
import { colors } from '../theme';

type Phase = 'idle' | 'checking' | 'working' | 'mfa';

/** Cuenta de MapRide (sesión con Apple, copia de los datos) y conexión con Garmin Connect. */
export default function AccountScreen() {
  const db = useSQLiteContext();
  const settings = useSettings((s) => s.settings);
  const update = (patch: Parameters<ReturnType<typeof useSettings.getState>['update']>[1]) => void useSettings.getState().update(db, patch);
  const account = useAccount();

  const [me, setMe] = useState<Me | null>(null);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaSession, setMfaSession] = useState<string | null>(null);
  const [code, setCode] = useState('');

  const refresh = useCallback(async () => {
    setError(null);
    const cfg = await backendConfig(useSettings.getState().settings.backendUrl);
    if (!cfg) return setMe(null);
    setPhase('checking');
    try {
      setMe(await backend.me(cfg));
    } catch (e) {
      setMe(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPhase('idle');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void pendingCount(db).then(setPending);
  }, [db, account.syncing]);

  const run = async (fn: (cfg: BackendConfig) => Promise<void>) => {
    setError(null);
    const cfg = await backendConfig(settings.backendUrl);
    if (!cfg) return setError('Primero inicia sesión.');
    setPhase('working');
    try {
      await fn(cfg);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPhase((p) => (p === 'working' ? 'idle' : p));
    }
  };

  const signOut = () =>
    Alert.alert(
      'Cerrar sesión',
      'Tus datos se quedan en este móvil y en el servidor. Para volver a usar la app tendrás que iniciar sesión.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Cerrar sesión', style: 'destructive', onPress: () => void account.signOut(db).then(() => router.replace('/')) },
      ],
    );

  const garminLogin = () =>
    run(async (cfg) => {
      const r = await backend.garminLogin(cfg, email.trim(), password);
      setPassword('');
      if (r.status === 'mfa_required') {
        setMfaSession(r.mfaSession);
        setPhase('mfa');
        return;
      }
      await refresh();
    });

  const sendCode = () =>
    run(async (cfg) => {
      if (!mfaSession) return;
      await backend.garminMfa(cfg, mfaSession, code.trim());
      setMfaSession(null);
      setCode('');
      await refresh();
    });

  const garminLogout = () =>
    Alert.alert('Desconectar Garmin', 'Se borrará la sesión de Garmin guardada en el servidor.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Desconectar', style: 'destructive', onPress: () => void run(async (cfg) => (await backend.garminLogout(cfg), await refresh())) },
    ]);

  const busy = phase === 'checking' || phase === 'working';
  const user = me?.user;
  const active = account.status === 'active';
  const connected = me?.garmin.connected ?? false;

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <Text style={styles.title}>Cuenta de MapRide</Text>
        <Text style={styles.ok}>✓ {user?.name || user?.email || account.user?.name || 'Sesión iniciada'}</Text>
        {user?.email && user.name ? <Text style={styles.dim}>{user.email}</Text> : null}
        <Text style={styles.dim}>Servidor: {settings.backendUrl}</Text>
        <Text style={styles.dim}>
          {account.syncing
            ? 'Sincronizando…'
            : account.syncError
              ? `Sin sincronizar: ${account.syncError}`
              : account.lastSyncAt
                ? `Datos guardados en el servidor · última sincronización ${new Date(account.lastSyncAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`
                : 'Datos guardados en el servidor'}
          {pending > 0 && !account.syncing ? ` · ${pending} cambios pendientes` : ''}
        </Text>
        <Button title="Sincronizar ahora" variant="secondary" onPress={() => void account.sync(db)} disabled={account.syncing} />
        {(user?.isAdmin ?? account.user?.isAdmin) && <Button title="Usuarios" variant="secondary" onPress={() => router.push('/usuarios')} />}
        <Button title="Cerrar sesión" variant="ghost" onPress={signOut} disabled={busy || account.syncing} />
        {busy && <ActivityIndicator color={colors.accent} />}
      </View>

      {active && (
        <View style={styles.card}>
          <Text style={styles.title}>Garmin Connect</Text>
          {connected ? (
            <>
              <Text style={styles.ok}>✓ Conectada{me?.garmin.displayName ? `: ${me.garmin.displayName}` : ''}</Text>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Subir cada actividad al guardarla</Text>
                <Switch value={settings.garminAutoUpload} onValueChange={(v) => update({ garminAutoUpload: v })} trackColor={{ true: colors.accent }} />
              </View>
              <Text style={styles.dim}>
                Garmin las reenvía a Strava, TrainingPeaks u otras apps si las tienes enlazadas en Garmin Connect.
              </Text>
              <Button title="Desconectar Garmin" variant="secondary" onPress={garminLogout} disabled={busy} />
            </>
          ) : phase === 'mfa' ? (
            <>
              <Text style={styles.dim}>Garmin te ha enviado un código de verificación (correo o app). Escríbelo aquí:</Text>
              <TextInput
                style={styles.input}
                value={code}
                onChangeText={setCode}
                placeholder="Código"
                placeholderTextColor={colors.textDim}
                keyboardType="number-pad"
                maxLength={8}
              />
              <Button title="Verificar" onPress={() => void sendCode()} disabled={code.trim().length < 4} />
            </>
          ) : (
            <>
              <Text style={styles.dim}>
                Conecta tu cuenta una vez. La contraseña no se guarda: el servidor solo conserva la sesión de Garmin, cifrada.
              </Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                placeholder="Correo de Garmin"
                placeholderTextColor={colors.textDim}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="username"
              />
              <TextInput
                style={styles.input}
                value={password}
                onChangeText={setPassword}
                placeholder="Contraseña de Garmin"
                placeholderTextColor={colors.textDim}
                secureTextEntry
                textContentType="password"
              />
              <Button title="Conectar con Garmin" onPress={() => void garminLogin()} disabled={busy || !email.trim() || !password} />
            </>
          )}
        </View>
      )}
      {error && <Text style={styles.error}>{error}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 10 },
  title: { color: colors.text, fontWeight: '800', fontSize: 16 },
  dim: { color: colors.textDim, fontSize: 13 },
  input: { backgroundColor: colors.surfaceAlt, color: colors.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  ok: { color: colors.ok, fontWeight: '700' },
  error: { color: colors.danger, fontWeight: '600', textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowLabel: { color: colors.text, fontWeight: '600', flex: 1 },
});
