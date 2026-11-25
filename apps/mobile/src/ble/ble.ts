import { PermissionsAndroid, Platform } from 'react-native';
import BleManager, {
  BleScanMode,
  BleState,
  type BleManagerDidUpdateValueForCharacteristicEvent,
  type Peripheral,
} from 'react-native-ble-manager';
import { fullUuid, SERVICE } from '@mapride/core';

/**
 * Acceso de bajo nivel a Bluetooth LE: arranque, permisos, estado, escaneo
 * y enrutado de notificaciones por dispositivo.
 */

let started: Promise<void> | null = null;

export function ensureStarted(): Promise<void> {
  started ??= BleManager.start({ showAlert: false }).catch((e) => {
    started = null;
    throw e;
  });
  return started;
}

export class BleUnavailableError extends Error {}

/** Pide los permisos necesarios (Android 12+: escanear y conectar; antes: ubicación). */
export async function ensurePermissions(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const api = Number(Platform.Version);
  const perms =
    api >= 31
      ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
      : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const res = await PermissionsAndroid.requestMultiple(perms);
  const denied = perms.filter((p) => res[p] !== PermissionsAndroid.RESULTS.GRANTED);
  if (denied.length > 0) {
    throw new BleUnavailableError(
      api >= 31
        ? 'Sin permiso de "Dispositivos cercanos": actívalo en Ajustes de Android → Aplicaciones → MapRide.'
        : 'Sin permiso de ubicación (Android lo exige para buscar dispositivos Bluetooth).',
    );
  }
}

/** Arranca el gestor, pide permisos y comprueba que el Bluetooth esté encendido. */
export async function ensureReady(): Promise<void> {
  await ensurePermissions();
  await ensureStarted();
  let state = await BleManager.checkState();
  if (state !== BleState.On && Platform.OS === 'android') {
    try {
      await BleManager.enableBluetooth();
      state = await BleManager.checkState();
    } catch {
      // el usuario lo ha rechazado
    }
  }
  if (state !== BleState.On && state !== BleState.Unknown) {
    throw new BleUnavailableError('El Bluetooth está apagado. Enciéndelo y vuelve a intentarlo.');
  }
}

export const SCAN_SERVICES = [SERVICE.fitnessMachine, SERVICE.cyclingPower, SERVICE.heartRate].map(fullUuid);

export interface ScanHandle {
  stop(): void;
}

/** Busca dispositivos que anuncien alguno de los servicios dados durante `seconds`. */
export async function scan(
  serviceUuids: string[],
  seconds: number,
  onFound: (p: Peripheral) => void,
  onEnd: () => void,
): Promise<ScanHandle> {
  await ensureReady();
  const found = BleManager.onDiscoverPeripheral((p) => onFound(p));
  const stopped = BleManager.onStopScan(() => {
    found.remove();
    stopped.remove();
    onEnd();
  });
  await BleManager.scan({ serviceUUIDs: serviceUuids, seconds, allowDuplicates: false, scanMode: BleScanMode.LowLatency });
  return {
    stop: () => {
      void BleManager.stopScan();
    },
  };
}

/**
 * Conecta y devuelve los UUID de servicio del dispositivo. Sirve para
 * identificar aparatos que no anuncian sus servicios en el escaneo
 * (muchos rodillos sólo anuncian su nombre).
 */
export async function probeServices(peripheralId: string): Promise<string[]> {
  await ensureReady();
  await BleManager.connect(peripheralId);
  const info = await BleManager.retrieveServices(peripheralId);
  return [...(info.services ?? []).map((s) => s.uuid), ...(info.serviceUUIDs ?? [])];
}

type ValueListener = (e: BleManagerDidUpdateValueForCharacteristicEvent) => void;
type DisconnectListener = () => void;

const valueListeners = new Map<string, Set<ValueListener>>();
const disconnectListeners = new Map<string, Set<DisconnectListener>>();
let routed = false;

/** Un único suscriptor nativo que reparte los eventos por id de dispositivo. */
function ensureRouting(): void {
  if (routed) return;
  routed = true;
  BleManager.onDidUpdateValueForCharacteristic((e) => {
    valueListeners.get(e.peripheral)?.forEach((l) => l(e));
  });
  BleManager.onDisconnectPeripheral((e) => {
    disconnectListeners.get(e.peripheral)?.forEach((l) => l());
  });
}

export function onValue(peripheralId: string, l: ValueListener): () => void {
  ensureRouting();
  const set = valueListeners.get(peripheralId) ?? new Set();
  set.add(l);
  valueListeners.set(peripheralId, set);
  return () => set.delete(l);
}

export function onDisconnect(peripheralId: string, l: DisconnectListener): () => void {
  ensureRouting();
  const set = disconnectListeners.get(peripheralId) ?? new Set();
  set.add(l);
  disconnectListeners.set(peripheralId, set);
  return () => set.delete(l);
}

export { BleManager };
