import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

/**
 * Versión visible (p. ej. "0.1.1") y número de compilación de la tienda/TestFlight. Con una
 * actualización en caliente (EAS Update), la versión es la de la actualización, no la del
 * binario instalado.
 */
const otaActive = () => Updates.isEnabled && !Updates.isEmbeddedLaunch;
export const appVersion = (): string =>
  (otaActive() ? Constants.expoConfig?.version : null) ?? Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '?';
export const appBuild = (): string => Application.nativeBuildVersion ?? '?';
export const appVersionLabel = (): string => {
  const when = otaActive() && Updates.createdAt ? ` · act. ${Updates.createdAt.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}` : '';
  return `${appVersion()} (${appBuild()})${when}`;
};
