import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useKeepAwake } from 'expo-keep-awake';
import { NavigationBar } from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, BackHandler, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { formatDistance, routeStateAt, routeToLineString } from '@mapride/core';
import { Button } from '../../components/Button';
import { ElevationProfile } from '../../components/ElevationProfile';
import { RiderMarker } from '../../components/RiderMarker';
import { saveActivity } from '../../db/activities';
import type { RouteRecord } from '../../db/routes';
import { MapLibreRideMap } from '../../map/maplibre/MapLibreRideMap';
import { resolveMapStyle } from '../../map/styles';
import type { RideMapHandle } from '../../map/types';
import { useSettings } from '../../state/settings';
import { useDevices } from '../../state/devices';
import { colors } from '../../theme';
import { newId } from '../../util/id';
import { MetricsBar } from './MetricsBar';
import { SimulatorPanel } from './SimulatorPanel';
import { TrainerPanel } from './TrainerPanel';
import { useRideSession } from './useRideSession';

const PROFILE_HEIGHT = 96;
const PROFILE_HEIGHT_COMPACT = 52;
/** Pantallas bajas en horizontal (móviles, iPhone): interfaz compacta. */
const COMPACT_MAX_HEIGHT = 520;

export function RideView({ route, useSimulator }: { route: RouteRecord; useSimulator: boolean }) {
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
  const session = useRideSession(route.data, settings, mapRef, useSimulator);
  const trainerName = useDevices((d) => d.saved.trainer?.name);
  const { snapshot: s } = session;
  const [saving, setSaving] = useState(false);

  const line = useMemo(() => routeToLineString(route.data), [route.data]);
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
    const id = newId();
    try {
      await saveActivity(
        db,
        { id, routeId: route.id, routeName: route.name, startedAt: session.startedAt ?? Date.now() },
        summary,
        session.engine.getSamples(),
      );
      router.replace({ pathname: '/activity/[id]', params: { id } });
    } catch (e) {
      setSaving(false);
      Alert.alert('No se pudo guardar', String(e));
    }
  }, [db, route.id, route.name, session.engine, session.startedAt]);

  /** true si la sesión la termina el usuario (no la llegada a meta). */
  const endedByUserRef = useRef(false);

  const discard = useCallback(() => {
    endedByUserRef.current = true;
    session.finish();
    router.back();
  }, [session]);

  const confirmFinish = useCallback(() => {
    session.pause();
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

  return (
    <View style={styles.screen}>
      <StatusBar hidden />
      <NavigationBar hidden />
      <MapLibreRideMap ref={mapRef} route={line} initialCamera={initialCamera} focusOffsetTop={focusOffsetTop} />
      <RiderMarker x={width / 2} y={markerY} />

      <View style={[styles.top, { top: edge.top, left: edge.left, right: edge.right }]} pointerEvents="box-none">
        <MetricsBar s={s} compact={compact} />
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

      <View style={[styles.right, { right: edge.right, top: edge.top + panelTop }]} pointerEvents="box-none">
        {session.trainer.source !== 'simulator' ? (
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
        {s.status === 'ready' && <Button title="Empezar" onPress={session.start} compact={compact} />}
        {s.status === 'riding' && <Button title="Pausa" variant="secondary" onPress={session.pause} compact={compact} />}
        {s.status === 'paused' && <Button title="Seguir" onPress={session.resume} compact={compact} />}
        {s.status !== 'ready' && s.status !== 'finished' && (
          <Button title="Terminar" variant="danger" onPress={confirmFinish} compact={compact} />
        )}
        {s.status === 'ready' && <Button title="Salir" variant="secondary" onPress={() => router.back()} compact={compact} />}
        {s.status === 'paused' && <Text style={styles.paused}>EN PAUSA</Text>}
      </View>

      <View style={[styles.bottom, { left: edge.left, right: edge.right, bottom: edge.bottom }]}>
        <View style={styles.bottomHeader}>
          <Text style={styles.routeName} numberOfLines={1}>
            {route.name}
          </Text>
          <Text style={styles.remaining}>
            Faltan {formatDistance(s.remainingM, true)} · {Math.round(s.progress * 100)} %
          </Text>
        </View>
        <ElevationProfile route={route.data} distanceM={s.distanceM} height={compact ? PROFILE_HEIGHT_COMPACT : PROFILE_HEIGHT} showLabels={!compact} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  top: { position: 'absolute', gap: 6 },
  right: { position: 'absolute' },
  left: { position: 'absolute', gap: 10, width: 130 },
  bottom: {
    position: 'absolute',
    backgroundColor: colors.overlay,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingTop: 4,
    paddingBottom: 6,
  },
  bottomHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  routeName: { color: colors.text, fontWeight: '700', flexShrink: 1 },
  remaining: { color: colors.textDim, fontVariant: ['tabular-nums'] },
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
