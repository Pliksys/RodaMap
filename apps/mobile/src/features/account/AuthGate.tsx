import * as AppleAuthentication from 'expo-apple-authentication';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Logo } from '../../brand/Logo';
import { Wordmark } from '../../brand/Wordmark';
import { Button } from '../../components/Button';
import { env } from '../../config';
import { useAccount } from '../../state/account';
import { syncTrainiqProfile } from './trainiqProfile';
import { useSettings } from '../../state/settings';
import { colors } from '../../theme';

/** Cada cuánto se sincroniza con la app abierta. */
const SYNC_EVERY_MS = 2 * 60_000;

/**
 * Puerta de entrada: sin sesión se pide iniciar sesión con Apple; con la
 * cuenta pendiente de aprobación o desactivada, se avisa. Tapa la app (va por
 * encima de la navegación) hasta que la cuenta está activa.
 */
export function AuthGate() {
  const db = useSQLiteContext();
  const status = useAccount((s) => s.status);
  const restoring = useAccount((s) => s.restoring);

  useEffect(() => {
    void useAccount.getState().init(db);
  }, [db]);

  // Sincroniza al volver a la app y cada poco mientras está abierta.
  useEffect(() => {
    if (status !== 'active') return;
    const sync = () => {
      void useAccount.getState().sync(db);
      // FTP, peso y FC desde Trainiq (si está conectado); sin red, se reintenta luego.
      syncTrainiqProfile(db).catch(() => undefined);
    };
    syncTrainiqProfile(db).catch(() => undefined);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && sync());
    const timer = setInterval(() => AppState.currentState === 'active' && sync(), SYNC_EVERY_MS);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [status, db]);

  if (status === 'active' && !restoring) return null;
  return (
    <View style={StyleSheet.absoluteFill}>
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <Logo size={84} />
            <Wordmark size={30} />
          </View>
          {status === 'loading' ? null : restoring ? <Restoring /> : status === 'signedOut' ? <SignIn /> : <Blocked />}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function Restoring() {
  return (
    <View style={styles.card}>
      <ActivityIndicator color={colors.accent} />
      <Text style={styles.title}>Recuperando tus datos…</Text>
      <Text style={styles.dim}>Actividades, rutas, entrenos y ajustes guardados en tu servidor.</Text>
    </View>
  );
}

function SignIn() {
  const db = useSQLiteContext();
  const saved = useSettings((s) => s.settings.backendUrl);
  const [url, setUrl] = useState(saved || env.backendUrl);
  const [appleOk, setAppleOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void AppleAuthentication.isAvailableAsync().then(setAppleOk);
  }, []);

  const signIn = async () => {
    const u = url.trim().replace(/\/+$/, '');
    if (!/^https:\/\/[^\s/]+/.test(u)) return setError('Escribe la dirección del servidor, empezando por https://');
    setError(null);
    try {
      const cred = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      });
      if (!cred.identityToken) throw new Error('Apple no devolvió el token');
      const fullName = cred.fullName ? AppleAuthentication.formatFullName(cred.fullName) || null : null;
      setBusy(true);
      await useAccount.getState().signIn(db, u, cred.identityToken, fullName);
    } catch (e) {
      if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Inicia sesión</Text>
      <Text style={styles.dim}>
        Tus actividades, rutas, entrenos y ajustes se guardan en tu servidor: si cambias de móvil o reinstalas la app, no se pierden.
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
      {busy && <ActivityIndicator color={colors.accent} />}
      {error && <Text style={styles.error}>{error}</Text>}
      <Text style={styles.hint}>El servidor funciona en la red de casa o con la VPN activa.</Text>
    </View>
  );
}

function Blocked() {
  const db = useSQLiteContext();
  const status = useAccount((s) => s.status);
  const user = useAccount((s) => s.user);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{status === 'pending' ? 'Cuenta pendiente de aprobación' : 'Cuenta desactivada'}</Text>
      <Text style={styles.dim}>
        {status === 'pending'
          ? `Has entrado como ${user?.name || user?.email || 'usuario nuevo'}. El administrador tiene que aprobar tu cuenta antes de que puedas usar la app.`
          : 'El administrador ha desactivado tu cuenta.'}
      </Text>
      <Button title="Comprobar de nuevo" onPress={() => void run(() => useAccount.getState().refresh(db))} disabled={busy} />
      <Button title="Cerrar sesión" variant="ghost" onPress={() => void run(() => useAccount.getState().signOut(db))} disabled={busy} />
      {busy && <ActivityIndicator color={colors.accent} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 22 },
  brand: { alignItems: 'center', gap: 10 },
  card: { backgroundColor: colors.surface, borderRadius: 16, padding: 18, gap: 12, width: '100%', maxWidth: 440 },
  title: { color: colors.text, fontWeight: '800', fontSize: 18, textAlign: 'center' },
  dim: { color: colors.textDim, fontSize: 13, textAlign: 'center' },
  hint: { color: colors.textDim, fontSize: 12, textAlign: 'center', opacity: 0.8 },
  label: { color: colors.textDim, fontSize: 12, fontWeight: '700' },
  input: { backgroundColor: colors.surfaceAlt, color: colors.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  apple: { height: 46, width: '100%' },
  error: { color: colors.danger, fontWeight: '600', textAlign: 'center' },
});
