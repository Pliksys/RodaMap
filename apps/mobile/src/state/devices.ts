import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';
import { SensorHub, SERVICE, uuidEquals } from '@mapride/core';
import type { Peripheral } from 'react-native-ble-manager';
import { BleManager, probeServices } from '../ble/ble';
import type { ConnectionStatus } from '../ble/connection';
import { FtmsTrainer, HeartRateMonitor, PowerMeter, type DeviceKind, type TrainerDevice } from '../ble/devices';
import { getSetting, setSetting } from '../db/settings';

export type DeviceRole = 'trainer' | 'hr';

export interface SavedDevice {
  id: string;
  name: string;
  kind: DeviceKind;
}

/** Lecturas de todos los sensores reales (una instancia para toda la app). */
export const sensorHub = new SensorHub(3000);

let trainer: TrainerDevice | null = null;
let heartRate: HeartRateMonitor | null = null;

/** Rodillo conectado (o null). Lo usa la sesión de rodaje. */
export const getTrainer = (): TrainerDevice | null =>
  trainer && trainer.connection.status === 'connected' ? trainer : null;

const KEY = 'savedDevices';

interface DevicesState {
  saved: Record<DeviceRole, SavedDevice | null>;
  status: Record<DeviceRole, ConnectionStatus>;
  error: Record<DeviceRole, string | null>;
  load(db: SQLiteDatabase): Promise<void>;
  /** Conecta los dispositivos guardados (al abrir la app o una sesión). */
  connectSaved(): Promise<void>;
  pair(db: SQLiteDatabase, role: DeviceRole, p: Peripheral): Promise<void>;
  forget(db: SQLiteDatabase, role: DeviceRole): Promise<void>;
}

/** Tipo de dispositivo según los servicios que anuncia (FTMS manda sobre potencia). */
export function kindFromAdvertising(p: Peripheral): DeviceKind | null {
  const uuids = p.advertising?.serviceUUIDs ?? [];
  const has = (s: string) => uuids.some((u) => uuidEquals(u, s));
  if (has(SERVICE.fitnessMachine)) return 'ftms';
  if (has(SERVICE.cyclingPower)) return 'power';
  if (has(SERVICE.heartRate)) return 'hr';
  return null;
}

export class IncompatibleDeviceError extends Error {}

/**
 * Tipo del dispositivo para un rol. Si el anuncio no lo dice, se conecta y
 * se miran los servicios reales.
 */
async function resolveKind(role: DeviceRole, p: Peripheral): Promise<DeviceKind> {
  const adv = kindFromAdvertising(p);
  if (role === 'hr' && adv === 'hr') return 'hr';
  if (role === 'trainer' && (adv === 'ftms' || adv === 'power')) return adv;
  const services = await probeServices(p.id);
  const has = (s: string) => services.some((u) => uuidEquals(u, s));
  const reject = async (msg: string): Promise<never> => {
    await BleManager.disconnect(p.id).catch(() => undefined);
    throw new IncompatibleDeviceError(msg);
  };
  if (role === 'hr') {
    if (has(SERVICE.heartRate)) return 'hr';
    return reject(`${deviceName(p)} no tiene el servicio de pulso estándar.`);
  }
  if (has(SERVICE.fitnessMachine)) return 'ftms';
  if (has(SERVICE.cyclingPower)) return 'power';
  return reject(
    `${deviceName(p)} no ofrece FTMS ni Cycling Power. Si es tu rodillo, mira en nRF Connect qué servicios tiene.`,
  );
}

export const deviceName = (p: Peripheral): string =>
  p.name || p.advertising?.localName || `Dispositivo ${p.id.slice(-5)}`;

export const useDevices = create<DevicesState>((set, get) => {
  const setStatus = (role: DeviceRole, s: ConnectionStatus, err: string | null) =>
    set((st) => ({ status: { ...st.status, [role]: s }, error: { ...st.error, [role]: err } }));

  async function open(role: DeviceRole, d: SavedDevice): Promise<void> {
    if (role === 'trainer') {
      if (trainer?.id === d.id && trainer.connection.status !== 'disconnected') return;
      await trainer?.connection.disconnect();
      sensorHub.clear('power');
      sensorHub.clear('cadence');
      trainer = d.kind === 'ftms' ? new FtmsTrainer(d.id, d.name, sensorHub) : new PowerMeter(d.id, d.name, sensorHub);
      const t = trainer;
      t.connection.onStatus((s) => setStatus('trainer', s, t.connection.lastError));
      await t.connection.connect();
    } else {
      if (heartRate?.id === d.id && heartRate.connection.status !== 'disconnected') return;
      await heartRate?.connection.disconnect();
      sensorHub.clear('heartRate');
      heartRate = new HeartRateMonitor(d.id, d.name, sensorHub);
      const h = heartRate;
      h.connection.onStatus((s) => setStatus('hr', s, h.connection.lastError));
      await h.connection.connect();
    }
  }

  return {
    saved: { trainer: null, hr: null },
    status: { trainer: 'disconnected', hr: 'disconnected' },
    error: { trainer: null, hr: null },

    async load(db) {
      const saved = await getSetting<Record<DeviceRole, SavedDevice | null>>(db, KEY);
      if (saved) set({ saved: { trainer: saved.trainer ?? null, hr: saved.hr ?? null } });
    },

    async connectSaved() {
      const { saved } = get();
      await Promise.all(
        (Object.keys(saved) as DeviceRole[]).map(async (role) => {
          const d = saved[role];
          if (!d) return;
          try {
            await open(role, d);
          } catch (e) {
            setStatus(role, 'error', e instanceof Error ? e.message : String(e));
          }
        }),
      );
    },

    async pair(db, role, p) {
      const kind = await resolveKind(role, p);
      const d: SavedDevice = { id: p.id, name: deviceName(p), kind };
      const saved = { ...get().saved, [role]: d };
      set({ saved });
      await setSetting(db, KEY, saved);
      await open(role, d);
    },

    async forget(db, role) {
      if (role === 'trainer') {
        await trainer?.connection.disconnect();
        trainer = null;
        sensorHub.clear('power');
        sensorHub.clear('cadence');
      } else {
        await heartRate?.connection.disconnect();
        heartRate = null;
        sensorHub.clear('heartRate');
      }
      const saved = { ...get().saved, [role]: null };
      set({ saved });
      setStatus(role, 'disconnected', null);
      await setSetting(db, KEY, saved);
    },
  };
});

/** Información del rodillo FTMS conectado (para la pantalla de dispositivos). */
export function trainerInfo() {
  if (!trainer) return null;
  return trainer instanceof FtmsTrainer
    ? { kind: 'ftms' as const, capabilities: trainer.capabilities, powerRange: trainer.powerRange }
    : { kind: 'power' as const, capabilities: trainer.capabilities, powerRange: null };
}

/** Diagnóstico del pulsómetro: si llegan paquetes y qué valor traen. */
export function heartRateDiagnostics() {
  return heartRate ? { lastPacketAt: heartRate.lastPacketAt, lastRawBpm: heartRate.lastRawBpm } : null;
}

/** Acceso directo al rodillo para pruebas manuales en la pantalla de dispositivos. */
export const getTrainerDevice = (): TrainerDevice | null => trainer;
