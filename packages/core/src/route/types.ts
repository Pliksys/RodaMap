import type { LatLng } from '../util/geo';

/** Punto tal cual viene de un archivo (GPX/TCX/FIT). */
export interface RawRoutePoint extends LatLng {
  /** Elevación en metros, si el archivo la trae. */
  ele?: number;
}

/** Resultado de parsear un archivo de ruta. */
export interface ParsedRoute {
  name?: string;
  description?: string;
  points: RawRoutePoint[];
  format: 'gpx' | 'tcx' | 'fit';
}

/**
 * Ruta procesada y remuestreada a paso fijo. Se guarda en columnas para que
 * el JSON sea compacto y el acceso por índice sea rápido.
 */
export interface ProcessedRoute {
  version: 1;
  /** Paso de remuestreo (m). */
  stepM: number;
  lat: number[];
  lon: number[];
  /** Elevación suavizada (m). */
  ele: number[];
  /** Distancia acumulada (m). */
  dist: number[];
  /** Pendiente (fracción: 0.08 = 8 %). */
  grade: number[];
  totalDistanceM: number;
  totalAscentM: number;
  totalDescentM: number;
  minEleM: number;
  maxEleM: number;
  /** false si el archivo no traía elevación (todo plano). */
  hasElevation: boolean;
  /** [oeste, sur, este, norte] */
  bbox: [number, number, number, number];
}

/** Estado de la ruta en una distancia concreta. */
export interface RouteState extends LatLng {
  distanceM: number;
  eleM: number;
  grade: number;
  /** Rumbo de la ruta mirando hacia delante (grados, 0 = norte). */
  bearingDeg: number;
}
