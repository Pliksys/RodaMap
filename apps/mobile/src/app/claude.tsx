import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button } from '../components/Button';
import { backend, backendConfig, type ClaudeConnection } from '../services/backend';
import { useSettings } from '../state/settings';
import { colors } from '../theme';

const DEFAULT_MCP_URL = 'https://mapride.pliksys.com/mcp';

/**
 * Conector de Claude (MCP): explica cómo añadirlo, genera el código de 6 cifras con
 * el que se autoriza y muestra las conexiones para revocarlas.
 */
export default function ClaudeScreen() {
  const backendUrl = useSettings((s) => s.settings.backendUrl);
  const [mcpUrl, setMcpUrl] = useState(DEFAULT_MCP_URL);
  const [connections, setConnections] = useState<ClaudeConnection[] | null>(null);
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (fn: (cfg: NonNullable<Awaited<ReturnType<typeof backendConfig>>>) => Promise<void>) => {
      setError(null);
      const cfg = await backendConfig(backendUrl);
      if (!cfg) return setError('Primero inicia sesión en Perfil → Cuenta y Garmin.');
      setBusy(true);
      try {
        await fn(cfg);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [backendUrl],
  );

  const refresh = useCallback(
    () =>
      run(async (cfg) => {
        const r = await backend.claudeConnections(cfg);
        setConnections(r.connections);
        setMcpUrl(r.mcpUrl);
      }),
    [run],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Cuenta atrás del código; al caducar, se borra y se recargan las conexiones
  // (si se ha usado, ya aparece la nueva).
  useEffect(() => {
    if (!code) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= code.expiresAt) {
        setCode(null);
        void refresh();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [code, refresh]);

  const newCode = () =>
    run(async (cfg) => {
      const r = await backend.claudeLinkCode(cfg);
      setNow(Date.now());
      setCode({ code: r.code, expiresAt: Date.parse(r.expiresAt) });
    });

  const revoke = (c: ClaudeConnection) =>
    Alert.alert('Desconectar', `${c.name} dejará de poder leer tus datos de MapRide.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desconectar',
        style: 'destructive',
        onPress: () =>
          void run(async (cfg) => {
            await backend.claudeRevoke(cfg, c.clientId);
            setConnections((list) => list?.filter((x) => x.clientId !== c.clientId) ?? null);
          }),
      },
    ]);

  const left = code ? Math.max(0, Math.round((code.expiresAt - now) / 1000)) : 0;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Cómo conectarlo</Text>
        <Text style={styles.step}>
          1. En claude.ai o en la app de Claude: <Text style={styles.b}>Ajustes → Conectores → Añadir conector personalizado</Text>, con
          esta dirección:
        </Text>
        <Text style={styles.url} selectable>
          {mcpUrl}
        </Text>
        <Text style={styles.step}>2. Claude abrirá una página de MapRide que pide un código. Genéralo aquí y escríbelo allí:</Text>
        {code ? (
          <View style={styles.codeBox}>
            <Text style={styles.code} selectable>
              {code.code.slice(0, 3)} {code.code.slice(3)}
            </Text>
            <Text style={styles.dim}>
              Caduca en {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} · solo sirve una vez
            </Text>
          </View>
        ) : null}
        <Button title={code ? 'Generar otro código' : 'Generar código'} onPress={() => void newCode()} disabled={busy} />
        <Text style={styles.dim}>
          Claude solo podrá leer: actividades, rutas, entrenos y perfil. No puede cambiar nada. Funciona desde cualquier sitio (no
          hace falta estar en casa ni la VPN).
        </Text>
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.title}>Conexiones</Text>
          <Button title="Actualizar" variant="ghost" onPress={() => void refresh()} disabled={busy} />
        </View>
        {connections == null ? (
          busy ? <ActivityIndicator color={colors.accent} /> : null
        ) : connections.length === 0 ? (
          <Text style={styles.dim}>Ninguna todavía.</Text>
        ) : (
          connections.map((c) => (
            <View key={c.clientId} style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>{c.name}</Text>
                <Text style={styles.dim}>
                  Desde {fmt(c.connectedAt)}
                  {c.lastUsedAt ? ` · último uso ${fmt(c.lastUsedAt)}` : ''}
                </Text>
              </View>
              <Button title="Desconectar" variant="ghost" onPress={() => revoke(c)} disabled={busy} />
            </View>
          ))
        )}
      </View>
      {error && <Text style={styles.error}>{error}</Text>}
    </ScrollView>
  );
}

function fmt(iso: string): string {
  return new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 14, gap: 10 },
  title: { color: colors.text, fontWeight: '800', fontSize: 16 },
  step: { color: colors.text, fontSize: 14 },
  b: { fontWeight: '700' },
  url: {
    color: colors.accent,
    fontWeight: '700',
    fontSize: 15,
    backgroundColor: colors.surfaceAlt,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  codeBox: { alignItems: 'center', gap: 4, paddingVertical: 6 },
  code: { color: colors.text, fontSize: 44, fontWeight: '800', letterSpacing: 6, fontVariant: ['tabular-nums'] },
  dim: { color: colors.textDim, fontSize: 13 },
  error: { color: colors.danger, fontWeight: '600', textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  rowLabel: { color: colors.text, fontWeight: '600' },
});
