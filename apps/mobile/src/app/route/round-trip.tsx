import { router, Stack } from 'expo-router';
import * as Location from 'expo-location';
import { useSQLiteContext } from 'expo-sqlite';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  formatDistance,
  formatDuration,
  generateRoundTrip,
  processRoute,
  routeToLineString,
  type ProcessedRoute,
} from '@mapride/core';
import { Button } from '../../components/Button';
import { ElevationProfile } from '../../components/ElevationProfile';
import { upsertRoute } from '../../db/routes';
import { useEstimate } from '../../features/routes/useEstimate';
import { RoutePreviewMap } from '../../map/maplibre/RoutePreviewMap';
import { colors } from '../../theme';
import { newId } from '../../util/id';
import { cardData } from '../../db/routes';

const DISTANCES_KM = [10, 20, 30, 40, 60];

/**
 * Ruta circular desde la ubicación actual. El GPS sólo se usa para el punto
 * de partida; la ruta la calcula BRouter (brouter.de) sobre OpenStreetMap.
 */
export default function RoundTripScreen() {
  const db = useSQLiteContext();
  const estimate = useEstimate();
  const [km, setKm] = useState(20);
  const [direction, setDirection] = useState(() => Math.floor(Math.random() * 360));
  const [origin, setOrigin] = useState<{ lat: number; lon: number } | null>(null);
  const [route, setRoute] = useState<ProcessedRoute | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const locate = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') throw new Error('Sin permiso de ubicación. Actívalo en Ajustes → MapRide → Ubicación.');
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const o = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    setOrigin(o);
    return o;
  };

  const generate = async (dir = direction) => {
    setError(null);
    try {
      setBusy('Buscando tu ubicación…');
      const o = origin ?? (await locate());
      setBusy('Calculando la ruta…');
      const res = await generateRoundTrip(o, km * 1000, dir, async (url) => {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`BRouter respondió ${r.status}`);
        return r.json();
      });
      setRoute(processRoute(res.points));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const another = () => {
    const d = (direction + 70 + Math.floor(Math.random() * 80)) % 360;
    setDirection(d);
    void generate(d);
  };

  const save = async () => {
    if (!route) return;
    const id = `import:${newId()}`;
    await upsertRoute(db, {
      id,
      name: `Circuito desde casa · ${Math.round(route.totalDistanceM / 1000)} km`,
      category: 'importadas',
      description: 'Ruta circular generada desde tu ubicación (BRouter sobre OpenStreetMap).',
      origin: 'imported',
      sourceNote: 'Generada con BRouter (© OpenStreetMap, elevación SRTM).',
      data: route,
    });
    router.replace({ pathname: '/route/[id]', params: { id } });
  };

  const line = useMemo(() => (route ? routeToLineString(route) : null), [route]);
  const est = route ? estimate(cardData(route).profile) : null;

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Ruta desde mi ubicación' }} />
      <View style={styles.left}>
        {line && route ? (
          <RoutePreviewMap route={line} bbox={route.bbox} />
        ) : (
          <View style={styles.placeholder}>
            {busy ? <ActivityIndicator color={colors.accent} size="large" /> : <Text style={styles.dim}>Elige distancia y pulsa Generar.</Text>}
          </View>
        )}
      </View>
      <ScrollView style={styles.right} contentContainerStyle={{ gap: 12, padding: 16 }}>
        <Text style={styles.title}>Circuito desde casa</Text>
        <Text style={styles.dim}>
          Empieza y acaba en tu ubicación, por carreteras reales. Ideal para el modo Circuito o para un entreno.
        </Text>
        <Text style={styles.label}>Distancia aproximada</Text>
        <View style={styles.chips}>
          {DISTANCES_KM.map((d) => (
            <Pressable key={d} style={[styles.chip, km === d && styles.chipActive]} onPress={() => setKm(d)}>
              <Text style={[styles.chipText, km === d && { color: '#fff' }]}>{d} km</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.row}>
          <Button title={busy ?? (route ? 'Regenerar' : 'Generar')} onPress={() => void generate()} disabled={!!busy} />
          {route && <Button title="Otra ruta" variant="secondary" onPress={another} disabled={!!busy} />}
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {route && (
          <>
            <View style={styles.stats}>
              <Stat label="Distancia" value={formatDistance(route.totalDistanceM)} />
              <Stat label="Desnivel +" value={`${Math.round(route.totalAscentM)} m`} />
              {est != null && <Stat label="Tiempo" value={`≈ ${formatDuration(est)}`} />}
            </View>
            <View style={styles.profile}>
              <ElevationProfile route={route} height={90} />
            </View>
            <Button title="Guardar ruta" variant="cta" onPress={() => void save()} />
          </>
        )}
        <Text style={styles.small}>
          Tu posición se envía a brouter.de (servicio público basado en OpenStreetMap) sólo para calcular la ruta; MapRide no la guarda.
        </Text>
      </ScrollView>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, flexDirection: 'row', backgroundColor: colors.bg },
  left: { flex: 1.3, padding: 16, paddingRight: 0 },
  right: { flex: 1 },
  placeholder: { flex: 1, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 24, fontWeight: '900' },
  dim: { color: colors.textDim },
  small: { color: colors.textDim, fontSize: 11 },
  label: { color: colors.textDim, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textDim, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10 },
  error: { color: colors.danger },
  stats: { flexDirection: 'row', gap: 10 },
  stat: { backgroundColor: colors.surface, borderRadius: 10, padding: 10, flex: 1 },
  value: { color: colors.text, fontSize: 18, fontWeight: '800' },
  profile: { backgroundColor: colors.surface, borderRadius: 10, padding: 6 },
});
