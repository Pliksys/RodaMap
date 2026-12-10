import { Encoder, Profile } from '@garmin/fitsdk';
import type { RideSample } from '../ride/ride-engine';
import { normalizedPower, workKj } from '../stats/power';
import { trainingStressScore } from '../stats/weekly';

/**
 * Genera un archivo .fit de actividad (ciclismo virtual) a partir de las
 * muestras a 1 Hz del RideEngine, con el SDK oficial de Garmin.
 * Garmin Connect, Strava y TrainingPeaks lo importan como "ciclismo virtual".
 */

export interface FitActivityInput {
  samples: readonly RideSample[];
  /** Incluir GPS virtual (false en entrenos sin mapa). */
  includePosition: boolean;
  ftpW?: number;
  name?: string;
  /** Peso del ciclista (kg), para las calorías se usa el trabajo mecánico. */
}

const SEMICIRCLES = 2 ** 31 / 180;
const FIT_EPOCH_MS = Date.UTC(1989, 11, 31, 0, 0, 0);
const toSemicircles = (deg: number) => Math.round(deg * SEMICIRCLES);

type FitMesg = Record<string, unknown>;

interface Agg {
  n: number;
  dist0: number;
  dist1: number;
  ascent: number;
  powerSum: number;
  powerN: number;
  maxPower: number;
  hrSum: number;
  hrN: number;
  maxHr: number;
  cadSum: number;
  cadN: number;
  maxCad: number;
  maxSpeed: number;
  movingS: number;
}

function aggregate(samples: readonly RideSample[]): Agg {
  const a: Agg = {
    n: samples.length,
    dist0: samples[0]?.distanceM ?? 0,
    dist1: samples.at(-1)?.distanceM ?? 0,
    ascent: 0,
    powerSum: 0,
    powerN: 0,
    maxPower: 0,
    hrSum: 0,
    hrN: 0,
    maxHr: 0,
    cadSum: 0,
    cadN: 0,
    maxCad: 0,
    maxSpeed: 0,
    movingS: Math.max(0, (samples.at(-1)?.elapsedS ?? 0) - (samples[0]?.elapsedS ?? 0)),
  };
  samples.forEach((s, i) => {
    if (i > 0) {
      const d = s.eleM - samples[i - 1]!.eleM;
      // Un salto de vuelta (fin → inicio) no es desnivel real.
      if (d > 0 && s.lap === samples[i - 1]!.lap) a.ascent += d;
    }
    if (s.powerW != null) {
      a.powerSum += s.powerW;
      a.powerN += 1;
      a.maxPower = Math.max(a.maxPower, s.powerW);
    }
    if (s.heartRateBpm != null) {
      a.hrSum += s.heartRateBpm;
      a.hrN += 1;
      a.maxHr = Math.max(a.maxHr, s.heartRateBpm);
    }
    if (s.cadenceRpm != null) {
      a.cadSum += s.cadenceRpm;
      a.cadN += 1;
      a.maxCad = Math.max(a.maxCad, s.cadenceRpm);
    }
    a.maxSpeed = Math.max(a.maxSpeed, s.speedMs);
  });
  return a;
}

function totals(samples: readonly RideSample[], ftpW: number | undefined): FitMesg {
  const a = aggregate(samples);
  const start = new Date(samples[0]!.timestampMs);
  const end = new Date(samples.at(-1)!.timestampMs);
  const elapsed = Math.max(0, (end.getTime() - start.getTime()) / 1000);
  const power = samples.map((s) => s.powerW);
  const np = normalizedPower(power);
  const m: FitMesg = {
    startTime: start,
    totalElapsedTime: elapsed,
    totalTimerTime: a.movingS,
    totalDistance: Math.max(0, a.dist1 - a.dist0),
    totalAscent: Math.round(a.ascent),
    maxSpeed: a.maxSpeed,
    enhancedMaxSpeed: a.maxSpeed,
    avgSpeed: a.movingS > 0 ? (a.dist1 - a.dist0) / a.movingS : 0,
    enhancedAvgSpeed: a.movingS > 0 ? (a.dist1 - a.dist0) / a.movingS : 0,
    totalWork: Math.round(workKj(power) * 1000),
    // Calorías ≈ kJ mecánicos (eficiencia ~24 % compensa 1 kcal = 4,184 kJ).
    totalCalories: Math.round(workKj(power)),
  };
  if (a.powerN) {
    m.avgPower = Math.round(a.powerSum / a.powerN);
    m.maxPower = a.maxPower;
  }
  if (np != null) m.normalizedPower = Math.round(np);
  if (a.hrN) {
    m.avgHeartRate = Math.round(a.hrSum / a.hrN);
    m.maxHeartRate = a.maxHr;
  }
  if (a.cadN) {
    m.avgCadence = Math.round(a.cadSum / a.cadN);
    m.maxCadence = a.maxCad;
  }
  if (ftpW && np != null) {
    m.intensityFactor = np / ftpW;
    m.trainingStressScore = trainingStressScore(a.movingS, np, ftpW);
    m.thresholdPower = ftpW;
  }
  return m;
}

