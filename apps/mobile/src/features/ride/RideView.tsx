import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useKeepAwake } from 'expo-keep-awake';
import { NavigationBar } from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import {
  allTimeRecords,
  estimateFtp,
  formatDistance,
  newRecords,
  newUnlocks,
  powerBests,
  RECORD_LABEL,
  routeStateAt,
  climbStatus,
  detectClimbs,
  ghostGap,
  ghostTrack,
  pickGhost,
  type GhostTrack,
} from '@mapride/core';
import { Button } from '../../components/Button';
import { ElevationProfile } from '../../components/ElevationProfile';
import { CyclistMarker } from '../../components/CyclistMarker';
import { getActivity, listActivities, saveActivity } from '../../db/activities';
import { RideHints } from './RideHints';
import { computeAwards, useAwards } from '../awards/useAwards';
import type { RouteRecord } from '../../db/routes';
import { MapLibreRideMap } from '../../map/maplibre/MapLibreRideMap';
import { resolveMapStyle } from '../../map/styles';
import type { RideMapHandle } from '../../map/types';
import { hrProfileFromSettings, useSettings } from '../../state/settings';
import { useDevices } from '../../state/devices';
import { colors } from '../../theme';
import { newId } from '../../util/id';
import { WorkoutChart } from '../../components/WorkoutChart';
import type { WorkoutRecord } from '../../db/workouts';
import { MetricsBar } from './MetricsBar';
import { PauseSummary } from './PauseSummary';
import { WorkoutPanel } from './WorkoutPanel';
import { SimulatorPanel } from './SimulatorPanel';
import { TrainerPanel } from './TrainerPanel';
import { useRideSession } from './useRideSession';

const PROFILE_HEIGHT = 96;
const PROFILE_HEIGHT_COMPACT = 52;
/** Pantallas bajas en horizontal (móviles, iPhone): interfaz compacta. */
const COMPACT_MAX_HEIGHT = 520;

interface RideViewProps {
  route: RouteRecord;
  useSimulator: boolean;
  /** Entreno estructurado (ERG); la ruta se repite en circuito. */
  workout?: WorkoutRecord | null;
  /** Sólo entreno: sin mapa (la ruta es una recta llana virtual). */
  mapless?: boolean;
}

