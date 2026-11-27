import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Button } from '../../components/Button';
import { getRoute, type RouteRecord } from '../../db/routes';
import { useSettings } from '../../state/settings';
import { colors } from '../../theme';

type Quality = 'alta' | 'media' | 'baja';

/** Recursos de la escena (los genera `pnpm --filter @mapride/scene3d build`). */
const ASSETS = {
  html: require('../../../assets/scene3d/scene.html'),
  grassDiff: require('../../../assets/scene3d/grass_diff.jpg'),
  grassNor: require('../../../assets/scene3d/grass_nor.jpg'),
  grassRough: require('../../../assets/scene3d/grass_rough.jpg'),
  rockDiff: require('../../../assets/scene3d/rock_diff.jpg'),
  rockNor: require('../../../assets/scene3d/rock_nor.jpg'),
  gravelDiff: require('../../../assets/scene3d/gravel_diff.jpg'),
  asphaltDiff: require('../../../assets/scene3d/asphalt_diff.jpg'),
  asphaltNor: require('../../../assets/scene3d/asphalt_nor.jpg'),
  asphaltRough: require('../../../assets/scene3d/asphalt_rough.jpg'),
  sky: require('../../../assets/scene3d/sky.hdr'),
} as const;

type AssetKey = keyof typeof ASSETS;

/** Carpeta común a todas las rutas (la vista web necesita permiso de lectura sobre ella). */
function commonDir(uris: string[]): string {
  const parts = uris.map((u) => u.split('/'));
  const out: string[] = [];
  for (let i = 0; i < parts[0]!.length - 1; i++) {
    const p = parts[0]![i];
    if (parts.every((x) => x[i] === p)) out.push(p!);
    else break;
  }
  return out.join('/') + '/';
}

/** Prueba 3D: la ruta real con relieve en Three.js, recorrido automático y contador de fps. */
export default function Scene3DScreen() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useSQLiteContext();
  const settings = useSettings((s) => s.settings);
  const [route, setRoute] = useState<RouteRecord | null>(null);
  const [uris, setUris] = useState<Record<AssetKey, string> | null>(null);
  const [quality, setQuality] = useState<Quality>('media');
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  /** Recursos incrustados como data: (si la vista web no acepta archivos locales en WebGL). */
  const [inline, setInline] = useState(false);
  const [assetUrls, setAssetUrls] = useState<Record<string, string> | null>(null);

  useEffect(() => {
    void getRoute(db, id).then(setRoute);
  }, [db, id]);

  useEffect(() => {
    const keys = Object.keys(ASSETS) as AssetKey[];
    Asset.loadAsync(keys.map((k) => ASSETS[k]))
      .then((assets) => {
        const map = {} as Record<AssetKey, string>;
        keys.forEach((k, i) => {
          const a = assets[i]!;
          map[k] = a.localUri ?? a.uri;
        });
        setUris(map);
      })
      .catch((e: unknown) => setError(`No se pudieron preparar los recursos: ${String(e)}`));
  }, []);

  // El cielo (HDR) se lee con fetch, que no admite file://: va siempre incrustado.
  useEffect(() => {
    if (!uris) return;
    let cancelled = false;
    const toData = async (uri: string, mime: string) => `data:${mime};base64,${await new File(uri).base64()}`;
    void (async () => {
      const { html: _html, ...rest } = uris;
      const out: Record<string, string> = {};
      for (const [k, uri] of Object.entries(rest)) {
        out[k] = k === 'sky' ? await toData(uri, 'application/octet-stream') : inline ? await toData(uri, 'image/jpeg') : uri;
      }
      if (!cancelled) setAssetUrls(out);
    })().catch((e: unknown) => setError(`No se pudieron leer los recursos: ${String(e)}`));
    return () => {
      cancelled = true;
    };
  }, [uris, inline]);

  const injected = useMemo(() => {
    if (!route || !uris || !assetUrls) return null;
    const d = route.data;
    const assets = assetUrls;
    const cfg = {
      route: { name: route.name, lat: d.lat, lon: d.lon, ele: d.ele, dist: d.dist, grade: d.grade, totalDistanceM: d.totalDistanceM },
      assets,
      quality,
      jerseyColor: settings.jerseyColor,
      powerW: Math.round(settings.ftpW * 0.75),
      riderMassKg: settings.riderMassKg,
    };
    return `window.__MAPRIDE_SCENE__ = ${JSON.stringify(cfg)}; true;`;
  }, [route, uris, assetUrls, quality, settings.jerseyColor, settings.ftpW, settings.riderMassKg]);

  const onMessage = (e: WebViewMessageEvent) => {
    let msg: { type: string; quality?: Quality; message?: string };
    try {
      msg = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (msg.type === 'exit') router.back();
    else if (msg.type === 'quality' && msg.quality) {
      setQuality(msg.quality);
      setReloadKey((k) => k + 1);
    } else if (msg.type === 'needDataUris') {
      if (!inline) {
        setInline(true);
        setReloadKey((k) => k + 1);
      }
    } else if (msg.type === 'error' && !(msg.message ?? '').includes('de otra forma')) setError(msg.message ?? 'Error desconocido');
  };

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{error}</Text>
        <Button title="Volver" onPress={() => router.back()} />
      </View>
    );
  }
  if (!injected || !uris) return <ActivityIndicator style={styles.center} color={colors.accent} />;

  return (
    <View style={styles.screen}>
      <StatusBar hidden />
      <WebView
        key={reloadKey}
        style={styles.web}
        source={{ uri: uris.html }}
        allowingReadAccessToURL={commonDir(Object.values(uris))}
        originWhitelist={['*']}
        allowFileAccess
        allowFileAccessFromFileURLs
        allowUniversalAccessFromFileURLs
        injectedJavaScriptBeforeContentLoaded={injected}
        onMessage={onMessage}
        onError={(ev) => setError(`La vista 3D no pudo cargar: ${ev.nativeEvent.description}`)}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        webviewDebuggingEnabled={__DEV__}
        contentInsetAdjustmentBehavior="never"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#120f24' },
  web: { flex: 1, backgroundColor: '#120f24' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: colors.bg },
  error: { color: colors.text, textAlign: 'center' },
});