export function encodeActivityFit(input: FitActivityInput): Uint8Array {
  const { samples, includePosition, ftpW } = input;
  if (samples.length < 2) throw new Error('No hay datos suficientes para generar el .fit');
  const enc = new Encoder();
  const put = (num: number | undefined, m: FitMesg) => enc.onMesg(num!, m as never);
  const M = Profile.MesgNum;
  const start = new Date(samples[0]!.timestampMs);
  const end = new Date(samples.at(-1)!.timestampMs);

  put(M.FILE_ID, { type: 'activity', manufacturer: 'development', product: 0, serialNumber: 4242, timeCreated: start });
  put(M.DEVICE_INFO, { timestamp: start, deviceIndex: 'creator', manufacturer: 'development', product: 0, serialNumber: 4242, softwareVersion: 1 });
  put(M.EVENT, { timestamp: start, event: 'timer', eventType: 'start', eventGroup: 0 });

  for (const s of samples) {
    const r: FitMesg = {
      timestamp: new Date(s.timestampMs),
      distance: s.distanceM,
      speed: s.speedMs,
      enhancedSpeed: s.speedMs,
      altitude: s.eleM,
      enhancedAltitude: s.eleM,
    };
    if (includePosition) {
      r.positionLat = toSemicircles(s.lat);
      r.positionLong = toSemicircles(s.lon);
    }
    if (s.powerW != null) r.power = Math.round(s.powerW);
    if (s.cadenceRpm != null) r.cadence = Math.round(s.cadenceRpm);
    if (s.heartRateBpm != null) r.heartRate = Math.round(s.heartRateBpm);
    put(M.RECORD, r);
  }

  put(M.EVENT, { timestamp: end, event: 'timer', eventType: 'stopAll', eventGroup: 0 });

  // Un lap por vuelta: la automática por distancia o, sin ella, la del circuito.
  const lapGroups: RideSample[][] = [];
  for (const s of samples) {
    const last = lapGroups.at(-1);
    if (!last || (last[0]!.split ?? last[0]!.lap) !== (s.split ?? s.lap)) lapGroups.push([s]);
    else last.push(s);
  }
  lapGroups.forEach((group, i) => {
    // Cada lap empieza donde terminó el anterior para no perder distancia.
    const seg = i > 0 ? [lapGroups[i - 1]!.at(-1)!, ...group] : group;
    if (seg.length < 2) return;
    put(M.LAP, {
      messageIndex: i,
      timestamp: new Date(seg.at(-1)!.timestampMs),
      event: 'lap',
      eventType: 'stop',
      lapTrigger: i === lapGroups.length - 1 ? 'sessionEnd' : 'distance',
      sport: 'cycling',
      subSport: 'virtualActivity',
      ...totals(seg, ftpW),
    });
  });

  put(M.SESSION, {
    messageIndex: 0,
    timestamp: end,
    event: 'session',
    eventType: 'stop',
    sport: 'cycling',
    subSport: 'virtualActivity',
    firstLapIndex: 0,
    numLaps: Math.max(1, lapGroups.filter((g, i) => (i > 0 ? g.length + 1 : g.length) >= 2).length),
    trigger: 'activityEnd',
    ...totals(samples, ftpW),
  });
  put(M.ACTIVITY, {
    timestamp: end,
    totalTimerTime: aggregate(samples).movingS,
    numSessions: 1,
    type: 'manual',
    event: 'activity',
    eventType: 'stop',
    // Hora local en segundos desde la época FIT (1989-12-31 00:00 UTC).
    localTimestamp: Math.round((end.getTime() - end.getTimezoneOffset() * 60_000 - FIT_EPOCH_MS) / 1000),
  });
  return enc.close();
}

/** Nombre de archivo seguro para la actividad. */
export function fitFileName(name: string, startedAtMs: number): string {
  const d = new Date(startedAtMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
  const safe = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `MapRide_${stamp}_${safe || 'actividad'}.fit`;
}
