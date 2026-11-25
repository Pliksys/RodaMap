/** UUIDs de Bluetooth SIG usados por MapRide. */

const BASE = '-0000-1000-8000-00805f9b34fb';

/** UUID de 16 bits ('1826') → forma completa de 128 bits en minúsculas. */
export const fullUuid = (short16: string): string => `0000${short16.toLowerCase()}${BASE}`;

/**
 * Compara UUIDs aceptando forma corta (iOS suele dar '2AD2') y larga
 * (Android da '00002ad2-0000-1000-8000-00805f9b34fb').
 */
export function uuidEquals(a: string, b: string): boolean {
  const norm = (u: string) => {
    const s = u.toLowerCase();
    if (s.length === 4) return fullUuid(s);
    if (s.length === 8) return `${s}${BASE}`;
    return s;
  };
  return norm(a) === norm(b);
}

export const SERVICE = {
  fitnessMachine: '1826',
  cyclingPower: '1818',
  heartRate: '180d',
  deviceInformation: '180a',
} as const;

export const CHAR = {
  // Fitness Machine
  fitnessMachineFeature: '2acc',
  indoorBikeData: '2ad2',
  trainingStatus: '2ad3',
  supportedResistanceRange: '2ad6',
  supportedPowerRange: '2ad8',
  fitnessMachineControlPoint: '2ad9',
  fitnessMachineStatus: '2ada',
  // Cycling Power
  cyclingPowerMeasurement: '2a63',
  // Heart Rate
  heartRateMeasurement: '2a37',
  // Device Information
  manufacturerName: '2a29',
  modelNumber: '2a24',
} as const;
