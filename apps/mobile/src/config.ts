/**
 * Configuración pública de la app. Las variables EXPO_PUBLIC_* se leen de
 * apps/mobile/.env (no versionado) al compilar. Ver .env.example.
 */
export const env = {
  maptilerKey: process.env.EXPO_PUBLIC_MAPTILER_KEY ?? '',
} as const;
