import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AppState } from 'react-native';
import {
  effectiveGrade,
  ResistanceController,
  RideEngine,
  RollingAverage,
  SimulatedHeartRate,
  SimulatedTrainer,
  smoothBearing,
  type ProcessedRoute,
  type RideSnapshot,
  type SimulatedRiderProfile,
} from '@mapride/core';
import type { TrainerDevice } from '../../ble/devices';
import type { RideMapHandle } from '../../map/types';
import { getTrainer, sensorHub, useDevices } from '../../state/devices';
import { physicsFromSettings, resistanceFromSettings, type AppSettings } from '../../state/settings';

/** Frecuencia del bucle de simulación y de la cámara. */
const TICK_MS = 100;
/** Cada cuántos ticks se refresca el overlay (5 Hz). */
const UI_EVERY_N_TICKS = 2;
/** Constante de tiempo del suavizado de rumbo de la cámara (s). */
const BEARING_TAU_S = 1.2;

export type TrainerControlMode = 'simulation' | 'erg';

export interface TrainerStatus {
  /**
   * De dónde sale la potencia: rodillo real, simulador, o 'waiting' si se
   * espera un rodillo guardado que aún no está conectado (no se inventan vatios).
   */
  source: 'trainer' | 'simulator' | 'waiting';
  name: string | null;
  canErg: boolean;
  canSimulate: boolean;
  mode: TrainerControlMode;
  ergTargetW: number;
  /** Pendiente que nota el rodillo (tras dificultad/bajadas). */
  trainerGrade: number;
  error: string | null;
  hrSource: 'sensor' | 'simulator' | 'none';
}

export interface RideSessionControls {
  /** Snapshot para la UI (potencia suavizada si está activado). */
  snapshot: RideSnapshot;
  trainer: TrainerStatus;
  simProfile: SimulatedRiderProfile;
  startedAt: number | null;
  start(): void;
  pause(): void;
  resume(): void;
  finish(): void;
  adjustPower(deltaW: number): void;
  setSimProfile(profile: SimulatedRiderProfile): void;
  setTrainerMode(mode: TrainerControlMode): void;
  adjustErg(deltaW: number): void;
  engine: RideEngine;
}

/**
 * Orquesta una sesión: bucle a 10 Hz que lee los sensores (rodillo y
 * pulsómetro reales si están conectados; si no, simulador), avanza el
 * RideEngine, controla la resistencia del rodillo y mueve la cámara.
 */
