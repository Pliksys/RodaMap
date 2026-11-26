import { File, Paths } from 'expo-file-system';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Diagnóstico de errores: guarda el último error fatal en un archivo para
 * poder mostrarlo (y compartirlo) en el siguiente arranque, ya que en las
 * versiones de TestFlight/APK un error de JavaScript cierra la app sin más.
 */

const file = () => new File(Paths.document, 'last-error.json');

export interface StoredError {
  message: string;
  stack?: string;
  fatal: boolean;
  at: string;
  version: string;
  platform: string;
}

export function describeError(error: unknown, fatal: boolean): StoredError {
  const e = error instanceof Error ? error : new Error(String(error));
  return {
    message: e.message,
    stack: e.stack?.split('\n').slice(0, 25).join('\n'),
    fatal,
    at: new Date().toISOString(),
    version: `${Constants.expoConfig?.version ?? '?'} (${Constants.nativeBuildVersion ?? '?'})`,
    platform: `${Platform.OS} ${Platform.Version}`,
  };
}

export function saveError(info: StoredError): void {
  try {
    const f = file();
    if (!f.exists) f.create();
    f.writeSync(JSON.stringify(info));
  } catch {
    // si no se puede guardar, no hay más que hacer
  }
}

/** Lee y borra el último error guardado. */
export function takeLastError(): StoredError | null {
  try {
    const f = file();
    if (!f.exists) return null;
    const info = JSON.parse(f.textSync()) as StoredError;
    f.delete();
    return info;
  } catch {
    return null;
  }
}

export const formatError = (e: StoredError): string =>
  `MapRide ${e.version} · ${e.platform} · ${e.at}\n${e.fatal ? 'FATAL' : 'Error'}: ${e.message}\n\n${e.stack ?? ''}`;

type Handler = (error: unknown, isFatal?: boolean) => void;
interface ErrorUtilsLike {
  getGlobalHandler(): Handler;
  setGlobalHandler(h: Handler): void;
}

let installed = false;

/** Intercepta los errores globales de JavaScript para guardarlos antes del cierre. */
export function installGlobalErrorHandler(): void {
  const eu = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
  if (installed || !eu) return;
  installed = true;
  const previous = eu.getGlobalHandler();
  eu.setGlobalHandler((error, isFatal) => {
    saveError(describeError(error, !!isFatal));
    previous(error, isFatal);
  });
}
