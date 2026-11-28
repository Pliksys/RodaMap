import type { StyleSpecification } from '@maplibre/maplibre-react-native';
import { env } from '../config';
import type { MapStyleId } from '../state/settings';

/** Teselas vectoriales OSM gratuitas y sin clave. */
const OPENFREEMAP_LIBERTY = 'https://tiles.openfreemap.org/styles/liberty';

export interface ResolvedMapStyle {
  style: string | StyleSpecification;
  /** Estilo realmente usado (puede caer a 'streets' si falta la clave). */
  effective: MapStyleId;
  warning?: string;
}

/**
 * Satélite: MapTiler "hybrid" (imagen + etiquetas), plan gratuito con clave.
 * Sin clave se usa el mapa de calles de OpenFreeMap.
 */
export function resolveMapStyle(id: MapStyleId, userKey: string): ResolvedMapStyle {
  const key = userKey.trim() || env.maptilerKey;
  if (id === 'satellite' || id === 'hybrid') {
    if (key) {
      // "satellite" es la imagen sin etiquetas (más limpia al rodar); "hybrid" añade calles y pueblos.
      return {
        style: `https://api.maptiler.com/maps/${id === 'hybrid' ? 'hybrid' : 'satellite'}/style.json?key=${encodeURIComponent(key)}`,
        effective: id,
      };
    }
    return {
      style: OPENFREEMAP_LIBERTY,
      effective: 'streets',
      warning: 'Satélite sin clave de MapTiler: usando mapa de calles. Añádela en Ajustes.',
    };
  }
  return { style: OPENFREEMAP_LIBERTY, effective: 'streets' };
}

export type KeyCheck = 'ok' | 'invalid' | 'network';

/** Comprueba la clave pidiendo el estilo satélite a MapTiler. */
export async function checkMaptilerKey(key: string): Promise<KeyCheck> {
  if (!key.trim()) return 'invalid';
  try {
    const res = await fetch(
      `https://api.maptiler.com/maps/hybrid/style.json?key=${encodeURIComponent(key.trim())}`,
    );
    return res.ok ? 'ok' : 'invalid';
  } catch {
    return 'network';
  }
}