export function useRideSession(
  route: ProcessedRoute,
  settings: AppSettings,
  mapRef: RefObject<RideMapHandle | null>,
  /** true: usar el simulador aunque haya rodillo; false: esperar al rodillo guardado. */
  useSimulator: boolean,
): RideSessionControls {
  const engine = useMemo(
    () =>
      new RideEngine({
        route,
        physics: physicsFromSettings(settings),
        airDensityFromAltitude: settings.airDensityFromAltitude,
        temperatureC: settings.temperatureC,
      }),
    // La sesión se crea una vez por ruta; la física se fija al empezar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [route],
  );
  const simTrainer = useMemo(
    () => new SimulatedTrainer({ profile: { kind: 'manual', powerW: settings.simDefaultPowerW } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [route],
  );
  const simHr = useMemo(
    () => new SimulatedHeartRate({ restBpm: settings.restHr, maxBpm: settings.maxHr, ftpW: settings.ftpW }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [route],
  );

  const [snapshot, setSnapshot] = useState<RideSnapshot>(() => engine.snapshot());
  const [simProfile, setSimProfileState] = useState<SimulatedRiderProfile>(simTrainer.getProfile());
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [mode, setMode] = useState<TrainerControlMode>('simulation');
  const [ergTargetW, setErgTarget] = useState(() => Math.round(settings.ftpW * 0.65));
  const [trainer, setTrainerStatus] = useState<TrainerStatus>(() => ({
    source: useSimulator ? 'simulator' : 'waiting',
    name: null,
    canErg: false,
    canSimulate: false,
    mode: 'simulation',
    ergTargetW,
    trainerGrade: 0,
    error: null,
    hrSource: 'simulator',
  }));

  // Valores que lee el bucle sin re-crearlo.
  const live = useRef({ mode, ergTargetW, settings });
  live.current = { mode, ergTargetW, settings };
  const bearingRef = useRef(engine.snapshot().route.bearingDeg);
  const controllerRef = useRef<{ device: TrainerDevice; ctrl: ResistanceController } | null>(null);

  // Conecta los dispositivos guardados al abrir la sesión.
  useEffect(() => {
    void useDevices.getState().connectSaved();
  }, []);

  useEffect(() => {
    let last = Date.now();
    let n = 0;
    const smooth = new RollingAverage(3000);

    const id = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.5, (now - last) / 1000); // evita saltos si el JS se bloquea
      last = now;
      const { mode: m, ergTargetW: erg, settings: st } = live.current;
      const status = engine.getStatus();
      const riding = status === 'riding';

      // --- Fuentes de datos
      const device = useSimulator ? null : getTrainer();
      const waiting = !useSimulator && !device;
      let powerW: number | null;
      let cadenceRpm: number | null;
      if (waiting) {
        // Rodillo guardado pero no conectado: sin datos (no se avanza).
        powerW = null;
        cadenceRpm = null;
      } else if (device) {
        const r = sensorHub.readings(now);
        powerW = r.powerW;
        cadenceRpm = r.cadenceRpm;
      } else {
        // El "ciclista" simulado sólo pedalea mientras se rueda.
        const tr = riding ? simTrainer.update(dt) : { powerW: 0, cadenceRpm: 0 };
        if (riding) void simTrainer.setMode(m === 'erg' ? { kind: 'erg', targetPowerW: erg } : { kind: 'simulation', grade: engine.currentGrade() });
        powerW = tr.powerW;
        cadenceRpm = tr.cadenceRpm ?? null;
      }
      const sensorHr = sensorHub.get('heartRate', now);
      const simulatedHr = useSimulator ? simHr.update(dt, powerW ?? 0).bpm : null;
      const heartRateBpm = sensorHr ?? simulatedHr;

      // --- Control del rodillo real
      if (device) {
        if (controllerRef.current?.device !== device) {
          controllerRef.current = { device, ctrl: new ResistanceController(device, resistanceFromSettings(st)) };
        }
        const ctrl = controllerRef.current.ctrl;
        ctrl.setSettings(resistanceFromSettings(st));
        if (m === 'erg' && device.capabilities.erg) ctrl.erg(erg, now);
        else ctrl.simulate(engine.currentGrade(), now);
      }

      const snap = engine.tick(dt, { powerW, cadenceRpm, heartRateBpm }, now);
      const shownPower =
        st.smoothPower && snap.powerW != null ? Math.round(smooth.push(snap.powerW, now)) : snap.powerW;

      bearingRef.current = smoothBearing(bearingRef.current, snap.route.bearingDeg, dt, BEARING_TAU_S);
      mapRef.current?.setCamera(
        {
          center: { lat: snap.route.lat, lon: snap.route.lon },
          bearing: bearingRef.current,
          zoom: st.cameraZoom,
          pitch: st.cameraPitch,
        },
        TICK_MS,
      );

      n += 1;
      if (n % UI_EVERY_N_TICKS === 0 || snap.status !== status) {
        setSnapshot({ ...snap, powerW: shownPower });
        setTrainerStatus({
          source: device ? 'trainer' : waiting ? 'waiting' : 'simulator',
          name: device?.name ?? null,
          canErg: device ? device.capabilities.erg : true,
          canSimulate: device ? device.capabilities.simulation : true,
          mode: m,
          ergTargetW: erg,
          trainerGrade: effectiveGrade(engine.currentGrade(), resistanceFromSettings(st)),
          error: controllerRef.current?.device === device ? (controllerRef.current?.ctrl.error() ?? null) : null,
          hrSource: sensorHr != null ? 'sensor' : simulatedHr != null ? 'simulator' : 'none',
        });
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [engine, simTrainer, simHr, mapRef, useSimulator]);

  // Al salir, el rodillo vuelve a llano.
  useEffect(
    () => () => {
      void controllerRef.current?.ctrl.release();
    },
    [],
  );

  // Pausa automática si la app pasa a segundo plano.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') engine.pause();
    });
    return () => sub.remove();
  }, [engine]);

  const start = useCallback(() => {
    engine.start();
    setStartedAt((t) => t ?? Date.now());
  }, [engine]);
  const pause = useCallback(() => engine.pause(), [engine]);
  const resume = useCallback(() => engine.start(), [engine]);
  const finish = useCallback(() => {
    engine.finish();
    setSnapshot(engine.snapshot());
    void controllerRef.current?.ctrl.release();
  }, [engine]);
  const adjustPower = useCallback(
    (delta: number) => {
      simTrainer.adjustManualPower(delta);
      setSimProfileState(simTrainer.getProfile());
    },
    [simTrainer],
  );
  const setSimProfile = useCallback(
    (p: SimulatedRiderProfile) => {
      simTrainer.setProfile(p);
      setSimProfileState(p);
    },
    [simTrainer],
  );
  const adjustErg = useCallback((delta: number) => setErgTarget((w) => Math.min(1500, Math.max(50, w + delta))), []);

  return {
    snapshot,
    trainer,
    simProfile,
    startedAt,
    start,
    pause,
    resume,
    finish,
    adjustPower,
    setSimProfile,
    setTrainerMode: setMode,
    adjustErg,
    engine,
  };
}
