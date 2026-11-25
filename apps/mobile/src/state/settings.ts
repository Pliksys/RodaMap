import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';
import { DEFAULT_PHYSICS, type BikePhysicsParams } from '@mapride/core';
import { getSetting, setSetting } from '../db/settings';

export type MapStyleId = 'satellite' | 'streets';

export interface AppSettings {
  riderMassKg: number;
  bikeMassKg: number;
  cda: number;
  crr: number;
  drivetrainEfficiency: number;
  /** true: densidad del aire según altitud; false: valor fijo `airDensity`. */
  airDensityFromAltitude: boolean;
  airDensity: number;
  temperatureC: number;
  ftpW: number;
  restHr: number;
  maxHr: number;
  mapStyle: MapStyleId;
  /** Clave de MapTiler; si está vacía se usa EXPO_PUBLIC_MAPTILER_KEY. */
  maptilerKey: string;
  cameraZoom: number;
  cameraPitch: number;
  simDefaultPowerW: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  riderMassKg: DEFAULT_PHYSICS.riderMassKg,
  bikeMassKg: DEFAULT_PHYSICS.bikeMassKg,
  cda: DEFAULT_PHYSICS.cda,
  crr: DEFAULT_PHYSICS.crr,
  drivetrainEfficiency: DEFAULT_PHYSICS.drivetrainEfficiency,
  airDensityFromAltitude: true,
  airDensity: DEFAULT_PHYSICS.airDensity,
  temperatureC: 18,
  ftpW: 250,
  restHr: 55,
  maxHr: 185,
  mapStyle: 'satellite',
  maptilerKey: '',
  cameraZoom: 16.5,
  cameraPitch: 50,
  simDefaultPowerW: 180,
};

const KEY = 'appSettings';

interface SettingsState {
  settings: AppSettings;
  loaded: boolean;
  load(db: SQLiteDatabase): Promise<void>;
  update(db: SQLiteDatabase, patch: Partial<AppSettings>): Promise<void>;
}

export const useSettings = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  async load(db) {
    const stored = await getSetting<Partial<AppSettings>>(db, KEY);
    set({ settings: { ...DEFAULT_SETTINGS, ...stored }, loaded: true });
  },
  async update(db, patch) {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    await setSetting(db, KEY, settings);
  },
}));

export function physicsFromSettings(s: AppSettings): BikePhysicsParams {
  return {
    ...DEFAULT_PHYSICS,
    riderMassKg: s.riderMassKg,
    bikeMassKg: s.bikeMassKg,
    cda: s.cda,
    crr: s.crr,
    drivetrainEfficiency: s.drivetrainEfficiency,
    airDensity: s.airDensity,
  };
}
