import { router, Stack } from 'expo-router';
import * as Location from 'expo-location';
import { useSQLiteContext } from 'expo-sqlite';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  distanceForDuration,
  estimateRideTimeS,
  formatDistance,
  formatDuration,
  planRoundTrip,
  processRoute,
  routeToLineString,
  TERRAIN_M_PER_KM,
  type ProcessedRoute,
  type Terrain,
} from '@mapride/core';
import { Button } from '../../components/Button';
import { ElevationProfile } from '../../components/ElevationProfile';
import { cardData, upsertRoute } from '../../db/routes';
import { RoutePreviewMap } from '../../map/maplibre/RoutePreviewMap';
import { physicsFromSettings, useSettings } from '../../state/settings';
import { colors } from '../../theme';
import { newId } from '../../util/id';

type Mode = 'distance' | 'time';
type Climb = 'any' | Terrain | 'custom';

const DISTANCES_KM = [10, 20, 30, 40, 60, 80];
const DURATIONS_MIN = [45, 60, 90, 120, 180];
const CLIMB_LABEL: Record<Exclude<Climb, 'custom'>, string> = {
  any: 'Cualquiera',
  llano: 'Llano',
  ondulado: 'Ondulado',
  montaña: 'Montaña',
};

/** "1:30", "1h30", "90" → minutos. */
function parseMinutes(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/\s/g, '');
  const hm = /^(\d+)[:h](\d{1,2})?m?$/.exec(t);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  const m = /^(\d+)(m|min)?$/.exec(t);
  return m ? Number(m[1]) : null;
}

/** 45 → "45′", 90 → "1h30", 120 → "2h". */
const durationLabel = (m: number): string =>
  m < 60 ? `${m}′` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;

