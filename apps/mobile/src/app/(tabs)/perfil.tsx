import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDistance, formatDuration } from '@mapride/core';
import { Button } from '../../components/Button';
import { DeviceChips } from '../../components/DeviceChips';
import { Avatar } from '../../components/Avatar';
import { listActivities, type ActivitySummary } from '../../db/activities';
import { FormCard } from '../../features/home/FormCard';
import { RecordsCard } from '../../features/home/RecordsCard';
import { ZonesCard } from '../../components/ZonesCard';
import { useTraining } from '../../features/plans/useTraining';
import { hrProfileFromSettings, useSettings } from '../../state/settings';
import { colors } from '../../theme';
import { appVersionLabel } from '../../util/version';
import { useAccount } from '../../state/account';

const dateFmt = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' });

export default function ProfileTab() {
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const s = useSettings((st) => st.settings);
  const updateSettings = useSettings((st) => st.update);
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const training = useTraining(90);
  const dataVersion = useAccount((st) => st.dataVersion);
  useFocusEffect(
    useCallback(() => {
      void listActivities(db).then(setActivities);
      // dataVersion: recarga al llegar datos del servidor
    }, [db, dataVersion]),
  );
  const totals = activities.reduce(
    (t, a) => ({ time: t.time + a.elapsedS, dist: t.dist + a.distanceM, asc: t.asc + a.ascentM }),
    { time: 0, dist: 0, asc: 0 },
  );
  const wkg = s.riderMassKg > 0 ? s.ftpW / s.riderMassKg : 0;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + 12 }]}>
      <Text style={styles.h1}>Perfil</Text>
      <View style={styles.columns}>
        <View style={styles.column}>
          <View style={styles.card}>
            <View style={styles.rider}>
              <Pressable onPress={() => router.push('/personalizacion')}>
                <Avatar config={s.avatar} jersey={s.jerseyColor} size={64} />
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{s.riderName || 'Ciclista'}</Text>
                <Text style={styles.dim}>
                  {s.riderMassKg} kg · bici {String(s.bikeMassKg).replace('.', ',')} kg
                </Text>
              </View>
            </View>
            <View style={styles.statsRow}>
              <Stat label="FTP" value={`${s.ftpW} W`} />
              <Stat label="W/kg" value={wkg.toFixed(2).replace('.', ',')} />
              <Stat label="Pulso máx." value={`${s.maxHr}`} />
              <Stat label="CdA" value={String(s.cda).replace('.', ',')} />
            </View>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button title="Ajustes" variant="secondary" onPress={() => router.push('/settings')} style={{ flex: 1 }} />
              <Button title="Logros y trofeos" variant="secondary" onPress={() => router.push('/logros')} style={{ flex: 1 }} />
            </View>
          </View>

          <ZonesCard ftpW={s.ftpW} hr={hrProfileFromSettings(s)} onMethod={(m) => void updateSettings(db, { hrZoneMethod: m })} />

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Cuenta y Garmin Connect</Text>
            <Text style={styles.dim}>Inicia sesión con Apple y conecta tu cuenta de Garmin para subir tus actividades al guardarlas.</Text>
            <Button title="Cuenta y Garmin" variant="secondary" onPress={() => router.push('/garmin')} />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Trainiq</Text>
            <Text style={styles.dim}>Conecta tu calendario de Trainiq para tener sus entrenos de bici en Entrena.</Text>
            <Button title="Conectar Trainiq" variant="secondary" onPress={() => router.push('/trainiq')} />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Claude</Text>
            <Text style={styles.dim}>Deja que Claude lea tus actividades, rutas, entrenos y perfil para analizarlos contigo.</Text>
            <Button title="Conectar con Claude" variant="secondary" onPress={() => router.push('/claude')} />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Dispositivos</Text>
            <DeviceChips />
            <Button title="Gestionar dispositivos" variant="secondary" onPress={() => router.push('/devices')} />
          </View>
        </View>

        <View style={styles.column}>
          <RecordsCard records={training.records} massKg={s.riderMassKg} />
          <FormCard series={training.fitness} height={220} />
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Historial</Text>
            <View style={styles.statsRow}>
              <Stat label="Sesiones" value={String(activities.length)} />
              <Stat label="Tiempo" value={formatDuration(totals.time)} />
              <Stat label="Distancia" value={formatDistance(totals.dist)} />
              <Stat label="Desnivel" value={`${Math.round(totals.asc)} m`} />
            </View>
            {activities.slice(0, 5).map((a) => (
              <Pressable
                key={a.id}
                style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
                onPress={() => router.push({ pathname: '/activity/[id]', params: { id: a.id } })}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {a.routeName}
                  </Text>
                  <Text style={styles.dim}>{dateFmt.format(new Date(a.startedAt))}</Text>
                </View>
                <Text style={styles.rowStat}>{formatDuration(a.elapsedS)}</Text>
                <Text style={[styles.rowStat, { color: colors.power }]}>{Math.round(a.avgPowerW ?? 0)} W</Text>
              </Pressable>
            ))}
            {activities.length === 0 && <Text style={styles.dim}>Aún no hay actividades.</Text>}
            {activities.length > 5 && (
              <Button title="Ver todas las actividades" variant="ghost" onPress={() => router.push('/activities')} />
            )}
          </View>
        </View>
      </View>
      <Text style={styles.version}>MapRide {appVersionLabel()}</Text>
    </ScrollView>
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
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 14 },
  h1: { color: colors.text, fontSize: 26, fontWeight: '800' },
  version: { color: colors.textDim, textAlign: 'center', fontSize: 12, marginTop: 8 },
  columns: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  column: { flex: 1, gap: 14 },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 12 },
  cardTitle: { color: colors.text, fontWeight: '800', fontSize: 16 },
  rider: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { color: colors.text, fontSize: 20, fontWeight: '800' },
  dim: { color: colors.textDim },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
  stat: { width: '25%' },
  statLabel: { color: colors.textDim, fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  statValue: { color: colors.text, fontSize: 17, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surfaceAlt, borderRadius: 10, padding: 10 },
  rowTitle: { color: colors.text, fontWeight: '700' },
  rowStat: { color: colors.text, fontWeight: '600', minWidth: 60, textAlign: 'right' },
});
