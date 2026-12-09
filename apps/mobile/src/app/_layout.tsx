import { Stack, ThemeProvider, DarkTheme } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Alert, Animated, Share, StyleSheet } from 'react-native';
import { LoadingScreen } from '../brand/LoadingScreen';
import { RideRecovery } from '../features/ride/RideRecovery';
import { formatError, installGlobalErrorHandler, takeLastError } from '../diagnostics/errors';
import { ErrorScreen } from '../diagnostics/ErrorScreen';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DATABASE_NAME, initDatabase } from '../db/init';
import { AuthGate } from '../features/account/AuthGate';
import { colors } from '../theme';
import { useOtaUpdates } from '../util/updates';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.surface, primary: colors.accent },
};

// El splash nativo (logo sobre fondo violeta) se mantiene hasta que se dibuja
// la pantalla de carga, que es su continuación con las letras y "Cargando".
void SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: true, duration: 250 });

/** Tiempo mínimo que se ve la pantalla de carga (que no sea sólo un parpadeo). */
const MIN_LOADING_MS = 1400;

/** Avisa cuando la base de datos ya está lista (se monta dentro del SQLiteProvider). */
function Ready({ onReady }: { onReady(): void }) {
  useEffect(onReady, [onReady]);
  return null;
}

/** Pantalla de carga por encima de todo; se desvanece al terminar. */
function LoadingOverlay({ ready }: { ready: boolean }) {
  const opacity = useRef(new Animated.Value(1)).current;
  const [start] = useState(() => Date.now());
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(
      () => Animated.timing(opacity, { toValue: 0, duration: 350, useNativeDriver: true }).start(() => setGone(true)),
      Math.max(0, MIN_LOADING_MS - (Date.now() - start)),
    );
    return () => clearTimeout(t);
  }, [ready, opacity, start]);
  if (gone) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents={ready ? 'none' : 'auto'}>
      <LoadingScreen onShown={() => SplashScreen.hide()} />
    </Animated.View>
  );
}

// Errores de JavaScript: se guardan antes de que la app se cierre.
installGlobalErrorHandler();

/** Las pantallas que fallan al dibujarse muestran el error en lugar de cerrar la app. */
export const ErrorBoundary = ErrorScreen;

export default function RootLayout() {
  const insets = useSafeAreaInsets();
  const [dbReady, setDbReady] = useState(false);
  const markReady = useRef(() => setDbReady(true)).current;
  useOtaUpdates();

  // Si la última vez se cerró por un error, mostrarlo y permitir compartirlo.
  useEffect(() => {
    const last = takeLastError();
    if (!last) return;
    const text = formatError(last);
    Alert.alert('La app se cerró por un error', last.message, [
      { text: 'Cerrar', style: 'cancel' },
      { text: 'Compartir', onPress: () => void Share.share({ message: text }) },
    ]);
  }, []);
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <Suspense fallback={null}>
        <SQLiteProvider databaseName={DATABASE_NAME} onInit={initDatabase} useSuspense>
          <Ready onReady={markReady} />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.surface },
              headerTintColor: colors.text,
              // Botón de volver sólo con la flecha (sin texto; iOS ponía "(tabs)").
              headerBackButtonDisplayMode: 'minimal',
              // La cabecera ya respeta la barra de estado; el resto de bordes, aquí.
              contentStyle: {
                backgroundColor: colors.bg,
                paddingBottom: insets.bottom,
                paddingLeft: insets.left,
                paddingRight: insets.right,
              },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'MapRide' }} />
            <Stack.Screen name="route/[id]" options={{ title: 'Ruta' }} />
            <Stack.Screen
              name="ride/[id]"
              options={{ headerShown: false, gestureEnabled: false, contentStyle: { backgroundColor: '#000' } }}
            />
            <Stack.Screen name="activities" options={{ title: 'Actividades' }} />
            <Stack.Screen name="activity/[id]" options={{ title: 'Actividad' }} />
            <Stack.Screen name="settings" options={{ title: 'Ajustes' }} />
            <Stack.Screen name="devices" options={{ title: 'Dispositivos' }} />
            <Stack.Screen name="claude" options={{ title: 'Conectar con Claude' }} />
            <Stack.Screen name="workout/[id]" options={{ title: 'Entreno' }} />
            <Stack.Screen name="route/round-trip" options={{ title: 'Ruta desde mi ubicación' }} />
            <Stack.Screen name="workout/editor" options={{ title: 'Crear entreno' }} />
            <Stack.Screen name="plan/[id]" options={{ title: 'Plan' }} />
            <Stack.Screen name="garmin" options={{ title: 'Cuenta y Garmin' }} />
            <Stack.Screen name="trainiq" options={{ title: 'Trainiq' }} />
            <Stack.Screen name="garmin-courses" options={{ title: 'Recorridos de Garmin' }} />
            <Stack.Screen name="usuarios" options={{ title: 'Usuarios' }} />
            <Stack.Screen name="logros" options={{ title: 'Logros y trofeos' }} />
            <Stack.Screen name="personalizacion" options={{ title: 'Personalización' }} />
          </Stack>
          <AuthGate />
          <RideRecovery />
        </SQLiteProvider>
      </Suspense>
      <LoadingOverlay ready={dbReady} />
    </ThemeProvider>
  );
}
