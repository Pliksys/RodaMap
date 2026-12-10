import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';
import { DEFAULT_PHYSICS, type BikePhysicsParams, type ResistanceSettings } from '@mapride/core';
import { getSetting, setSetting } from '../db/settings';

/** satellite = satélite limpio (sin nombres); hybrid = satélite con calles y pueblos. */
export type MapStyleId = 'satellite' | 'hybrid' | 'streets';

export interface AppSettings {
  /** Nombre que se muestra en Inicio y Perfil. */
  riderName: string;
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
  /** Motor del mapa al rodar: MapLibre (MapTiler/OpenFreeMap) o Apple Maps (solo iOS). */
  mapEngine: 'maplibre' | 'apple';
  /** Clave de MapTiler; si está vacía se usa EXPO_PUBLIC_MAPTILER_KEY. */
  maptilerKey: string;
  cameraZoom: number;
  cameraPitch: number;
  simDefaultPowerW: number;
  /** Dificultad del modo simulación del rodillo (0–100 %). */
  trainerDifficultyPct: number;
  /** Aplicar las bajadas en el rodillo (si no, se envían como llano). */
  trainerApplyDescents: boolean;
  /** Mostrar la potencia promediada a 3 s. */
  smoothPower: boolean;
  /** Empezar la sesión sola al pedalear (con rodillo real). */
  autoStart: boolean;
  /** Segundos sin potencia para la pausa automática (0 = desactivada). */
  autoPauseSeconds: number;
  /** Vuelta automática cada tantos km (0 = desactivada: vueltas del circuito). */
  autoLapKm: number;
  /** Color del maillot del ciclista en el mapa. */
  jerseyColor: string;
  /** Método de las zonas de pulso: % FC máxima o Karvonen (reserva). */
  hrZoneMethod: 'max' | 'karvonen';
  /** Relieve sombreado sobre el mapa. */
  mapHillshade: boolean;
  /** Ruta coloreada por pendiente (si no, un solo color). */
  mapGradeColors: boolean;
  /** Con Trainiq conectado, copiar su FTP, peso y FC máxima y en reposo. */
  trainiqProfile: boolean;
  /** Última vez que se copiaron los datos de Trainiq (ms; 0 = nunca). */
  trainiqProfileAt: number;
  /** Mapa de calles: iconos de comercios, bares, parkings… */
  mapPois: boolean;
  /** Mapa de calles: edificios en 3D (si no, planos). */
  mapBuildings3d: boolean;
  /** Cámara que se acerca e inclina en las subidas y se aleja a alta velocidad. */
  dynamicCamera: boolean;
  /** Competir contra tu mejor vez en la ruta. */
  ghostEnabled: boolean;
  /** Dirección del servidor de MapRide (backend), p. ej. https://mapride.midominio.com. */
  backendUrl: string;
  /** Subir cada actividad a Garmin Connect al guardarla. */
  garminAutoUpload: boolean;
  /** Media de potencia en pantalla al rodar (s). */
  powerAvgS: 3 | 10;
  /** Datos del panel al rodar, además de la potencia. */
  rideFields: RideField[];
  /** Vista del mapa al rodar: desde arriba o inclinada. */
  mapView: 'top' | 'tilted';
  /** Avatar del usuario (el maillot es `jerseyColor`). */
  avatar: AvatarConfig;
  /** Fecha hasta la que se han visto los logros (para marcar los nuevos). */
  awardsSeenAt: number;
}

export type RideField = 'speed' | 'hr' | 'cadence' | 'avgPower' | 'maxPower' | 'wkg' | 'kj' | 'avgSpeed' | 'distance' | 'lapTime';

export const RIDE_FIELD_LABELS: Record<RideField, string> = {
  speed: 'Velocidad',
  hr: 'Pulso',
  cadence: 'Cadencia',
  avgPower: 'Potencia media',
  maxPower: 'Potencia máxima',
  wkg: 'W/kg',
  kj: 'Trabajo (kJ ≈ kcal)',
  avgSpeed: 'Velocidad media',
  distance: 'Distancia',
  lapTime: 'Tiempo de vuelta',
};

export interface AvatarConfig {
  skin: string;
  helmet: string;
  glasses: 'none' | 'sport' | 'round';
  lens: string;
  beard: 'none' | 'short' | 'full';
  hair: string;
  background: string;
}

export const DEFAULT_AVATAR: AvatarConfig = {
  skin: '#e0ac69',
  helmet: '#f4f2ff',
  glasses: 'sport',
  lens: '#8b5cf6',
  beard: 'none',
  hair: '#3b2a20',
  background: '#4c1d95',
};

export const DEFAULT_SETTINGS: AppSettings = {
  riderName: '',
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
  mapEngine: 'maplibre',
  maptilerKey: '',
  cameraZoom: 16.5,
  cameraPitch: 50,
  simDefaultPowerW: 180,
  trainerDifficultyPct: 50,
  trainerApplyDescents: true,
  smoothPower: true,
  autoStart: true,
  autoPauseSeconds: 10,
  autoLapKm: 0,
  jerseyColor: '#ff7a1a',
  hrZoneMethod: 'max',
  mapHillshade: true,
  mapGradeColors: true,
  trainiqProfile: true,
  trainiqProfileAt: 0,
  mapPois: false,
  mapBuildings3d: false,
  dynamicCamera: true,
  ghostEnabled: true,
  backendUrl: '',
  garminAutoUpload: true,
  powerAvgS: 3,
  rideFields: ['speed', 'hr', 'cadence'],
  mapView: 'top',
  avatar: DEFAULT_AVATAR,
  awardsSeenAt: 0,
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
    set({ settings: { ...DEFAULT_SETTINGS, ...stored, avatar: { ...DEFAULT_AVATAR, ...stored?.avatar } }, loaded: true });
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

/** Parámetros que se envían al rodillo en modo simulación. */
export function resistanceFromSettings(s: AppSettings): ResistanceSettings {
  return {
    difficulty: s.trainerDifficultyPct / 100,
    applyDescents: s.trainerApplyDescents,
    crr: s.crr,
    // Cw = ½·ρ·CdA (kg/m), con la densidad configurada.
    cwKgPerM: 0.5 * s.airDensity * s.cda,
  };
}

/** Perfil de pulso para calcular zonas. */
export const hrProfileFromSettings = (s: AppSettings) => ({ maxHr: s.maxHr, restHr: s.restHr, method: s.hrZoneMethod });
