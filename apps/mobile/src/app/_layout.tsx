import { Stack, ThemeProvider, DarkTheme } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { Suspense, useEffect } from 'react';
import { ActivityIndicator, Alert, Share, View } from 'react-native';
import { formatError, installGlobalErrorHandler, takeLastError } from '../diagnostics/errors';
import { ErrorScreen } from '../diagnostics/ErrorScreen';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DATABASE_NAME, initDatabase } from '../db/init';
import { colors } from '../theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.surface, primary: colors.accent },
};

function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
      <ActivityIndicator color={colors.accent} size="large" />
    </View>
  );
}

// Errores de JavaScript: se guardan antes de que la app se cierre.
installGlobalErrorHandler();

/** Las pantallas que fallan al dibujarse muestran el error en lugar de cerrar la app. */
export const ErrorBoundary = ErrorScreen;

export default function RootLayout() {
  const insets = useSafeAreaInsets();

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
      <Suspense fallback={<Loading />}>
        <SQLiteProvider databaseName={DATABASE_NAME} onInit={initDatabase} useSuspense>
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
            <Stack.Screen name="workout/[id]" options={{ title: 'Entreno' }} />
            <Stack.Screen name="route/round-trip" options={{ title: 'Ruta desde mi ubicación' }} />
            <Stack.Screen name="workout/editor" options={{ title: 'Crear entreno' }} />
            <Stack.Screen name="plan/[id]" options={{ title: 'Plan' }} />
          </Stack>
        </SQLiteProvider>
      </Suspense>
    </ThemeProvider>
  );
}
