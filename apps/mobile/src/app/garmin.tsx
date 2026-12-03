import * as AppleAuthentication from 'expo-apple-authentication';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Button } from '../components/Button';
import { backend, backendConfig, BackendError, setBackendToken, type BackendConfig, type Me } from '../services/backend';
import { useSettings } from '../state/settings';
import { colors } from '../theme';

type Phase = 'idle' | 'checking' | 'working' | 'mfa';

/** Cuenta de MapRide (Iniciar sesión con Apple) y conexión con Garmin Connect. */
export default function AccountScreen() {
  const db = useSQLiteContext();
  const settings = useSettings((s) => s.settings);
  const update = (patch: Parameters<ReturnType<typeof useSettings.getState>['update']>[1]) => void useSettings.getState().update(db, patch);

  const [url, setUrl] = useState(settings.backendUrl);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [appleOk, setAppleOk] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaSession, setMfaSession] = useState<string | null>(null);
  const [code, setCode] = useState('');

  const refresh = useCallback(async () => {
    setError(null);
    const cfg = await backendConfig(useSettings.getState().settings.backendUrl);
    if (!cfg) {
      setMe(null);
      return;
    }
    setPhase('checking');
    try {
      setMe(await backend.me(cfg));
    } catch (e) {
      setMe(null);
      if (e instanceof BackendError && e.code === 'unauthorized') await setBackendToken('');
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPhase('idle');
    }
  }, []);

  useEffect(() => {
    void AppleAuthentication.isAvailableAsync().then(setAppleOk);
    void refresh();
  }, [refresh]);

  const saveUrl = (): string | null => {
    const u = url.trim().replace(/\/+$/, '');
    if (!/^https:\/\/[^\s/]+/.test(u)) {
      Alert.alert('Dirección no válida', 'Escribe la dirección del servidor, empezando por https://');
      return null;
    }
    update({ backendUrl: u });
    return u;
  };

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

  const signIn = async () => {
    const u = saveUrl();
    if (!u) return;
    setError(null);
    try {
      const cred = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      });
      if (!cred.identityToken) throw new Error('Apple no devolvió el token');
      const fullName = cred.fullName ? AppleAuthentication.formatFullName(cred.fullName) || null : null;
      setPhase('working');
      const r = await backend.signInWithApple(u, cred.identityToken, fullName);
      await setBackendToken(r.sessionToken);
      await refresh();
    } catch (e) {
      if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPhase((p) => (p === 'working' ? 'idle' : p));
    }
  };

  const signOut = () =>
    Alert.alert('Cerrar sesión', 'Tu cuenta de Garmin sigue conectada en el servidor.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Cerrar sesión',
        style: 'destructive',
        onPress: () =>
          void run(async (cfg) => {
            await backend.signOut(cfg).catch(() => undefined);
            await setBackendToken('');
            setMe(null);
          }),
      },
    ]);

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
  const active = user?.status === 'active';
  const connected = me?.garmin.connected ?? false;

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <Text style={styles.title}>Cuenta de MapRide</Text>
        {user ? (
          <>
            <Text style={styles.ok}>✓ {user.name || user.email || 'Sesión iniciada'}</Text>
            {user.email && user.name ? <Text style={styles.dim}>{user.email}</Text> : null}
            {user.status === 'pending' && (
              <Text style={styles.warn}>Tu cuenta está pendiente de aprobación por el administrador.</Text>
            )}
            {user.status === 'disabled' && <Text style={styles.error}>Tu cuenta está desactivada.</Text>}
            {user.isAdmin && <Button title="Usuarios" variant="secondary" onPress={() => router.push('/usuarios')} />}
            <Button title="Cerrar sesión" variant="ghost" onPress={signOut} disabled={busy} />
          </>
        ) : (
          <>
            <Text style={styles.dim}>
              Tu servidor de casa guarda tu cuenta y hace de puente con Garmin. Funciona en la red de casa o con la VPN activa.
            </Text>
            <Text style={styles.label}>Servidor</Text>
            <TextInput
              style={styles.input}
              value={url}
              onChangeText={setUrl}
              placeholder="https://mapride.tudominio.com"
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            {Platform.OS === 'ios' && appleOk ? (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
                cornerRadius={12}
                style={styles.apple}
                onPress={() => void signIn()}
              />
            ) : (
              <Text style={styles.dim}>Iniciar sesión con Apple solo está disponible en iPhone y iPad.</Text>
            )}
          </>
        )}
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
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700' },
  input: { backgroundColor: colors.surfaceAlt, color: colors.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  apple: { height: 46, width: '100%' },
  ok: { color: colors.ok, fontWeight: '700' },
  warn: { color: colors.cta, fontWeight: '700' },
  error: { color: colors.danger, fontWeight: '600', textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowLabel: { color: colors.text, fontWeight: '600', flex: 1 },
});
