import * as Application from 'expo-application';
import Constants from 'expo-constants';

/** Versión visible (p. ej. "0.1.1") y número de compilación de la tienda/TestFlight. */
export const appVersion = (): string => Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '?';
export const appBuild = (): string => Application.nativeBuildVersion ?? '?';
export const appVersionLabel = (): string => `${appVersion()} (${appBuild()})`;
