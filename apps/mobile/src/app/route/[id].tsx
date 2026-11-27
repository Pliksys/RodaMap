import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatDistance, routeToLineString, steadyStateSpeed, formatDuration } from '@mapride/core';
import { Button } from '../../components/Button';
import { ElevationProfile } from '../../components/ElevationProfile';
import { CATEGORY_LABELS, deleteRoute, getRoute, setFavorite, type RouteRecord } from '../../db/routes';
import { Icon } from '../../components/Icon';
import { RoutePreviewMap } from '../../map/maplibre/RoutePreviewMap';
import { physicsFromSettings, useSettings } from '../../state/settings';
import { useDevices } from '../../state/devices';
import { colors } from '../../theme';

export default function RouteDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const settings = useSettings((s) => s.settings);
  const [route, setRoute] = useState<RouteRecord | null | undefined>(undefined);
  const devices = useDevices();
  useEffect(() => {
    void devices.connectSaved();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const trainerReady = devices.saved.trainer && devices.status.trainer === 'connected';
  const hrReady = devices.saved.hr && devices.status.hr === 'connected';

  useEffect(() => {
    getRoute(db, id).then(setRoute);
  }, [db, id]);

  const line = useMemo(() => (route ? routeToLineString(route.data) : null), [route]);

  /** Estimación del tiempo a ~75 % del FTP con el modelo físico. */
  const estimate = useMemo(() => {
    if (!route) return null;
    const p = physicsFromSettings(settings);
    const power = settings.ftpW * 0.75;
    const { dist, grade } = route.data;
    let t = 0;
    for (let i = 1; i < dist.length; i++) {
      const v = Math.max(1, steadyStateSpeed(power, grade[i - 1]!, p));
      t += (dist[i]! - dist[i - 1]!) / v;
    }
    return { seconds: t, power: Math.round(power) };
  }, [route, settings]);

  if (route === undefined) return <ActivityIndicator style={{ flex: 1 }} color={colors.accent} />;
  if (route === null) return <Text style={styles.missing}>Ruta no encontrada</Text>;

  const onDelete = () =>
    Alert.alert('Borrar ruta', `¿Borrar "${route.name}" de la biblioteca?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Borrar',
        style: 'destructive',
        onPress: async () => {
          await deleteRoute(db, route.id);
          router.back();
        },
      },
    ]);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: route.name }} />
      <View style={styles.left}>
        {line && <RoutePreviewMap route={line} bbox={route.data.bbox} />}
      </View>
      <ScrollView style={styles.right} contentContainerStyle={{ gap: 14, padding: 16 }}>
        <Text style={styles.category}>{CATEGORY_LABELS[route.category]}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={[styles.title, { flex: 1 }]}>{route.name}</Text>
          <Pressable
            hitSlop={10}
            onPress={async () => {
              await setFavorite(db, route.id, !route.favorite);
              setRoute({ ...route, favorite: !route.favorite });
            }}
          >
            <Icon name={route.favorite ? 'star' : 'starOutline'} size={28} color={route.favorite ? colors.power : colors.textDim} />
          </Pressable>
        </View>
        {route.region ? <Text style={styles.dim}>{route.region}</Text> : null}
        {route.description ? <Text style={styles.text}>{route.description}</Text> : null}

        <View style={styles.stats}>
          <Stat label="Distancia" value={formatDistance(route.distanceM)} />
          <Stat label="Desnivel +" value={`${Math.round(route.ascentM)} m`} />
          <Stat label="Altitud máx." value={route.maxEleM != null ? `${Math.round(route.maxEleM)} m` : '—'} />
          {estimate && <Stat label={`Tiempo a ${estimate.power} W`} value={formatDuration(estimate.seconds)} />}
        </View>

        <View style={styles.profile}>
          <ElevationProfile route={route.data} height={110} />
        </View>
        {!route.data.hasElevation && (
          <Text style={styles.warning}>Este archivo no trae elevación: la ruta será llana.</Text>
        )}

        {devices.saved.trainer ? (
          <>
            <Button title="Rodar" onPress={() => router.push({ pathname: '/ride/[id]', params: { id: route.id } })} />
            <Text style={styles.hint}>
              Rodillo: {devices.saved.trainer.name}
              {trainerReady ? ' (conectado)' : ' (no conectado: se esperará a que conecte)'}
              {' · '}Pulso: {hrReady ? devices.saved.hr!.name : devices.saved.hr ? `${devices.saved.hr.name} (no conectado)` : '—'}
            </Text>
            <Button
              title="Rodar con simulador"
              variant="secondary"
              onPress={() => router.push({ pathname: '/ride/[id]', params: { id: route.id, sim: '1' } })}
            />
          </>
        ) : (
          <>
            <Button
              title="Rodar con simulador"
              onPress={() => router.push({ pathname: '/ride/[id]', params: { id: route.id, sim: '1' } })}
            />
            <Text style={styles.hint}>Sin rodillo emparejado: los vatios los genera el simulador.</Text>
          </>
        )}
        <Button title="Dispositivos" variant="secondary" onPress={() => router.push('/devices')} />
        <Button
          title="🧪 Prueba 3D (beta)"
          variant="ghost"
          onPress={() => router.push({ pathname: '/scene3d/[id]', params: { id: route.id } })}
        />

        {route.sourceNote ? <Text style={styles.source}>{route.sourceNote}</Text> : null}
        {route.origin === 'imported' && <Button title="Borrar ruta" variant="secondary" onPress={onDelete} />}
      </ScrollView>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, flexDirection: 'row', backgroundColor: colors.bg },
  left: { flex: 1.3, padding: 16, paddingRight: 0 },
  right: { flex: 1 },
  category: { color: colors.accent, fontWeight: '700', textTransform: 'uppercase', fontSize: 12 },
  title: { color: colors.text, fontSize: 24, fontWeight: '800' },
  dim: { color: colors.textDim },
  text: { color: colors.text },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: { backgroundColor: colors.surface, borderRadius: 10, padding: 10, minWidth: 110 },
  statLabel: { color: colors.textDim, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  statValue: { color: colors.text, fontSize: 18, fontWeight: '700' },
  profile: { backgroundColor: colors.surface, borderRadius: 10, padding: 6 },
  warning: { color: colors.power },
  hint: { color: colors.textDim, fontSize: 12, textAlign: 'center' },
  source: { color: colors.textDim, fontSize: 11 },
  missing: { color: colors.text, padding: 24 },
});
