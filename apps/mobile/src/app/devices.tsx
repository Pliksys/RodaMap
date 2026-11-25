import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Peripheral } from 'react-native-ble-manager';
import type { TrainerMode } from '@mapride/core';
import { scan, type ScanHandle } from '../ble/ble';
import type { ConnectionStatus } from '../ble/connection';
import { Button } from '../components/Button';
import {
  deviceName,
  getTrainerDevice,
  heartRateDiagnostics,
  kindFromAdvertising,
  sensorHub,
  trainerInfo,
  useDevices,
  type DeviceRole,
} from '../state/devices';
import { colors } from '../theme';

const STATUS_LABEL: Record<ConnectionStatus, { text: string; color: string }> = {
  connected: { text: 'Conectado', color: colors.ok },
  connecting: { text: 'Conectando…', color: colors.power },
  reconnecting: { text: 'Reconectando…', color: colors.power },
  error: { text: 'Error', color: colors.danger },
  disconnected: { text: 'Desconectado', color: colors.textDim },
};

const KIND_LABEL = { ftms: 'Rodillo FTMS', power: 'Potenciómetro (sólo lectura)', hr: 'Pulsómetro' } as const;

/** Refresca la vista periódicamente para mostrar lecturas en vivo. */
function useTicker(ms: number) {
  const [, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export default function DevicesScreen() {
  useTicker(500);
  const { saved, connectSaved } = useDevices();
  useEffect(() => {
    void connectSaved();
  }, [connectSaved]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.columns}>
        <DeviceCard role="trainer" title="Rodillo" />
        <DeviceCard role="hr" title="Pulsómetro" />
      </View>
      <Text style={styles.hint}>
        Cierra Zwift, la app del fabricante u otras apps que estén conectadas al rodillo: normalmente sólo admite un
        controlador a la vez.
        {Platform.OS === 'android' && Number(Platform.Version) < 31
          ? ' En esta versión de Android la ubicación debe estar activada para buscar dispositivos.'
          : ''}
      </Text>
      {!saved.trainer && (
        <Text style={styles.hint}>Sin rodillo emparejado, las sesiones usan el simulador.</Text>
      )}
    </ScrollView>
  );
}

function DeviceCard({ role, title }: { role: DeviceRole; title: string }) {
  const db = useSQLiteContext();
  const { saved, status, error, pair, forget, connectSaved } = useDevices();
  const device = saved[role];
  const st = STATUS_LABEL[status[role]];
  const [scanning, setScanning] = useState(false);
  const [found, setFound] = useState<Peripheral[]>([]);
  const [scanError, setScanError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<string | null>(null);
  const scanRef = useRef<ScanHandle | null>(null);

  useEffect(() => () => scanRef.current?.stop(), []);

  // Se escanea sin filtro: muchos rodillos no anuncian FTMS hasta conectar.
  const matchesRole = (p: Peripheral) => {
    const k = kindFromAdvertising(p);
    return role === 'hr' ? k === 'hr' : k === 'ftms' || k === 'power';
  };
  const compatible = found.filter(matchesRole);
  const others = found.filter((p) => !matchesRole(p) && (p.name || p.advertising?.localName));

  const startScan = async () => {
    setFound([]);
    setScanError(null);
    setScanning(true);
    try {
      scanRef.current = await scan(
        [],
        12,
        (p) => setFound((prev) => (prev.some((x) => x.id === p.id) ? prev : [...prev, p].sort((a, b) => b.rssi - a.rssi))),
        () => setScanning(false),
      );
    } catch (e) {
      setScanning(false);
      setScanError(e instanceof Error ? e.message : String(e));
    }
  };

  const choose = async (p: Peripheral) => {
    scanRef.current?.stop();
    setPairing(deviceName(p));
    setScanError(null);
    try {
      await pair(db, role, p);
      setFound([]);
    } catch (e) {
      setScanError(e instanceof Error ? e.message : String(e));
    } finally {
      setPairing(null);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {device ? (
        <>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.deviceName}>{device.name}</Text>
              <Text style={styles.dim}>{KIND_LABEL[device.kind]}</Text>
            </View>
            <Text style={[styles.status, { color: st.color }]}>{st.text}</Text>
          </View>
          {error[role] && status[role] !== 'connected' ? <Text style={styles.error}>{error[role]}</Text> : null}
          {status[role] === 'connected' && <LiveValues role={role} />}
          {role === 'trainer' && status.trainer === 'connected' && <TrainerTest />}
          <View style={styles.actions}>
            {status[role] !== 'connected' && <Button title="Reconectar" compact onPress={() => void connectSaved()} />}
            <Button title="Olvidar" variant="secondary" compact onPress={() => void forget(db, role)} />
          </View>
        </>
      ) : (
        <Text style={styles.dim}>Ninguno emparejado.</Text>
      )}

      <View style={styles.actions}>
        <Button
          title={scanning ? 'Buscando…' : device ? 'Buscar otro' : 'Buscar'}
          variant={device ? 'secondary' : 'primary'}
          compact
          disabled={scanning}
          onPress={startScan}
        />
        {scanning && <ActivityIndicator color={colors.accent} />}
      </View>
      {scanError ? <Text style={styles.error}>{scanError}</Text> : null}
      {pairing ? <Text style={styles.dim}>Conectando con {pairing}…</Text> : null}
      {compatible.map((p) => (
        <FoundRow key={p.id} p={p} onPress={() => choose(p)} />
      ))}
      {others.length > 0 && (
        <>
          <Text style={styles.subTitle}>
            Otros dispositivos{role === 'trainer' ? ' (si tu rodillo no sale arriba, búscalo aquí)' : ''}
          </Text>
          {others.map((p) => (
            <FoundRow key={p.id} p={p} onPress={() => choose(p)} />
          ))}
        </>
      )}
      {!scanning && found.length > 0 && compatible.length === 0 && role === 'trainer' ? (
        <Text style={styles.hint}>
          Ningún dispositivo anuncia FTMS. Pedalea para despertar el rodillo, desconéctalo de otras apps o del
          reloj/ciclocomputador y prueba con los de "Otros dispositivos".
        </Text>
      ) : null}
    </View>
  );
}

function FoundRow({ p, onPress }: { p: Peripheral; onPress(): void }) {
  const kind = kindFromAdvertising(p);
  return (
    <Pressable style={({ pressed }) => [styles.found, pressed && { opacity: 0.6 }]} onPress={onPress}>
      <View style={{ flex: 1 }}>
        <Text style={styles.foundName}>{deviceName(p)}</Text>
        <Text style={styles.dim}>{kind ? KIND_LABEL[kind] : 'Tipo desconocido (se comprueba al conectar)'}</Text>
      </View>
      <Text style={styles.dim}>{p.rssi} dBm</Text>
    </Pressable>
  );
}

function LiveValues({ role }: { role: DeviceRole }) {
  const now = Date.now();
  const r = sensorHub.readings(now);
  if (role === 'hr' && r.heartRateBpm == null) {
    const d = heartRateDiagnostics();
    const msg = !d?.lastPacketAt
      ? 'Conectado, pero aún no llegan datos. ¿Lo llevas puesto? Algunos sólo emiten con contacto con la piel.'
      : now - d.lastPacketAt > 5000
        ? 'Hace más de 5 s que no llegan datos.'
        : d.lastRawBpm === 0
          ? 'El sensor envía 0 ppm: no detecta pulso (colócalo bien o humedece los electrodos).'
          : null;
    return (
      <View style={{ gap: 4 }}>
        <Text style={[styles.liveValue, { color: colors.hr }]}>— ppm</Text>
        {msg ? <Text style={styles.hint}>{msg}</Text> : null}
      </View>
    );
  }
  return role === 'trainer' ? (
    <View style={styles.live}>
      <Text style={[styles.liveValue, { color: colors.power }]}>{r.powerW ?? '—'} W</Text>
      <Text style={styles.liveValue}>{r.cadenceRpm != null ? Math.round(r.cadenceRpm) : '—'} rpm</Text>
    </View>
  ) : (
    <View style={styles.live}>
      <Text style={[styles.liveValue, { color: colors.hr }]}>{r.heartRateBpm ?? '—'} ppm</Text>
    </View>
  );
}

/** Pruebas manuales del control del rodillo. */
function TrainerTest() {
  const info = trainerInfo();
  const [result, setResult] = useState<string | null>(null);
  if (!info) return null;
  const run = async (label: string, mode: TrainerMode) => {
    setResult(`${label}: enviando…`);
    try {
      await getTrainerDevice()?.setMode(mode);
      setResult(`${label}: ✓ aceptado`);
    } catch (e) {
      setResult(`${label}: ✗ ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const yes = (b: boolean) => (b ? '✓' : '✗');
  return (
    <View style={styles.test}>
      <Text style={styles.dim}>
        ERG {yes(info.capabilities.erg)} · Simulación {yes(info.capabilities.simulation)}
        {info.powerRange ? ` · Rango ${info.powerRange.minW}–${info.powerRange.maxW} W` : ''}
      </Text>
      {info.kind === 'ftms' && (
        <View style={styles.actions}>
          <Button title="ERG 100 W" variant="secondary" compact onPress={() => run('ERG 100 W', { kind: 'erg', targetPowerW: 100 })} />
          <Button title="ERG 200 W" variant="secondary" compact onPress={() => run('ERG 200 W', { kind: 'erg', targetPowerW: 200 })} />
          <Button title="Pendiente 0 %" variant="secondary" compact onPress={() => run('Pendiente 0 %', { kind: 'simulation', grade: 0 })} />
          <Button title="Pendiente 6 %" variant="secondary" compact onPress={() => run('Pendiente 6 %', { kind: 'simulation', grade: 0.06 })} />
        </View>
      )}
      {result ? <Text style={styles.dim}>{result}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12 },
  columns: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  card: { flex: 1, backgroundColor: colors.surface, borderRadius: 12, padding: 14, gap: 10 },
  cardTitle: { color: colors.accent, fontWeight: '800', textTransform: 'uppercase', fontSize: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  deviceName: { color: colors.text, fontSize: 17, fontWeight: '700' },
  status: { fontWeight: '700' },
  dim: { color: colors.textDim },
  error: { color: colors.danger },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  found: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceAlt,
    borderRadius: 8,
    padding: 10,
    gap: 8,
  },
  foundName: { color: colors.text, fontWeight: '600' },
  subTitle: { color: colors.textDim, fontWeight: '700', fontSize: 12, marginTop: 4 },
  live: { flexDirection: 'row', gap: 20 },
  liveValue: { color: colors.text, fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  test: { gap: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  hint: { color: colors.textDim, fontSize: 13 },
});
