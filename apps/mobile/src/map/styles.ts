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
  if (id === 'satellite') {
    if (key) {
      return {
        style: `https://api.maptiler.com/maps/hybrid/style.json?key=${encodeURIComponent(key)}`,
        effective: 'satellite',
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
