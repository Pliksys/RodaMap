import { Stack, ThemeProvider, DarkTheme } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';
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

export default function RootLayout() {
  const insets = useSafeAreaInsets();
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <Suspense fallback={<Loading />}>
        <SQLiteProvider databaseName={DATABASE_NAME} onInit={initDatabase} useSuspense>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.surface },
              headerTintColor: colors.text,
              // La cabecera ya respeta la barra de estado; el resto de bordes, aquí.
              contentStyle: {
                backgroundColor: colors.bg,
                paddingBottom: insets.bottom,
                paddingLeft: insets.left,
                paddingRight: insets.right,
              },
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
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
            <Stack.Screen name="workout/editor" options={{ title: 'Crear entreno' }} />
          </Stack>
        </SQLiteProvider>
      </Suspense>
    </ThemeProvider>
  );
}
