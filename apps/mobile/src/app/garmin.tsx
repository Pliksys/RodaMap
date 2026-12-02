import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Button } from '../components/Button';
import { backend, backendConfig, BackendError, getBackendToken, setBackendToken, type Me } from '../services/backend';
import { useSettings } from '../state/settings';
import { colors } from '../theme';

type Phase = 'idle' | 'checking' | 'loggingIn' | 'mfa';

/** Conexión con el servidor de MapRide y con la cuenta de Garmin Connect. */
export default function GarminScreen() {
  const db = useSQLiteContext();
  const settings = useSettings((s) => s.settings);
  const update = (patch: Parameters<ReturnType<typeof useSettings.getState>['update']>[1]) => void useSettings.getState().update(db, patch);

  const [url, setUrl] = useState(settings.backendUrl);
  const [token, setToken] = useState('');
  const [hasToken, setHasToken] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaSession, setMfaSession] = useState<string | null>(null);
  const [code, setCode] = useState('');

  const check = useCallback(async (u = settings.backendUrl) => {
    setError(null);
    const cfg = await backendConfig(u);
    if (!cfg) {
      setMe(null);
      return;
    }
    setPhase('checking');
    try {
      setMe(await backend.me(cfg));
    } catch (e) {
      setMe(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPhase('idle');
    }
  }, [settings.backendUrl]);

  useEffect(() => {
    void getBackendToken().then((t) => setHasToken(!!t));
    void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveServer = async () => {
    const u = url.trim().replace(/\/+$/, '');
    if (u && !/^https:\/\//.test(u)) {
      Alert.alert('Dirección no válida', 'Debe empezar por https://');
      return;
    }
    update({ backendUrl: u });
    if (token.trim()) {
      await setBackendToken(token);
      setToken('');
      setHasToken(true);
    }
    await check(u);
  };

  const run = async (fn: (cfg: NonNullable<Awaited<ReturnType<typeof backendConfig>>>) => Promise<void>) => {
    setError(null);
    const cfg = await backendConfig(settings.backendUrl);
    if (!cfg) return setError('Primero guarda la dirección del servidor y tu token.');
    setPhase('loggingIn');
    try {
      await fn(cfg);
    } catch (e) {
      setError(e instanceof BackendError || e instanceof Error ? e.message : String(e));
    } finally {
      setPhase((p) => (p === 'loggingIn' ? 'idle' : p));
    }
  };

  const login = () =>
    run(async (cfg) => {
      const r = await backend.garminLogin(cfg, email.trim(), password);
      setPassword('');
      if (r.status === 'mfa_required') {
        setMfaSession(r.mfaSession);
        setPhase('mfa');
        return;
      }
      await check();
    });

  const sendCode = () =>
    run(async (cfg) => {
      if (!mfaSession) return;
      await backend.garminMfa(cfg, mfaSession, code.trim());
      setMfaSession(null);
      setCode('');
      await check();
    });

  const logout = () =>
    Alert.alert('Desconectar Garmin', 'Se borrará la sesión guardada en el servidor.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Desconectar', style: 'destructive', onPress: () => void run(async (cfg) => (await backend.garminLogout(cfg), await check())) },
    ]);

  const busy = phase === 'checking' || phase === 'loggingIn';
  const connected = me?.garmin.connected ?? false;

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.card}>
        <Text style={styles.title}>Servidor de MapRide</Text>
        <Text style={styles.dim}>
          El servidor de casa hace de puente con Garmin. Funciona en la red de casa o con la VPN activa.
        </Text>
        <Text style={styles.label}>Dirección</Text>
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
        <Text style={styles.label}>Token de acceso {hasToken ? '(guardado en el llavero)' : ''}</Text>
        <TextInput
          style={styles.input}
          value={token}
          onChangeText={setToken}
          placeholder={hasToken ? 'Escribe uno nuevo para cambiarlo' : 'Pega tu token'}
          placeholderTextColor={colors.textDim}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
        />
        <Button title="Guardar y comprobar" onPress={() => void saveServer()} disabled={busy} />
        {phase === 'checking' && <ActivityIndicator color={colors.accent} />}
        {me && <Text style={styles.ok}>✓ Conectado al servidor como «{me.user}»</Text>}
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Cuenta de Garmin Connect</Text>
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
            <Button title="Desconectar Garmin" variant="secondary" onPress={logout} disabled={busy} />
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
              Inicia sesión una vez. La contraseña no se guarda en ningún sitio: el servidor solo conserva la sesión de Garmin.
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
              placeholder="Contraseña"
              placeholderTextColor={colors.textDim}
              secureTextEntry
              textContentType="password"
            />
            <Button title="Conectar con Garmin" onPress={() => void login()} disabled={busy || !me || !email.trim() || !password} />
            {!me && <Text style={styles.dim}>Primero conecta con el servidor (arriba).</Text>}
          </>
        )}
        {phase === 'loggingIn' && <ActivityIndicator color={colors.accent} />}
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
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700' },
  input: { backgroundColor: colors.surfaceAlt, color: colors.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  ok: { color: colors.ok, fontWeight: '700' },
  error: { color: colors.danger, fontWeight: '600', textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowLabel: { color: colors.text, fontWeight: '600', flex: 1 },
});
