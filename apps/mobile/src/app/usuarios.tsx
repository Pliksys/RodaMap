import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { backend, backendConfig, type AdminUser } from '../services/backend';
import { useSettings } from '../state/settings';
import { colors } from '../theme';

const STATUS: Record<AdminUser['status'], string> = { active: 'Activo', pending: 'Pendiente', disabled: 'Desactivado' };
const dateFmt = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' });

/** Administración: aprobar o desactivar usuarios del servidor. */
export default function UsersScreen() {
  useSQLiteContext();
  const backendUrl = useSettings((s) => s.settings.backendUrl);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const cfg = await backendConfig(backendUrl);
    if (!cfg) return setError('Inicia sesión primero.');
    try {
      setUsers(await backend.adminUsers(cfg));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [backendUrl]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (u: AdminUser, action: 'approve' | 'disable') => {
    const cfg = await backendConfig(backendUrl);
    if (!cfg) return;
    try {
      await backend.adminSet(cfg, u.id, action);
      await load();
    } catch (e) {
      Alert.alert('No se pudo cambiar', e instanceof Error ? e.message : String(e));
    }
  };

  if (!users && !error) return <ActivityIndicator style={{ flex: 1 }} color={colors.accent} />;
  return (
    <ScrollView contentContainerStyle={styles.container}>
      {error && <Text style={styles.error}>{error}</Text>}
      {users?.map((u) => (
        <View key={u.id} style={styles.card}>
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>
              {u.name || u.email || `Usuario ${u.id}`}
              {u.isAdmin ? ' · admin' : ''}
            </Text>
            <Text style={styles.dim}>
              {u.email ? `${u.email} · ` : ''}
              {STATUS[u.status]} · desde {dateFmt.format(new Date(u.createdAt))}
            </Text>
          </View>
          {!u.isAdmin && u.status !== 'active' && <Button title="Aprobar" compact onPress={() => void act(u, 'approve')} />}
          {!u.isAdmin && u.status === 'active' && (
            <Button
              title="Desactivar"
              variant="secondary"
              compact
              onPress={() =>
                Alert.alert('Desactivar usuario', 'Se cerrarán sus sesiones y no podrá usar el servidor.', [
                  { text: 'Cancelar', style: 'cancel' },
                  { text: 'Desactivar', style: 'destructive', onPress: () => void act(u, 'disable') },
                ])
              }
            />
          )}
        </View>
      ))}
      {users?.length === 1 && <Text style={styles.dim}>Cuando alguien más inicie sesión, aparecerá aquí para que lo apruebes.</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 10, maxWidth: 720, width: '100%', alignSelf: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { color: colors.text, fontWeight: '800' },
  dim: { color: colors.textDim, fontSize: 12 },
  error: { color: colors.danger, textAlign: 'center' },
});
