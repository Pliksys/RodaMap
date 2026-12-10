import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AppState } from 'react-native';
import {
  AutoPauseController,
  DEFAULT_AUTO_PAUSE,
  effectiveGrade,
  ResistanceController,
  RideEngine,
  RollingAverage,
  SimulatedHeartRate,
  SimulatedTrainer,
  smoothBearing,
  StaleCadenceFilter,
  approach,
  dynamicCameraTarget,
  ghostDistanceAt,
  positionAt,
  type GhostTrack,
  totalDurationS,
  WorkoutEngine,
  type ProcessedRoute,
  type Workout,
  type WorkoutState,
  type RideSnapshot,
  type SimulatedRiderProfile,
} from '@mapride/core';
import type { TrainerDevice } from '../../ble/devices';
import type { RideMapHandle } from '../../map/types';
import { getTrainer, sensorHub, useDevices } from '../../state/devices';
import { physicsFromSettings, resistanceFromSettings, type AppSettings } from '../../state/settings';
import { writeCheckpoint, type RideCheckpoint } from './checkpoint';

/** Frecuencia del bucle de simulación y de la cámara. */
const TICK_MS = 100;
/** Cada cuántos ticks se refresca el overlay (5 Hz). */
const UI_EVERY_N_TICKS = 2;
/** Constante de tiempo del suavizado de rumbo de la cámara (s). */
const BEARING_TAU_S = 1.2;
/** Suavizado del zoom y la inclinación de la cámara dinámica (s). */
const CAMERA_TAU_S = 2.5;
/** Cada cuánto se guarda el progreso por si la app se cierra (ms). */
const CHECKPOINT_MS = 30_000;

/** Lo fijo de una sesión para guardar su progreso (lo demás sale del motor). */
export type CheckpointMeta = Pick<RideCheckpoint, 'screenId' | 'workoutId' | 'sim' | 'name' | 'routeId' | 'workoutName'>;

