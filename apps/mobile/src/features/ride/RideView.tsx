import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useKeepAwake } from 'expo-keep-awake';
import { NavigationBar } from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  Platform,
} from 'react-native';
import {
  allTimeRecords,
  estimateFtp,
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
import { AppleRideMap } from '../../map/apple/AppleRideMap';
import { MapLibreRideMap } from '../../map/maplibre/MapLibreRideMap';
import { resolveMapStyle } from '../../map/styles';
import type { RideMapHandle } from '../../map/types';
import { hrProfileFromSettings, useSettings } from '../../state/settings';
import { useDevices } from '../../state/devices';
import { colors } from '../../theme';
import { newId } from '../../util/id';
import { WorkoutChart } from '../../components/WorkoutChart';
import type { WorkoutRecord } from '../../db/workouts';
import {
  DataPanel,
  EditFieldsSheet,
  GradePanel,
  hud,
  RideMenu,
  TimePill,
  TopControls,
  type MenuAction,
} from './RideHud';
import { PauseSummary } from './PauseSummary';
import { LapToast } from './LapToast';
import { SideScene } from './SideScene';
import {
  stepInfo,
  WorkoutBlocks,
  WorkoutClock,
  WorkoutControls,
  WorkoutCountdown,
  WorkoutPower,
} from './WorkoutHud';
import { SimulatorPanel } from './SimulatorPanel';
import { TrainerPanel } from './TrainerPanel';
import { clearCheckpoint, type RideCheckpoint } from './checkpoint';
import { useRideSession, type RidePersistence } from './useRideSession';

/** Pantallas bajas en horizontal (móviles, iPhone): interfaz compacta. */
const COMPACT_MAX_HEIGHT = 520;

interface RideViewProps {
  route: RouteRecord;
  useSimulator: boolean;
  /** Entreno estructurado (ERG); la ruta se repite en circuito. */
  workout?: WorkoutRecord | null;
  /** Sólo entreno: sin mapa (la ruta es una recta llana virtual). */
  mapless?: boolean;
  /** Id con el que se abrió la pantalla (para reabrirla al continuar). */
  screenId?: string;
  /** Progreso guardado con el que continuar tras un cierre de la app. */
  resume?: RideCheckpoint | null;
}

export function RideView({ route, useSimulator, workout = null, mapless = false, screenId, resume = null }: RideViewProps) {
  useKeepAwake();
  const db = useSQLiteContext();
  const settings = useSettings((s) => s.settings);
  const { width, height } = useWindowDimensions();
  const compact = height < COMPACT_MAX_HEIGHT;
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
  const activityName = workout ? (mapless ? workout.name : `${workout.name} · ${route.name}`) : route.name;
  const persist = useMemo<RidePersistence>(
    () => ({
      meta: {
        screenId: screenId ?? route.id,
        workoutId: workout?.id ?? null,
        sim: useSimulator,
        name: activityName,
        routeId: mapless ? null : route.id,
        workoutName: workout?.name ?? null,
      },
      resume,
    }),
    // El progreso a continuar solo cuenta al abrir la pantalla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const session = useRideSession(route.data, settings, mapRef, useSimulator, workout, false, ghost, persist);
  const trainerName = useDevices((d) => d.saved.trainer?.name);
  const { snapshot: s } = session;
  const [saving, setSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [exploring, setExploring] = useState(false);
  const [northUp, setNorthUp] = useState(false);

  const climbs = useMemo(() => detectClimbs(route.data), [route.data]);
  // Apple Maps solo en iOS (en Android siempre MapLibre).
  const appleMap = Platform.OS === 'ios' && settings.mapEngine === 'apple';
  const RideMap = appleMap ? AppleRideMap : MapLibreRideMap;
  const styleWarning = useMemo(
    () => (appleMap ? undefined : resolveMapStyle(settings.mapStyle, settings.maptilerKey).warning),
    [settings.mapStyle, settings.maptilerKey, appleMap],
  );
  const initialCamera = useMemo(() => {
    const st = routeStateAt(route.data, 0);
    return {
      center: { lat: st.lat, lon: st.lon },
      bearing: st.bearingDeg,
      zoom: settings.cameraZoom,
      pitch: settings.mapView === 'top' ? 0 : settings.cameraPitch,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.data]);

  // Vista inclinada: el ciclista en el tercio inferior (margen superior del 45 %).
  const markerY = Math.round(height * 0.45) + (height - Math.round(height * 0.45)) / 2;

  const save = useCallback(async () => {
    const summary = session.engine.summary();
    if (summary.elapsedS < 5) {
      clearCheckpoint();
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
        Alert.alert(
          'Test incompleto',
          'No hay datos suficientes para estimar el FTP (el test de 20′ necesita los 20 minutos completos).',
        );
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
          routeName: activityName,
          startedAt: session.startedAt ?? Date.now(),
          workoutId: workout?.id ?? null,
          workoutName: workout?.name ?? null,
        },
        summary,
        session.engine.getSamples(),
        useSettings.getState().settings.ftpW,
      );
      clearCheckpoint();
      // upload=1: la pantalla de la actividad la sube a Garmin si está activado.
      router.replace({ pathname: '/activity/[id]', params: { id, upload: '1' } });
      const beaten = newRecords(bests, previous).filter((r) => r.previous != null);
      const unlocked = newUnlocks(awardsBefore, await useAwards.getState().refresh(db));
      const lines = [
        ...beaten.map((r) => `⚡ ${RECORD_LABEL[r.window]}: ${r.watts} W (antes ${r.previous} W)`),
        ...unlocked.map((u) => `🏅 ${u.title}`),
      ];
      if (lines.length > 0) {
        Alert.alert(
          beaten.length > 0 ? '¡Nuevo récord! 🏆' : '¡Nuevo logro! 🏅',
          lines.join('\n'),
          [
            { text: 'Cerrar', style: 'cancel' },
            ...(unlocked.length > 0
              ? [{ text: 'Ver logros', onPress: () => router.push('/logros') }]
              : []),
          ],
        );
      }
    } catch (e) {
      setSaving(false);
      Alert.alert('No se pudo guardar', String(e));
    }
  }, [
    db,
    route.id,
    route.name,
    activityName,
    session.engine,
    session.startedAt,
    workout,
    mapless,
    settings.ftpW,
  ]);

  /** true si la sesión la termina el usuario (no la llegada a meta). */
  const endedByUserRef = useRef(false);

  const discard = useCallback(() => {
    endedByUserRef.current = true;
    session.finish();
    clearCheckpoint();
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
    ghost && settings.ghostEnabled && s.status !== 'ready' && !session.loop
      ? ghostGap(ghost, s.elapsedS, s.distanceM)
      : null;

  const workoutPos =
    session.workout && workout
      ? Math.max(0, workout.durationS - session.workout.totalRemainingS)
      : 0;

  // Entreno estructurado: panel propio (bloques, potencia frente al objetivo,
  // gráfica con desvíos) sobre el mapa o, sin ruta, sobre el paisaje de perfil.
  const wk = workout && session.workout ? session.workout : null;
  const wkProgress = workout && workout.durationS > 0 ? workoutPos / workout.durationS : 0;
  const wkIntense = wk?.step
    ? (stepInfo(wk.step, settings.ftpW, wk.intensity).zone ?? 0) >= 5
    : false;

  const top = settings.mapView === 'top';
  const dataW = compact ? 218 : 300;
  const gradeW = compact ? 108 : 166;
  const showProfile = !mapless && !wk;
  const panelsH = wk ? (compact ? 74 : 96) : compact ? 84 : 156; // alto aproximado de los paneles de abajo

  const menuActions: MenuAction[] = [
    ...(s.status === 'riding' ? [{ label: '⏸  Pausa', onPress: session.pause }] : []),
    ...(s.status === 'paused' ? [{ label: '▶  Seguir', onPress: session.resume }] : []),
    ...(!wk ? [{ label: '✎  Editar datos', onPress: () => setEditing(true) }] : []),
    ...(!mapless
      ? [
          {
            label: top ? '🗺  Vista inclinada' : '🗺  Vista desde arriba',
            onPress: () =>
              void useSettings.getState().update(db, { mapView: top ? 'tilted' : 'top' }),
          },
        ]
      : []),
    ...(s.status !== 'ready' && s.status !== 'finished'
      ? [{ label: '■  Terminar', onPress: confirmFinish, danger: true }]
      : []),
    ...(s.status === 'ready' ? [{ label: '←  Salir', onPress: () => router.back() }] : []),
  ];

  const toggleExplore = () => {
    const next = !exploring;
    setExploring(next);
    mapRef.current?.setFollow(!next);
  };
  const toggleNorth = () => {
    const next = !northUp;
    setNorthUp(next);
    mapRef.current?.setNorthUp(next);
  };

  return (
    <View style={styles.screen}>
      <StatusBar hidden />
      <NavigationBar hidden />
      {mapless ? (
        <SideScene
          speedMs={s.status === 'riding' ? s.speedMs : 0}
          cadenceRpm={s.status === 'riding' ? s.cadenceRpm : 0}
          progress={wkProgress}
          jerseyColor={settings.jerseyColor}
          intense={wkIntense}
        />
      ) : (
        <>
          <RideMap
            ref={mapRef}
            route={route.data}
            initialCamera={initialCamera}
            focusPadding={
              top ? { top: 0, bottom: panelsH } : { top: Math.round(height * 0.45), bottom: 0 }
            }
            interactive={exploring}
            riderIcon={top || exploring}
          />
          {!top && !exploring && (
            <CyclistMarker
              x={width / 2}
              y={markerY}
              cadenceRpm={s.status === 'riding' ? s.cadenceRpm : 0}
              color={settings.jerseyColor}
            />
          )}
        </>
      )}

      {/* arriba: avisos (izquierda), tiempo (centro), mapa y menú (derecha) */}
      {wk ? (
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(10,8,22,0.62)', 'rgba(10,8,22,0)']}
          style={[styles.shadeTop, { height: edge.top + 110 }]}
        />
      ) : null}
      <View style={[styles.hintsTL, { top: edge.top, left: edge.left }]} pointerEvents="none">
        {wk && workout ? (
          <WorkoutBlocks state={wk} steps={workout.steps} ftpW={settings.ftpW} compact={compact} />
        ) : (
          <RideHints climb={climbNow} ghost={ghostNow} compact={compact} />
        )}
      </View>
      <View style={[styles.center, { top: edge.top }]} pointerEvents="box-none">
        {!wk && <TimePill elapsedS={s.elapsedS} compact={compact} />}
        {session.trainer.source === 'waiting' ? (
          <Text style={[styles.warning, compact && styles.warningCompact]} numberOfLines={1}>
            Esperando al rodillo{trainerName ? ` (${trainerName})` : ''}… Pedalea para despertarlo;
            se conecta solo.
          </Text>
        ) : null}
        {session.trainer.source === 'simulator' ? (
          <Text style={[styles.simBadge, compact && { fontSize: 9 }]}>
            MODO SIMULADOR · los vatios son inventados
          </Text>
        ) : null}
        {styleWarning ? (
          <Text style={[styles.warning, compact && styles.warningCompact]}>{styleWarning}</Text>
        ) : null}
      </View>
      <View
        style={[styles.topRight, { top: edge.top, right: edge.right }]}
        pointerEvents="box-none"
      >
        <View
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
          pointerEvents="box-none"
        >
          {wk ? <WorkoutClock elapsedS={workoutPos} remainingS={wk.totalRemainingS} /> : null}
          <TopControls
            showMap={!mapless && !wk}
            exploring={exploring}
            northUp={northUp}
            onZoom={(d) => mapRef.current?.zoomBy(d)}
            onExplore={toggleExplore}
            onNorth={toggleNorth}
            onMenu={() => setMenuOpen(true)}
            compact={compact}
          />
        </View>
        {/* panel del rodillo / simulador debajo (el entreno lleva sus controles abajo) */}
        <View
          style={{ marginTop: compact ? 6 : 8, alignItems: 'flex-end' }}
          pointerEvents="box-none"
        >
          {wk ? null : session.trainer.source !== 'simulator' ? (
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
      </View>
      <RideMenu
        visible={menuOpen}
        actions={menuActions}
        onClose={() => setMenuOpen(false)}
        top={edge.top + (compact ? 44 : 50)}
        right={edge.right}
      />

      {exploring && (
        <Pressable
          onPress={toggleExplore}
          style={[styles.recenter, { bottom: edge.bottom + panelsH + 14 }]}
        >
          <Text style={styles.recenterText}>🚴 Volver al ciclista</Text>
        </Pressable>
      )}

      {/* antes de empezar: modo de ruta y botones */}
      {s.status === 'ready' && (
        <View style={[styles.readyBox, { bottom: edge.bottom + panelsH + 14 }]}>
          {!workout && !mapless && (
            <View style={styles.segment}>
              <Pressable
                style={[styles.seg, !session.loop && styles.segActive]}
                onPress={() => session.setLoop(false)}
              >
                <Text style={styles.segText}>Hasta el final</Text>
              </Pressable>
              <Pressable
                style={[styles.seg, session.loop && styles.segActive]}
                onPress={() => session.setLoop(true)}
              >
                <Text style={styles.segText}>Circuito</Text>
              </Pressable>
            </View>
          )}
          {session.trainer.source === 'trainer' && settings.autoStart && (
            <Text style={styles.autoHint}>Empieza al pedalear</Text>
          )}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Salir" variant="secondary" onPress={() => router.back()} compact />
            <Button title="Empezar" onPress={session.start} compact />
          </View>
        </View>
      )}

      {/* abajo: en móvil, un degradado oscuro en lugar de cajas (deja ver el mapa) */}
      {(compact || wk) && (
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(10,8,24,0)', 'rgba(10,8,24,0.55)', 'rgba(10,8,24,0.9)']}
          locations={[0, 0.45, 1]}
          style={[styles.shade, { height: panelsH + edge.bottom + 36 }]}
        />
      )}
      {/* abajo: datos (izquierda), perfil (centro), pendiente (derecha) */}
      {wk && workout ? (
        <>
          <View style={[styles.abs, { left: edge.left + 6, bottom: edge.bottom }]}>
            <WorkoutPower s={s} targetW={wk.targetW} compact={compact} />
          </View>
          <View
            style={[
              styles.abs,
              {
                left: edge.left + (compact ? 200 : 226),
                right: edge.right + 130,
                bottom: edge.bottom + 2,
              },
            ]}
          >
            <WorkoutChart
              steps={workout.steps}
              ftpW={settings.ftpW}
              height={compact ? 50 : 70}
              elapsedS={workoutPos}
              actualW={session.workoutActualW}
              version={Math.floor(workoutPos)}
              intensity={wk.intensity}
              deviation
            />
          </View>
          <View style={[styles.abs, { right: edge.right, bottom: edge.bottom }]}>
            <WorkoutControls
              state={wk}
              trainer={session.trainer}
              onIntensity={session.adjustWorkoutIntensity}
              onSkip={session.skipWorkoutStep}
              onMode={session.setTrainerMode}
            />
          </View>
          {s.status === 'riding' && (
            <WorkoutCountdown state={wk} steps={workout.steps} ftpW={settings.ftpW} />
          )}
        </>
      ) : (
        <View style={[styles.abs, { left: edge.left, bottom: edge.bottom }]}>
          {editing ? (
            <EditFieldsSheet
              fields={settings.rideFields}
              onChange={(f) => void useSettings.getState().update(db, { rideFields: f })}
              onClose={() => setEditing(false)}
              compact={compact}
            />
          ) : (
            <DataPanel
              s={s}
              ftpW={settings.ftpW}
              massKg={settings.riderMassKg}
              hr={hrProfileFromSettings(settings)}
              avgS={settings.powerAvgS}
              fields={settings.rideFields}
              onAvg={(v) => void useSettings.getState().update(db, { powerAvgS: v })}
              onEdit={() => setEditing(true)}
              compact={compact}
            />
          )}
        </View>
      )}
      {showProfile && (
        <View
          style={[
            compact ? styles.profileCompact : [hud.card, styles.profile],
            {
              left: edge.left + dataW + (compact ? 4 : 10),
              right: edge.right + gradeW + (compact ? 4 : 10),
              bottom: edge.bottom,
            },
          ]}
        >
          <View style={styles.bottomHeader}>
            <Text style={[styles.routeName, compact && { fontSize: 9 }]} numberOfLines={1}>
              {workout ? `${workout.name} · ${route.name}` : route.name}
              {session.loop ? ` · vuelta ${s.lap}` : ''}
            </Text>
            <Text style={[styles.remaining, compact && { fontSize: 9 }]}>
              {Math.round(s.progress * 100)} %
            </Text>
          </View>
          {workout && (
            <WorkoutChart
              steps={workout.steps}
              ftpW={settings.ftpW}
              height={compact ? 30 : 64}
              elapsedS={workoutPos}
              actualW={session.workoutActualW}
              version={Math.floor(workoutPos)}
              intensity={session.workout?.intensity ?? 1}
            />
          )}
          <ElevationProfile
            route={route.data}
            distanceM={s.positionM}
            height={workout ? (compact ? 14 : 30) : compact ? 34 : 58}
            showLabels={false}
            ghostM={ghostNow ? s.positionM + ghostNow.aheadM : null}
          />
          <View style={[styles.foot, compact && { gap: 20, marginTop: 0 }]}>
            <Text style={[styles.footNum, compact && { fontSize: 11 }]}>
              → {(s.positionM / 1000).toFixed(1).replace('.', ',')}
              <Text style={styles.footDim}>
                {' '}
                / {(route.data.totalDistanceM / 1000).toFixed(1).replace('.', ',')} km
              </Text>
            </Text>
            <Text style={[styles.footNum, compact && { fontSize: 11 }]}>
              ↗ {Math.round(s.ascentM)}
              <Text style={styles.footDim}> / {Math.round(route.data.totalAscentM)} m</Text>
            </Text>
          </View>
        </View>
      )}
      {showProfile && (
        <View style={[styles.abs, { right: edge.right, bottom: edge.bottom }]}>
          <GradePanel
            route={route.data}
            positionM={s.positionM}
            grade={s.route.grade}
            compact={compact}
          />
        </View>
      )}

      <LapToast split={s.lastSplit} compact={compact} />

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
  segment: { flexDirection: 'row', gap: 4 },
  seg: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  segActive: { backgroundColor: colors.accent },
  segText: { color: colors.text, fontWeight: '700', fontSize: 12 },
  autoHint: { color: colors.cta, fontWeight: '700', fontSize: 12, textAlign: 'center' },
  abs: { position: 'absolute' },
  hintsTL: { position: 'absolute', alignItems: 'flex-start', maxWidth: 300 },
  center: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 6 },
  topRight: { position: 'absolute', alignItems: 'flex-end' },
  profile: { position: 'absolute', paddingHorizontal: 12, paddingTop: 6, paddingBottom: 6, gap: 3 },
  profileCompact: {
    position: 'absolute',
    paddingHorizontal: 4,
    paddingTop: 2,
    paddingBottom: 3,
    gap: 1,
  },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  shadeTop: { position: 'absolute', left: 0, right: 0, top: 0 },
  warningCompact: { fontSize: 10, paddingVertical: 2, paddingHorizontal: 8, opacity: 0.92 },
  foot: { flexDirection: 'row', justifyContent: 'center', gap: 28, marginTop: 2 },
  footNum: { color: colors.text, fontWeight: '900', fontSize: 15, fontVariant: ['tabular-nums'] },
  footDim: { color: colors.textDim, fontWeight: '700' },
  recenter: {
    position: 'absolute',
    alignSelf: 'center',
    backgroundColor: colors.accent,
    borderRadius: 22,
    paddingHorizontal: 20,
    paddingVertical: 11,
  },
  recenterText: { color: '#fff', fontWeight: '900', fontSize: 15 },
  readyBox: {
    position: 'absolute',
    alignSelf: 'center',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(14, 11, 30, 0.82)',
    borderRadius: 16,
    padding: 12,
  },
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
  remaining: {
    color: colors.textDim,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    fontSize: 13,
  },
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
