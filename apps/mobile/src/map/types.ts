import type { ProcessedRoute } from '@mapride/core';

/**
 * Contrato de la capa de mapa. La pantalla de pedaleo sólo habla con esta
 * interfaz; hoy la implementa MapLibre 2D y en la fase 6 se añadirán
 * implementaciones 3D (Mapbox, Google 3D Tiles…) o Street View.
 */
export interface MapCamera {
  center: { lat: number; lon: number };
  /** Rumbo en grados (0 = norte arriba). */
  bearing: number;
  zoom: number;
  pitch: number;
}

export interface MapCapabilities {
  is3D: boolean;
  supportsPitch: boolean;
  streetLevel: boolean;
}

export interface RideMapHandle {
  /** Mueve la cámara con animación lineal de `durationMs`. */
  setCamera(camera: MapCamera, durationMs: number): void;
  /** Parte ya recorrida de la ruta ([lon, lat]), que se pinta atenuada. */
  setProgress(coords: [number, number][]): void;
  /** Posición del fantasma (null para ocultarlo). */
  setGhost(pos: { lat: number; lon: number } | null): void;
}

export interface RideMapProps {
  route: ProcessedRoute;
  initialCamera: MapCamera;
  /** Margen superior (px) para colocar al ciclista en el tercio inferior. */
  focusOffsetTop: number;
  interactive?: boolean;
  onStyleError?: (message: string) => void;
}