export function RideView({ route, useSimulator, workout = null, mapless = false }: RideViewProps) {
  useKeepAwake();
  const db = useSQLiteContext();
  const settings = useSettings((s) => s.settings);
  const { width, height } = useWindowDimensions();
  const compact = height < COMPACT_MAX_HEIGHT;
  const panelTop = compact ? 66 : 100;
  // Las barras del sistema se ocultan al rodar; si el usuario las saca con un
  // gesto, los márgenes de zona segura evitan que tapen el overlay.
  const insets = useSafeAreaInsets();
  const edge = {
    top: 10 + insets.top,
    left: 10 + insets.left,
    right: 10 + insets.right,
    bottom: 10 + insets.bottom,
  };
  const mapRef = useRef<RideMapHandle>(null);
  // Fantasma: la vez más rápida que completaste esta ruta (sólo rutas libres, sin entreno).
  const [ghost, setGhost] = useState<GhostTrack | null>(null);
  useEffect(() => {
    if (workout || mapless) return;
    let cancelled = false;
    void (async () => {
      const acts = (await listActivities(db)).filter((a) => a.routeId === route.id && !a.workoutId);
      const best = pickGhost(acts, route.data.totalDistanceM);
      const full = best ? await getActivity(db, best.id) : null;
      if (!cancelled && full) setGhost(ghostTrack(full.samples));
    })();
    return () => {
      cancelled = true;
    };
  }, [db, route.id, route.data.totalDistanceM, workout, mapless]);
  const session = useRideSession(route.data, settings, mapRef, useSimulator, workout, false, ghost);
  const trainerName = useDevices((d) => d.saved.trainer?.name);
  const { snapshot: s } = session;
  const [saving, setSaving] = useState(false);

  const climbs = useMemo(() => detectClimbs(route.data), [route.data]);
  const styleWarning = useMemo(
    () => resolveMapStyle(settings.mapStyle, settings.maptilerKey).warning,
    [settings.mapStyle, settings.maptilerKey],
  );
  const initialCamera = useMemo(() => {
    const st = routeStateAt(route.data, 0);
    return {
      center: { lat: st.lat, lon: st.lon },
      bearing: st.bearingDeg,
      zoom: settings.cameraZoom,
      pitch: settings.cameraPitch,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.data]);

  // El ciclista queda en el tercio inferior: margen superior del 45 % de la altura.
  const focusOffsetTop = Math.round(height * 0.45);
  const markerY = focusOffsetTop + (height - focusOffsetTop) / 2;

  const save = useCallback(async () => {
    const summary = session.engine.summary();
    if (summary.elapsedS < 5) {
      router.back();
      return;
    }
    setSaving(true);
    // Test de FTP: proponer el FTP estimado antes de guardar.
    if (workout?.test) {
      const power = session.engine.getSamples().map((x) => x.powerW);
      const est = estimateFtp(workout.test, power);
      if (est) {
        const basis = est.basis === 'best1min' ? 'mejor minuto' : 'media de 20′';
        const accept = await new Promise<boolean>((resolve) =>
          Alert.alert(
            'Resultado del test',
            `FTP estimado: ${est.ftpW} W (${basis}: ${est.basisW} W).\nTu FTP actual es ${settings.ftpW} W.`,
            [
              { text: 'Mantener', style: 'cancel', onPress: () => resolve(false) },
              { text: `Usar ${est.ftpW} W`, onPress: () => resolve(true) },
            ],
          ),
        );
        if (accept) await useSettings.getState().update(db, { ftpW: est.ftpW });
      } else {
        Alert.alert('Test incompleto', 'No hay datos suficientes para estimar el FTP (el test de 20′ necesita los 20 minutos completos).');
      }
    }
    const id = newId();
    try {
      // Récords previos (para avisar si se baten en esta sesión).
      const previous = allTimeRecords(await listActivities(db));
      const awardsBefore = await computeAwards(db);
      const bests = powerBests(session.engine.getSamples().map((x) => x.powerW));
      await saveActivity(
        db,
        {
          id,
          routeId: mapless ? null : route.id,
          routeName: workout ? (mapless ? workout.name : `${workout.name} · ${route.name}`) : route.name,
          startedAt: session.startedAt ?? Date.now(),
          workoutId: workout?.id ?? null,
          workoutName: workout?.name ?? null,
        },
        summary,
        session.engine.getSamples(),
        useSettings.getState().settings.ftpW,
      );
      router.replace({ pathname: '/activity/[id]', params: { id } });
      const beaten = newRecords(bests, previous).filter((r) => r.previous != null);
      const unlocked = newUnlocks(awardsBefore, await useAwards.getState().refresh(db));
      const lines = [
        ...beaten.map((r) => `⚡ ${RECORD_LABEL[r.window]}: ${r.watts} W (antes ${r.previous} W)`),
        ...unlocked.map((u) => `🏅 ${u.title}`),
      ];
      if (lines.length > 0) {
        Alert.alert(beaten.length > 0 ? '¡Nuevo récord! 🏆' : '¡Nuevo logro! 🏅', lines.join('\n'), [
          { text: 'Cerrar', style: 'cancel' },
          ...(unlocked.length > 0 ? [{ text: 'Ver logros', onPress: () => router.push('/logros') }] : []),
        ]);
      }
    } catch (e) {
      setSaving(false);
      Alert.alert('No se pudo guardar', String(e));
    }
  }, [db, route.id, route.name, session.engine, session.startedAt, workout, mapless, settings.ftpW]);

  /** true si la sesión la termina el usuario (no la llegada a meta). */
  const endedByUserRef = useRef(false);

  const discard = useCallback(() => {
    endedByUserRef.current = true;
    session.finish();
    router.back();
  }, [session]);

  const confirmFinish = useCallback(() => {
    if (session.engine.getStatus() === 'riding') session.pause();
    Alert.alert('Terminar', '¿Terminar y guardar la actividad?', [
      { text: 'Seguir', style: 'cancel', onPress: () => session.resume() },
      {
        text: 'Descartar',
        style: 'destructive',
        onPress: discard,
      },
      {
        text: 'Guardar',
        onPress: () => {
          endedByUserRef.current = true;
          session.finish();
          void save();
        },
      },
    ]);
  }, [session, save, discard]);

  // Botón atrás de Android: no salir sin confirmar.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (s.status === 'ready') return false;
      if (s.status !== 'finished') confirmFinish();
      return true;
    });
    return () => sub.remove();
  }, [s.status, confirmFinish]);

  // Llegada a meta (no cuando la termina el usuario): guardar o descartar.
  const arrivedRef = useRef(false);
  useEffect(() => {
    if (s.status === 'finished' && !endedByUserRef.current && !arrivedRef.current && !saving) {
      arrivedRef.current = true;
      Alert.alert('¡Meta!', `Has completado ${route.name}.`, [
        { text: 'Descartar', style: 'destructive', onPress: discard },
        { text: 'Guardar', onPress: () => void save() },
      ]);
    }
  }, [s.status, route.name, save, saving, discard]);

  // Fin del entreno: guardar, seguir rodando libre o descartar.
  const workoutDoneRef = useRef(false);
  const wkFinished = session.workout?.finished ?? false;
  useEffect(() => {
    if (!wkFinished || workoutDoneRef.current) return;
    workoutDoneRef.current = true;
    session.pause();
    Alert.alert('Entreno completado 💪', `${workout?.name ?? 'Entreno'} terminado.`, [
      { text: 'Seguir rodando', style: 'cancel', onPress: () => session.resume() },
      { text: 'Descartar', style: 'destructive', onPress: discard },
      {
        text: 'Guardar',
        onPress: () => {
          endedByUserRef.current = true;
          session.finish();
          void save();
        },
      },
    ]);
  }, [wkFinished, session, workout?.name, discard, save]);

  const climbNow = mapless ? null : climbStatus(route.data, climbs, s.positionM);
  const ghostNow =
    ghost && settings.ghostEnabled && s.status !== 'ready' && !session.loop ? ghostGap(ghost, s.elapsedS, s.distanceM) : null;

  const workoutPos = session.workout && workout ? Math.max(0, workout.durationS - session.workout.totalRemainingS) : 0;

  return (
    <View style={styles.screen}>
      <StatusBar hidden />
      <NavigationBar hidden />
      {mapless ? (
        <View style={[styles.maplessBg, { paddingTop: edge.top + panelTop, paddingLeft: edge.left + 140, paddingRight: edge.right + 140 }]}>
          {workout && (
            <WorkoutChart
              steps={workout.steps}
              ftpW={settings.ftpW}
              height={Math.max(120, height - edge.top - panelTop - edge.bottom - 30)}
              elapsedS={workoutPos}
              actualW={session.workoutActualW}
              version={Math.floor(workoutPos)}
              intensity={session.workout?.intensity ?? 1}
            />
          )}
        </View>
      ) : (
        <>
          <MapLibreRideMap ref={mapRef} route={route.data} initialCamera={initialCamera} focusOffsetTop={focusOffsetTop} />
          <CyclistMarker x={width / 2} y={markerY} cadenceRpm={s.status === 'riding' ? s.cadenceRpm : 0} color={settings.jerseyColor} />
        </>
      )}

      <View style={[styles.top, { top: edge.top, left: edge.left, right: edge.right }]} pointerEvents="box-none">
        <MetricsBar s={s} compact={compact} ftpW={settings.ftpW} hr={hrProfileFromSettings(settings)} />
        {session.trainer.source === 'waiting' ? (
          <Text style={styles.warning}>
            Esperando al rodillo{trainerName ? ` (${trainerName})` : ''}… Pedalea para despertarlo; se conecta solo.
          </Text>
        ) : null}
        {session.trainer.source === 'simulator' ? (
          <Text style={styles.simBadge}>MODO SIMULADOR · los vatios son inventados</Text>
        ) : null}
        {styleWarning ? <Text style={styles.warning}>{styleWarning}</Text> : null}
      </View>

      <View style={[styles.hints, { top: edge.top + panelTop, left: edge.left + 150, right: edge.right + 220 }]} pointerEvents="none">
        <RideHints climb={climbNow} ghost={ghostNow} compact={compact} />
      </View>

      <View style={[styles.right, { right: edge.right, top: edge.top + panelTop }]} pointerEvents="box-none">
        {workout && session.workout ? (
          <WorkoutPanel
            state={session.workout}
            totalSteps={workout.steps.length}
            onSkip={session.skipWorkoutStep}
            onIntensity={session.adjustWorkoutIntensity}
            compact={compact}
          />
        ) : session.trainer.source !== 'simulator' ? (
          <TrainerPanel
            status={session.trainer}
            difficultyPct={settings.trainerDifficultyPct}
            onMode={session.setTrainerMode}
            onAdjustErg={session.adjustErg}
            compact={compact}
          />
        ) : (
          <SimulatorPanel
            profile={session.simProfile}
            ftpW={settings.ftpW}
            onAdjust={session.adjustPower}
            onProfile={session.setSimProfile}
            compact={compact}
          />
        )}
      </View>

      <View
        style={[styles.left, { left: edge.left, top: edge.top + panelTop }, compact && { width: 104, gap: 6 }]}
        pointerEvents="box-none"
      >
        {s.status === 'ready' && !workout && !mapless && (
          <View style={styles.modeBox}>
            <Text style={styles.modeTitle}>RUTA</Text>
            <View style={styles.segment}>
              <Pressable style={[styles.seg, !session.loop && styles.segActive]} onPress={() => session.setLoop(false)}>
                <Text style={styles.segText}>Hasta el final</Text>
              </Pressable>
              <Pressable style={[styles.seg, session.loop && styles.segActive]} onPress={() => session.setLoop(true)}>
                <Text style={styles.segText}>Circuito</Text>
              </Pressable>
            </View>
          </View>
        )}
        {s.status === 'ready' && session.trainer.source === 'trainer' && settings.autoStart && (
          <Text style={styles.autoHint}>Empieza al pedalear</Text>
        )}
        {s.status === 'ready' && <Button title="Empezar" onPress={session.start} compact={compact} />}
        {s.status === 'riding' && <Button title="Pausa" variant="secondary" onPress={session.pause} compact={compact} />}
        {s.status === 'paused' && <Button title="Seguir" onPress={session.resume} compact={compact} />}
        {s.status !== 'ready' && s.status !== 'finished' && (
          <Button title="Terminar" variant="danger" onPress={confirmFinish} compact={compact} />
        )}
        {s.status === 'ready' && <Button title="Salir" variant="secondary" onPress={() => router.back()} compact={compact} />}

      </View>

      {!mapless && (
        <View style={[styles.bottom, { left: edge.left, right: edge.right, bottom: edge.bottom }]}>
          <View style={styles.bottomHeader}>
            <Text style={styles.routeName} numberOfLines={1}>
              {workout ? `${workout.name} · ${route.name}` : route.name}
            </Text>
            <Text style={styles.remaining}>
              {workout ? `Vuelta ${s.lap} · ` : ''}
              Faltan {formatDistance(s.remainingM, true)} · {Math.round(s.progress * 100)} %
            </Text>
          </View>
          {workout && (
            <View style={{ marginBottom: 4 }}>
              <WorkoutChart
                steps={workout.steps}
                ftpW={settings.ftpW}
                height={compact ? 46 : 76}
                elapsedS={workoutPos}
                actualW={session.workoutActualW}
                version={Math.floor(workoutPos)}
                intensity={session.workout?.intensity ?? 1}
              />
            </View>
          )}
          <ElevationProfile
            route={route.data}
            distanceM={s.positionM}
            height={workout ? (compact ? 30 : 56) : compact ? PROFILE_HEIGHT_COMPACT : PROFILE_HEIGHT}
            showLabels={!compact && !workout}
            ghostM={ghostNow ? s.positionM + ghostNow.aheadM : null}
          />
        </View>
      )}
      {s.status === 'paused' && (
        <PauseSummary
          engine={session.engine}
          reason={session.pauseReason}
          autoResume={session.trainer.source === 'trainer'}
          onResume={session.resume}
          onFinish={confirmFinish}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  modeBox: { backgroundColor: colors.overlay, borderRadius: 12, padding: 6, gap: 4 },
  modeTitle: { color: colors.textDim, fontSize: 10, fontWeight: '800', letterSpacing: 1, textAlign: 'center' },
  segment: { gap: 4 },
  seg: { paddingVertical: 6, borderRadius: 8, alignItems: 'center', backgroundColor: colors.surfaceAlt },
  segActive: { backgroundColor: colors.accent },
  segText: { color: colors.text, fontWeight: '700', fontSize: 12 },
  autoHint: { color: colors.cta, fontWeight: '700', fontSize: 12, textAlign: 'center' },
  maplessBg: { flex: 1, backgroundColor: colors.bg, justifyContent: 'center' },
  top: { position: 'absolute', gap: 6 },
  right: { position: 'absolute' },
  hints: { position: 'absolute', alignItems: 'center' },
  left: { position: 'absolute', gap: 10, width: 130 },
  bottom: {
    position: 'absolute',
    backgroundColor: colors.overlay,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 6,
    gap: 4,
  },
  bottomHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  routeName: { color: colors.textDim, fontWeight: '800', flexShrink: 1, fontSize: 13 },
  remaining: { color: colors.textDim, fontWeight: '800', fontVariant: ['tabular-nums'], fontSize: 13 },
  warning: {
    alignSelf: 'center',
    color: '#000',
    backgroundColor: colors.power,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    fontWeight: '600',
    fontSize: 12,
  },
  simBadge: {
    alignSelf: 'center',
    color: colors.text,
    backgroundColor: colors.overlay,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
    fontWeight: '700',
    fontSize: 11,
    letterSpacing: 0.5,
  },
  paused: { color: colors.power, fontWeight: '800', textAlign: 'center', letterSpacing: 1 },
});