export interface RidePersistence {
  meta: CheckpointMeta;
  /** Progreso guardado con el que continuar (null: empezar de cero). */
  resume: RideCheckpoint | null;
}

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
  /** Estado del entreno estructurado (null si se rueda sin entreno). */
  workout: WorkoutState | null;
  /** Por qué está en pausa (para la pantalla de resumen). */
  pauseReason: 'user' | 'auto' | null;
  /** Circuito: repetir la ruta al llegar al final. */
  loop: boolean;
  setLoop(loop: boolean): void;
  /** Potencia real por segundo del entreno (para la gráfica). */
  workoutActualW: readonly (number | null)[];
  skipWorkoutStep(): void;
  adjustWorkoutIntensity(delta: number): void;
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
  /** Entreno estructurado: el rodillo va en ERG con sus objetivos. */
  workoutDef: Workout | null = null,
  /** Circuito: la ruta se repite (siempre con entreno). */
  loop = false,
  /** Fantasma: actividad anterior contra la que se compite. */
  ghost: GhostTrack | null = null,
  /** Guardado del progreso para poder continuar tras un cierre de la app. */
  persist: RidePersistence | null = null,
): RideSessionControls {
  const resumeFrom = persist?.resume ?? null;
  const engine = useMemo(
    () => {
      const e = new RideEngine({
        route,
        physics: physicsFromSettings(settings),
        airDensityFromAltitude: settings.airDensityFromAltitude,
        temperatureC: settings.temperatureC,
        loop: loop || workoutDef != null,
        autoLapM: settings.autoLapKm * 1000,
      });
      if (resumeFrom) e.restore(resumeFrom.engine);
      return e;
    },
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

  const wk = useMemo(
    () => {
      if (!workoutDef) return null;
      const w = new WorkoutEngine(workoutDef, settings.ftpW);
      if (resumeFrom?.workout) w.restore(resumeFrom.workout);
      return w;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workoutDef],
  );
  const actualRef = useRef<(number | null)[]>(
    workoutDef
      ? Array.from({ length: Math.ceil(totalDurationS(workoutDef)) }, (_, i) => resumeFrom?.workoutActualW[i] ?? null)
      : [],
  );
  const [workoutState, setWorkoutState] = useState<WorkoutState | null>(() => wk?.state() ?? null);
  const [pauseReason, setPauseReason] = useState<'user' | 'auto' | null>(resumeFrom ? 'user' : null);
  const [loopState, setLoopState] = useState(engine.isLoop());
  const autoRef = useRef(new AutoPauseController());

  const [snapshot, setSnapshot] = useState<RideSnapshot>(() => engine.snapshot());
  const [simProfile, setSimProfileState] = useState<SimulatedRiderProfile>(simTrainer.getProfile());
  const [startedAt, setStartedAt] = useState<number | null>(resumeFrom?.startedAt ?? null);
  const [mode, setMode] = useState<TrainerControlMode>(resumeFrom?.mode ?? 'simulation');
  const [ergTargetW, setErgTarget] = useState(() => resumeFrom?.ergTargetW ?? Math.round(settings.ftpW * 0.65));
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
  const live = useRef({ mode, ergTargetW, settings, ghost });
  live.current = { mode, ergTargetW, settings, ghost };
  const camRef = useRef({ zoom: settings.cameraZoom, pitch: settings.cameraPitch });
  const progressRef = useRef({ pos: -1, lap: 0 });
  const bearingRef = useRef(engine.snapshot().route.bearingDeg);
  const controllerRef = useRef<{ device: TrainerDevice; ctrl: ResistanceController } | null>(null);

  // Conecta los dispositivos guardados al abrir la sesión.
  useEffect(() => {
    void useDevices.getState().connectSaved();
  }, []);

  useEffect(() => {
    let last = Date.now();
    let n = 0;
    const smooth3 = new RollingAverage(3000);
    const smooth10 = new RollingAverage(10_000);
    // Cadencia "congelada" del rodillo al dejar de pedalear (p. ej. D500).
    const stale = new StaleCadenceFilter();

    const id = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.5, (now - last) / 1000); // evita saltos si el JS se bloquea
      last = now;
      const { mode: m, ergTargetW: erg, settings: st, ghost: gh } = live.current;
      const status = engine.getStatus();
      const riding = status === 'riding';
      // Se puede cambiar en Ajustes a mitad de la ruta.
      engine.setAutoLap(st.autoLapKm * 1000);

      // --- Entreno: sólo avanza mientras se rueda; al terminar, vuelve a modo pendiente.
      const ws = wk ? (riding ? wk.tick(dt) : wk.state()) : null;
      const wkTarget = ws && !ws.finished ? ws.targetW : null;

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
        const raw = sensorHub.readings(now);
        const r = stale.push(now, raw.powerW, raw.cadenceRpm);
        powerW = r.powerW;
        cadenceRpm = r.cadenceRpm;
      } else {
        // El "ciclista" simulado sólo pedalea mientras se rueda.
        const tr = riding ? simTrainer.update(dt) : { powerW: 0, cadenceRpm: 0 };
        if (riding) {
          void simTrainer.setMode(
            wkTarget != null
              ? { kind: 'erg', targetPowerW: wkTarget }
              : m === 'erg' && !wk
                ? { kind: 'erg', targetPowerW: erg }
                : { kind: 'simulation', grade: engine.currentGrade() },
          );
        }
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
        if (wkTarget != null && device.capabilities.erg) ctrl.erg(wkTarget, now);
        else if (!wk && m === 'erg' && device.capabilities.erg) ctrl.erg(erg, now);
        else ctrl.simulate(engine.currentGrade(), now);
      }

      // --- Arranque / pausa / reanudación automáticos (sólo con rodillo real)
      if (device) {
        autoRef.current.setOptions({
          ...DEFAULT_AUTO_PAUSE,
          noPowerS: st.autoPauseSeconds,
          autoStart: st.autoStart,
        });
        const action = autoRef.current.update({ status, powerW, cadenceRpm, speedMs: engine.snapshot().speedMs }, dt);
        if (action === 'start') {
          engine.start();
          setStartedAt((t) => t ?? Date.now());
        } else if (action === 'pause') {
          engine.pause();
          setPauseReason('auto');
        } else if (action === 'resume') {
          engine.start();
          setPauseReason(null);
        }
      }

      // Registro en la actividad de lo que el rodillo ha aceptado (diagnóstico).
      const applied = device && controllerRef.current?.device === device ? controllerRef.current.ctrl.applied() : null;
      engine.setTrainerLog(
        applied
          ? {
              mode: applied.mode?.kind === 'simulation' ? 'sim' : applied.mode?.kind === 'erg' ? 'erg' : null,
              ...(applied.mode?.kind === 'simulation' ? { grade: Math.round(applied.mode.grade * 10000) / 10000 } : {}),
              ...(applied.mode?.kind === 'erg' ? { targetW: applied.mode.targetPowerW } : {}),
              rejected: applied.rejected,
            }
          : null,
      );
      const snap = engine.tick(dt, { powerW, cadenceRpm, heartRateBpm }, now);
      if (ws && wk && riding && !ws.finished) {
        const pos = Math.floor(totalDurationS(wk.workout) - ws.totalRemainingS);
        if (pos >= 0 && pos < actualRef.current.length) actualRef.current[pos] = powerW;
      }
      // Potencia en pantalla: media de 3 s o de 10 s (se calculan las dos).
      let shownPower = snap.powerW;
      if (snap.powerW != null) {
        const a3 = smooth3.push(snap.powerW, now), a10 = smooth10.push(snap.powerW, now);
        shownPower = Math.round(st.powerAvgS === 10 ? a10 : a3);
      }

      bearingRef.current = smoothBearing(bearingRef.current, snap.route.bearingDeg, dt, BEARING_TAU_S);
      // Cámara dinámica: más cerca e inclinada en las subidas, más lejos a alta velocidad.
      // Vista desde arriba: sin inclinación y algo más alejada; inclinada: la de Ajustes.
      const top = st.mapView === 'top';
      const baseZoom = top ? st.cameraZoom - 1.2 : st.cameraZoom;
      const basePitch = top ? 0 : st.cameraPitch;
      const dyn = st.dynamicCamera
        ? dynamicCameraTarget({ baseZoom, basePitch, grade: snap.route.grade, speedMs: snap.speedMs })
        : { zoom: baseZoom, pitch: basePitch };
      const target = top ? { zoom: dyn.zoom, pitch: 0 } : dyn;
      camRef.current = {
        zoom: approach(camRef.current.zoom, target.zoom, dt, CAMERA_TAU_S),
        pitch: approach(camRef.current.pitch, target.pitch, dt, CAMERA_TAU_S),
      };
      mapRef.current?.setCamera(
        {
          center: { lat: snap.route.lat, lon: snap.route.lon },
          bearing: bearingRef.current,
          zoom: camRef.current.zoom,
          pitch: camRef.current.pitch,
        },
        TICK_MS,
      );

      // Lo recorrido (en la vuelta actual) se pinta atenuado; se actualiza cada 15 m.
      const pr = progressRef.current;
      if (Math.abs(snap.positionM - pr.pos) >= 15 || snap.lap !== pr.lap) {
        progressRef.current = { pos: snap.positionM, lap: snap.lap };
        mapRef.current?.setProgress(snap.positionM);
      }

      n += 1;
      if (n % UI_EVERY_N_TICKS === 0 || snap.status !== status) {
        mapRef.current?.setRider({ lat: snap.route.lat, lon: snap.route.lon, bearing: snap.route.bearingDeg });
        // El fantasma es de una pasada completa: no se muestra en modo circuito.
        if (gh && st.ghostEnabled && snap.status !== 'ready' && !engine.isLoop()) {
          const gd = Math.min(ghostDistanceAt(gh, snap.elapsedS), route.totalDistanceM);
          mapRef.current?.setGhost(positionAt(route, gd));
        } else {
          mapRef.current?.setGhost(null);
        }
        setSnapshot({ ...snap, powerW: shownPower });
        if (ws) setWorkoutState(ws);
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
  }, [engine, simTrainer, simHr, mapRef, useSimulator, wk, route]);

  // Al salir, el rodillo vuelve a llano.
  useEffect(
    () => () => {
      void controllerRef.current?.ctrl.release();
    },
    [],
  );

  // Progreso guardado: cada 30 s y al pasar a segundo plano (iOS puede cerrar la app).
  const persistRef = useRef({ startedAt, mode, ergTargetW, meta: persist?.meta });
  persistRef.current = { startedAt, mode, ergTargetW, meta: persist?.meta };
  const saveProgress = useCallback(() => {
    const p = persistRef.current;
    const st = engine.getStatus();
    if (!p.meta || (st !== 'riding' && st !== 'paused')) return;
    writeCheckpoint({
      v: 1,
      ...p.meta,
      startedAt: p.startedAt ?? Date.now(),
      savedAt: Date.now(),
      engine: engine.exportState(),
      workout: wk?.exportState() ?? null,
      workoutActualW: actualRef.current.slice(),
      mode: p.mode,
      ergTargetW: p.ergTargetW,
    });
  }, [engine, wk]);
  useEffect(() => {
    const id = setInterval(saveProgress, CHECKPOINT_MS);
    return () => clearInterval(id);
  }, [saveProgress]);

  // Pausa automática si la app pasa a segundo plano.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' && engine.getStatus() === 'riding') {
        engine.pause();
        setPauseReason('user');
      }
      if (state !== 'active') saveProgress();
    });
    return () => sub.remove();
  }, [engine, saveProgress]);

  const start = useCallback(() => {
    engine.start();
    setStartedAt((t) => t ?? Date.now());
  }, [engine]);
  const pause = useCallback(() => {
    engine.pause();
    setPauseReason('user');
  }, [engine]);
  const resume = useCallback(() => {
    engine.start();
    setPauseReason(null);
  }, [engine]);
  const setLoop = useCallback(
    (v: boolean) => {
      engine.setLoop(v);
      setLoopState(v);
    },
    [engine],
  );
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
  const skipWorkoutStep = useCallback(() => {
    wk?.skipStep();
    if (wk) setWorkoutState(wk.state());
  }, [wk]);
  const adjustWorkoutIntensity = useCallback(
    (delta: number) => {
      wk?.adjustIntensity(delta);
      if (wk) setWorkoutState(wk.state());
    },
    [wk],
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
    workout: workoutState,
    pauseReason,
    loop: loopState,
    setLoop,
    workoutActualW: actualRef.current,
    skipWorkoutStep,
    adjustWorkoutIntensity,
  };
}