const parseNum = (text: string): number | null => {
  const v = Number.parseFloat(text.replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
};

/**
 * Ruta circular desde la ubicación actual, por distancia o por tiempo y con
 * desnivel orientativo. El GPS sólo se usa para el punto de partida; la ruta
 * la calcula BRouter (brouter.de) sobre OpenStreetMap.
 */
export default function RoundTripScreen() {
  const db = useSQLiteContext();
  const settings = useSettings((s) => s.settings);
  const physics = useMemo(() => physicsFromSettings(settings), [settings]);
  const power = settings.ftpW * 0.75;

  const [mode, setMode] = useState<Mode>('distance');
  const [km, setKm] = useState(20);
  const [kmText, setKmText] = useState('');
  const [minutes, setMinutes] = useState(90);
  const [timeText, setTimeText] = useState('');
  const [climb, setClimb] = useState<Climb>('any');
  const [climbText, setClimbText] = useState('');
  const [direction, setDirection] = useState(() => Math.floor(Math.random() * 360));
  const [origin, setOrigin] = useState<{ lat: number; lon: number } | null>(null);
  const [route, setRoute] = useState<ProcessedRoute | null>(null);
  const [target, setTarget] = useState<{ km: number; ascent: number | null; minutes: number | null } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const effKm = (kmText && parseNum(kmText)) || km;
  const effMin = (timeText && parseMinutes(timeText)) || minutes;

  const locate = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') throw new Error('Sin permiso de ubicación. Actívalo en Ajustes → MapRide → Ubicación.');
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    const o = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    setOrigin(o);
    return o;
  };

  const fetchJson = async (url: string) => {
    const r = await fetch(url);
    if (!r.ok) {
      const body = (await r.text().catch(() => '')).trim().slice(0, 140);
      throw new Error(`BRouter respondió ${r.status}${body ? `: ${body}` : ''}`);
    }
    return r.json();
  };

  /** Desnivel objetivo (m) para una distancia dada. */
  const ascentFor = (distM: number): number | null => {
    if (climb === 'any') return null;
    if (climb === 'custom') return parseNum(climbText);
    return Math.round((distM / 1000) * TERRAIN_M_PER_KM[climb]);
  };

  const generate = async (dir = direction) => {
    setError(null);
    if (climb === 'custom' && !parseNum(climbText)) {
      setError('Escribe el desnivel en metros.');
      return;
    }
    try {
      setBusy('Buscando tu ubicación…');
      const o = origin ?? (await locate());

      // Distancia objetivo: directa o a partir del tiempo con el modelo físico.
      let targetM = effKm * 1000;
      if (mode === 'time') {
        const perKm =
          climb === 'any' ? 6 : climb === 'custom' ? 0 : TERRAIN_M_PER_KM[climb];
        targetM = distanceForDuration(effMin * 60, perKm, power, physics);
        if (climb === 'custom') {
          // Con desnivel fijo, el desnivel por km depende de la distancia: una iteración.
          const a = parseNum(climbText)!;
          targetM = distanceForDuration(effMin * 60, a / (targetM / 1000), power, physics);
        }
      }

      setBusy(climb === 'any' ? 'Calculando la ruta…' : 'Probando varias direcciones…');
      let res = await planRoundTrip(o, { targetM, targetAscentM: ascentFor(targetM), directionDeg: dir }, fetchJson);
      let processed = processRoute(res.points);

      // Por tiempo: si la ruta real se desvía más de un 12 %, se reescala una vez.
      if (mode === 'time') {
        const est = estimateRideTimeS(cardData(processed).profile, power, physics);
        if (Math.abs(est - effMin * 60) / (effMin * 60) > 0.12) {
          setBusy('Ajustando al tiempo…');
          const scaled = (processed.totalDistanceM * effMin * 60) / est;
          try {
            const again = await planRoundTrip(
              o,
              { targetM: scaled, targetAscentM: ascentFor(scaled), directionDeg: res.directionDeg },
              fetchJson,
              { candidates: 1 },
            );
            const p2 = processRoute(again.points);
            const est2 = estimateRideTimeS(cardData(p2).profile, power, physics);
            if (Math.abs(est2 - effMin * 60) < Math.abs(est - effMin * 60)) {
              res = again;
              processed = p2;
            }
          } catch {
            // nos quedamos con la primera
          }
        }
      }
      setDirection(res.directionDeg);
      setRoute(processed);
      setTarget({ km: targetM / 1000, ascent: ascentFor(targetM), minutes: mode === 'time' ? effMin : null });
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
    const km = Math.round(route.totalDistanceM / 1000);
    await upsertRoute(db, {
      id,
      name: `Circuito desde casa · ${km} km · +${Math.round(route.totalAscentM)} m`,
      category: 'importadas',
      description: 'Ruta circular generada desde tu ubicación (BRouter sobre OpenStreetMap).',
      origin: 'imported',
      sourceNote: 'Generada con BRouter (© OpenStreetMap, elevación SRTM).',
      data: route,
    });
    router.replace({ pathname: '/route/[id]', params: { id } });
  };

  const line = useMemo(() => (route ? routeToLineString(route) : null), [route]);
  const est = useMemo(() => (route ? estimateRideTimeS(cardData(route).profile, power, physics) : null), [route, power, physics]);

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Ruta desde mi ubicación' }} />
      <View style={styles.left}>
        {line && route ? (
          <RoutePreviewMap route={line} bbox={route.bbox} />
        ) : (
          <View style={styles.placeholder}>
            {busy ? (
              <>
                <ActivityIndicator color={colors.accent} size="large" />
                <Text style={styles.dim}>{busy}</Text>
              </>
            ) : (
              <Text style={styles.dim}>Elige distancia o tiempo y pulsa Generar.</Text>
            )}
          </View>
        )}
      </View>
      <ScrollView style={styles.right} contentContainerStyle={{ gap: 10, padding: 16 }} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Circuito desde casa</Text>

        <View style={styles.segment}>
          <Seg label="Por distancia" active={mode === 'distance'} onPress={() => setMode('distance')} />
          <Seg label="Por tiempo" active={mode === 'time'} onPress={() => setMode('time')} />
        </View>

        {mode === 'distance' ? (
          <>
            <Text style={styles.label}>Distancia</Text>
            <View style={styles.chips}>
              {DISTANCES_KM.map((d) => (
                <Chip key={d} label={`${d} km`} active={!kmText && km === d} onPress={() => { setKm(d); setKmText(''); }} />
              ))}
              <TextInput
                style={[styles.input, kmText ? styles.inputActive : null]}
                value={kmText}
                onChangeText={setKmText}
                placeholder="Otra (km)"
                placeholderTextColor={colors.textDim}
                keyboardType="decimal-pad"
                returnKeyType="done"
              />
            </View>
          </>
        ) : (
          <>
            <Text style={styles.label}>Tiempo aproximado</Text>
            <View style={styles.chips}>
              {DURATIONS_MIN.map((m) => (
                <Chip key={m} label={durationLabel(m)} active={!timeText && minutes === m} onPress={() => { setMinutes(m); setTimeText(''); }} />
              ))}
              <TextInput
                style={[styles.input, timeText ? styles.inputActive : null]}
                value={timeText}
                onChangeText={setTimeText}
                placeholder="h:mm"
                placeholderTextColor={colors.textDim}
                keyboardType="numbers-and-punctuation"
                returnKeyType="done"
              />
            </View>
            <Text style={styles.small}>Con tu FTP de {settings.ftpW} W al 75 % ({Math.round(power)} W) y el modelo físico.</Text>
          </>
        )}

        <Text style={styles.label}>Desnivel</Text>
        <View style={styles.chips}>
          {(Object.keys(CLIMB_LABEL) as Exclude<Climb, 'custom'>[]).map((c) => (
            <Chip key={c} label={CLIMB_LABEL[c]} active={climb === c} onPress={() => setClimb(c)} />
          ))}
          <TextInput
            style={[styles.input, climb === 'custom' ? styles.inputActive : null]}
            value={climbText}
            onChangeText={(t) => {
              setClimbText(t);
              setClimb(t ? 'custom' : 'any');
            }}
            placeholder="+ m"
            placeholderTextColor={colors.textDim}
            keyboardType="number-pad"
            returnKeyType="done"
          />
        </View>
        {climb !== 'any' && (
          <Text style={styles.small}>Se prueban 3 direcciones y se elige la más parecida; el terreno de tu zona manda.</Text>
        )}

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
            {target && (
              <Text style={styles.small}>
                Objetivo: {target.minutes ? `${formatDuration(target.minutes * 60)} (≈ ${Math.round(target.km)} km)` : `${Math.round(target.km)} km`}
                {target.ascent != null ? ` · +${target.ascent} m` : ''}
              </Text>
            )}
            <View style={styles.profile}>
              <ElevationProfile route={route} height={80} />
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

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress(): void }) {
  return (
    <Pressable style={[styles.chip, active && styles.chipActive]} onPress={onPress}>
      <Text style={[styles.chipText, active && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

function Seg({ label, active, onPress }: { label: string; active: boolean; onPress(): void }) {
  return (
    <Pressable style={[styles.seg, active && styles.segActive]} onPress={onPress}>
      <Text style={styles.segText}>{label}</Text>
    </Pressable>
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
  left: { flex: 1.2, padding: 16, paddingRight: 0 },
  right: { flex: 1 },
  placeholder: { flex: 1, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', gap: 10 },
  title: { color: colors.text, fontSize: 22, fontWeight: '900' },
  dim: { color: colors.textDim },
  small: { color: colors.textDim, fontSize: 11 },
  label: { color: colors.textDim, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginTop: 4 },
  segment: { flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: 10, padding: 3 },
  seg: { flex: 1, paddingVertical: 7, borderRadius: 8, alignItems: 'center' },
  segActive: { backgroundColor: colors.accent },
  segText: { color: colors.text, fontWeight: '700' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.textDim, fontWeight: '700' },
  input: {
    minWidth: 84,
    color: colors.text,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  inputActive: { borderColor: colors.accent },
  row: { flexDirection: 'row', gap: 10, marginTop: 4 },
  error: { color: colors.danger },
  stats: { flexDirection: 'row', gap: 10 },
  stat: { backgroundColor: colors.surface, borderRadius: 10, padding: 10, flex: 1 },
  value: { color: colors.text, fontSize: 18, fontWeight: '800' },
  profile: { backgroundColor: colors.surface, borderRadius: 10, padding: 6 },
});
