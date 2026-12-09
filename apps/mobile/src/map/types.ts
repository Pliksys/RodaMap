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
  /** Metros ya recorridos de la ruta (en la vuelta actual), que se pintan atenuados. */
  setProgress(positionM: number): void;
  /** Posición del fantasma (null para ocultarlo). */
  setGhost(pos: { lat: number; lon: number } | null): void;
  /** Posición y rumbo del ciclista (marcador sobre el mapa). */
  setRider(pos: { lat: number; lon: number; bearing: number }): void;
  /** Seguir al ciclista (true) o dejar el mapa libre para explorarlo (false). */
  setFollow(follow: boolean): void;
  /** Acercar (+) o alejar (−) la cámara. */
  zoomBy(delta: number): void;
  /** Norte arriba (true) o mapa girando con la ruta (false). */
  setNorthUp(northUp: boolean): void;
}

export interface RideMapProps {
  route: ProcessedRoute;
  initialCamera: MapCamera;
  /** Márgenes (px) que desplazan el punto de seguimiento (dónde queda el ciclista). */
  focusPadding: { top: number; bottom: number };
  /** Mapa libre: se puede arrastrar, hacer zoom y girar. */
  interactive?: boolean;
  /** Dibujar el marcador del ciclista (flecha) sobre el mapa. */
  riderIcon?: boolean;
  onStyleError?: (message: string) => void;
}
