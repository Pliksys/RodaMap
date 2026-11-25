import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AppState } from 'react-native';
import {
  RideEngine,
  SimulatedHeartRate,
  SimulatedTrainer,
  smoothBearing,
  type ProcessedRoute,
  type RideSnapshot,
  type SimulatedRiderProfile,
} from '@mapride/core';
import type { RideMapHandle } from '../../map/types';
import { physicsFromSettings, type AppSettings } from '../../state/settings';

/** Frecuencia del bucle de simulación y de la cámara. */
const TICK_MS = 100;
/** Cada cuántos ticks se refresca el overlay (5 Hz). */
const UI_EVERY_N_TICKS = 2;
/** Constante de tiempo del suavizado de rumbo de la cámara (s). */
const BEARING_TAU_S = 1.2;

export interface RideSessionControls {
  snapshot: RideSnapshot;
  simProfile: SimulatedRiderProfile;
  startedAt: number | null;
  start(): void;
  pause(): void;
  resume(): void;
  finish(): void;
  adjustPower(deltaW: number): void;
  setSimProfile(profile: SimulatedRiderProfile): void;
  engine: RideEngine;
}

/**
 * Orquesta una sesión: bucle a 10 Hz que lee los sensores (simulados en la
 * fase 1), avanza el RideEngine, envía la pendiente al rodillo y mueve la
 * cámara del mapa. El overlay se refresca a 5 Hz.
 */
export function useRideSession(
  route: ProcessedRoute,
  settings: AppSettings,
  mapRef: RefObject<RideMapHandle | null>,
): RideSessionControls {
  const engine = useMemo(
    () =>
      new RideEngine({
        route,
        physics: physicsFromSettings(settings),
        airDensityFromAltitude: settings.airDensityFromAltitude,
        temperatureC: settings.temperatureC,
      }),
    // La sesión se crea una vez por ruta; los ajustes se fijan al empezar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [route],
  );
  const trainer = useMemo(
    () => new SimulatedTrainer({ profile: { kind: 'manual', powerW: settings.simDefaultPowerW } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [route],
  );
  const heartRate = useMemo(
    () =>
      new SimulatedHeartRate({ restBpm: settings.restHr, maxBpm: settings.maxHr, ftpW: settings.ftpW }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [route],
  );

  const [snapshot, setSnapshot] = useState<RideSnapshot>(() => engine.snapshot());
  const [simProfile, setSimProfileState] = useState<SimulatedRiderProfile>(trainer.getProfile());
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const bearingRef = useRef(engine.snapshot().route.bearingDeg);

  useEffect(() => {
    let last = Date.now();
    let n = 0;
    const id = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.5, (now - last) / 1000); // evita saltos si el JS se bloquea
      last = now;

      const status = engine.getStatus();
      const riding = status === 'riding';
      // El "ciclista" simulado sólo pedalea mientras se rueda.
      const tr = riding ? trainer.update(dt) : { powerW: 0, cadenceRpm: 0 };
      const hr = heartRate.update(dt, tr.powerW);
      if (riding) void trainer.setMode({ kind: 'simulation', grade: engine.currentGrade() });

      const snap = engine.tick(dt, {
        powerW: tr.powerW,
        cadenceRpm: tr.cadenceRpm ?? null,
        heartRateBpm: hr.bpm,
      });

      bearingRef.current = smoothBearing(bearingRef.current, snap.route.bearingDeg, dt, BEARING_TAU_S);
      mapRef.current?.setCamera(
        {
          center: { lat: snap.route.lat, lon: snap.route.lon },
          bearing: bearingRef.current,
          zoom: settings.cameraZoom,
          pitch: settings.cameraPitch,
        },
        TICK_MS,
      );

      n += 1;
      if (n % UI_EVERY_N_TICKS === 0 || snap.status !== status) setSnapshot(snap);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [engine, trainer, heartRate, mapRef, settings.cameraZoom, settings.cameraPitch]);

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
  }, [engine]);
  const adjustPower = useCallback(
    (delta: number) => {
      trainer.adjustManualPower(delta);
      setSimProfileState(trainer.getProfile());
    },
    [trainer],
  );
  const setSimProfile = useCallback(
    (p: SimulatedRiderProfile) => {
      trainer.setProfile(p);
      setSimProfileState(p);
    },
    [trainer],
  );

  return { snapshot, simProfile, startedAt, start, pause, resume, finish, adjustPower, setSimProfile, engine };
}
