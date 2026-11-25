import { Stack, ThemeProvider, DarkTheme } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';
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
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" hidden />
      <Suspense fallback={<Loading />}>
        <SQLiteProvider databaseName={DATABASE_NAME} onInit={initDatabase} useSuspense>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.surface },
              headerTintColor: colors.text,
              contentStyle: { backgroundColor: colors.bg },
            }}
          >
            <Stack.Screen name="index" options={{ title: 'MapRide' }} />
            <Stack.Screen name="route/[id]" options={{ title: 'Ruta' }} />
            <Stack.Screen name="ride/[id]" options={{ headerShown: false, gestureEnabled: false }} />
            <Stack.Screen name="activities" options={{ title: 'Actividades' }} />
            <Stack.Screen name="activity/[id]" options={{ title: 'Actividad' }} />
            <Stack.Screen name="settings" options={{ title: 'Ajustes' }} />
          </Stack>
        </SQLiteProvider>
      </Suspense>
    </ThemeProvider>
  );
}
