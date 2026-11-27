/** Configuración que la app inyecta en `window.__MAPRIDE_SCENE__` antes de cargar la página. */
export type Quality = 'alta' | 'media' | 'baja';

export interface SceneRoute {
  name: string;
  lat: number[];
  lon: number[];
  ele: number[];
  dist: number[];
  grade: number[];
  totalDistanceM: number;
}

export interface SceneConfig {
  route: SceneRoute;
  /** URL de cada recurso (texturas y cielo) por nombre. */
  assets: Record<AssetName, string>;
  quality: Quality;
  jerseyColor: string;
  /** Potencia de la demo (W). */
  powerW: number;
  riderMassKg: number;
  /** Punto de salida de la demo (m). */
  startM?: number;
}

export type AssetName =
  | 'grassDiff'
  | 'grassNor'
  | 'grassRough'
  | 'rockDiff'
  | 'rockNor'
  | 'gravelDiff'
  | 'asphaltDiff'
  | 'asphaltNor'
  | 'asphaltRough'
  | 'sky';

export interface QualityPreset {
  pixelRatio: number;
  terrainGrid: number;
  shadows: number; // tamaño del mapa de sombras (0 = sin sombras)
  treeRadius: number;
  treeCap: number;
  grassRadius: number;
  grassCap: number;
  bloom: boolean;
}

export const PRESETS: Record<Quality, QualityPreset> = {
  alta: { pixelRatio: 2, terrainGrid: 480, shadows: 2048, treeRadius: 420, treeCap: 9000, grassRadius: 70, grassCap: 14000, bloom: true },
  media: { pixelRatio: 1.5, terrainGrid: 360, shadows: 1024, treeRadius: 300, treeCap: 5000, grassRadius: 50, grassCap: 7000, bloom: false },
  baja: { pixelRatio: 1, terrainGrid: 240, shadows: 0, treeRadius: 200, treeCap: 2500, grassRadius: 0, grassCap: 0, bloom: false },
};

/** Mensajes que la página manda a la app. */
export type OutMessage =
  | { type: 'ready' }
  | { type: 'progress'; text: string }
  | { type: 'error'; message: string }
  | { type: 'stats'; fps: number; ms: number; calls: number; triangles: number }
  | { type: 'quality'; quality: Quality }
  | { type: 'exit' }
  | { type: 'needDataUris' };

declare global {
  interface Window {
    __MAPRIDE_SCENE__?: SceneConfig;
    ReactNativeWebView?: { postMessage(msg: string): void };
  }
}

export function post(msg: OutMessage): void {
  window.ReactNativeWebView?.postMessage(JSON.stringify(msg));
}
