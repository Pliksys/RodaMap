import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import {
  Camera,
  GeoJSONSource,
  Images,
  Layer,
  Map as MLMap,
  RasterDEMSource,
  type CameraRef,
  type MapRef,
} from '@maplibre/maplibre-react-native';
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import { gradeSegments, kmMarkers, routeToLineString, type ProcessedRoute } from '@mapride/core';
import { colors } from '../../theme';
import { useSettings } from '../../state/settings';
import { resolveMapStyle, STREETS_BUILDINGS_3D_LAYER, STREETS_POI_LAYERS } from '../styles';
import type { MapCamera, RideMapHandle, RideMapProps } from '../types';

/** Modelo digital de elevación gratuito (AWS Terrain Tiles, formato Terrarium). */
const DEM_TILES = ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'];
/** Color de lo ya recorrido (con algo de transparencia). */
const DONE_COLOR = 'rgba(138,135,156,0.85)';
// Vacío = colección sin elementos (una geometría sin coordenadas no es GeoJSON
// válido y MapLibre Native puede cerrar la app al recibirla).
const EMPTY_POINTS: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };

/** Grosor de la línea según el zoom: fina de lejos y ancha de cerca (como un navegador). */
const width = (z12: number, z16: number, z19: number) =>
  ['interpolate', ['exponential', 1.5], ['zoom'], 12, z12, 16, z16, 19, z19] as unknown as number;

/**
 * Mapa de la sesión sobre MapLibre Native: satélite inclinado con relieve
 * sombreado, ruta coloreada por pendiente, lo recorrido atenuado, marcas de
 * kilómetro y el fantasma.
 */
export const MapLibreRideMap = forwardRef<RideMapHandle, RideMapProps>(function MapLibreRideMap(
  { route, initialCamera, focusPadding, interactive = false, riderIcon = true },
  ref,
) {
  const cameraRef = useRef<CameraRef>(null);
  const mapRef = useRef<MapRef>(null);
  /** Estado del seguimiento (no provoca renders: lo lee setCamera a 10 Hz). */
  const follow = useRef({ on: true, zoomOffset: 0, northUp: false, snapBack: false });
  const routeRef = useRef(route);
  routeRef.current = route;
  const [rider, setRiderState] = useState<FeatureCollection<Point>>(EMPTY_POINTS);
  const { mapStyle, maptilerKey, mapHillshade, mapGradeColors, mapPois, mapBuildings3d } = useSettings((s) => s.settings);
  const style = useMemo(() => resolveMapStyle(mapStyle, maptilerKey), [mapStyle, maptilerKey]);
  const padding = useMemo(() => ({ top: focusPadding.top, left: 0, right: 0, bottom: focusPadding.bottom }), [focusPadding.top, focusPadding.bottom]);
  // Fracción recorrida de la ruta: se pinta con un degradado sobre la misma línea
  // (line-progress), sin mandar al mapa una geometría nueva que crece cada 15 m.
  const [doneFrac, setDoneFrac] = useState(0);
  const [ghost, setGhost] = useState<FeatureCollection<Point>>(EMPTY_POINTS);

  useImperativeHandle(
    ref,
    () => ({
      setCamera(cam: MapCamera, durationMs: number) {
        const f = follow.current;
        if (!f.on) return; // explorando: la cámara no persigue al ciclista
        const back = f.snapBack;
        f.snapBack = false;
        cameraRef.current?.easeTo({
          center: [cam.center.lon, cam.center.lat],
          bearing: f.northUp ? 0 : cam.bearing,
          zoom: cam.zoom + f.zoomOffset,
          pitch: cam.pitch,
          padding,
          duration: back ? 700 : durationMs,
          easing: back ? 'ease' : 'linear',
        });
      },
      setRider(pos) {
        setRiderState({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: { bearing: pos.bearing }, geometry: { type: 'Point', coordinates: [pos.lon, pos.lat] } }],
        });
      },
      setFollow(on) {
        follow.current.on = on;
        if (on) follow.current.snapBack = true;
      },
      zoomBy(delta) {
        const f = follow.current;
        if (f.on) {
          f.zoomOffset = Math.max(-4, Math.min(3, f.zoomOffset + delta));
        } else {
          void mapRef.current?.getZoom().then((z) => cameraRef.current?.zoomTo(z + delta, { duration: 250 }));
        }
      },
      setNorthUp(northUp) {
        follow.current.northUp = northUp;
        follow.current.snapBack = true;
      },
      setProgress(positionM) {
        const total = routeRef.current.totalDistanceM;
        // Redondeo a 1/2000: menos cambios de estilo sin que se note.
        setDoneFrac(total > 0 ? Math.round(Math.min(1, Math.max(0, positionM / total)) * 2000) / 2000 : 0);
      },
      setGhost(pos) {
        setGhost(
          pos
            ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [pos.lon, pos.lat] } }] }
            : EMPTY_POINTS,
        );
      },
    }),
    [padding],
  );

  const line = useMemo<Feature<LineString>>(() => ({ type: 'Feature', properties: {}, geometry: routeToLineString(route) }), [route]);
  const segments = useMemo<FeatureCollection<LineString>>(
    () => ({
      type: 'FeatureCollection',
      features: gradeSegments(route).map((sg) => ({
        type: 'Feature',
        properties: { color: sg.color },
        geometry: { type: 'LineString', coordinates: sg.coordinates },
      })),
    }),
    [route],
  );
  const markers = useMemo<FeatureCollection<Point>>(
    () => ({
      type: 'FeatureCollection',
      features: kmMarkers(route).map((m) => ({
        type: 'Feature',
        properties: { label: m.label },
        geometry: { type: 'Point', coordinates: [m.lon, m.lat] },
      })),
    }),
    [route],
  );
  const colored = mapGradeColors && route.hasElevation;

  return (
    <MLMap
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      mapStyle={style.style}
      logo={false}
      compass={false}
      attribution
      attributionPosition={{ bottom: 110, right: 8 }}
      dragPan={interactive}
      touchZoom={interactive}
      doubleTapZoom={interactive}
      touchRotate={interactive}
      touchPitch={interactive}
    >
      <Images images={{ 'rider-arrow': require('../../../assets/rider-arrow.png') }} />
      <Camera
        ref={cameraRef}
        initialViewState={{
          center: [initialCamera.center.lon, initialCamera.center.lat],
          zoom: initialCamera.zoom,
          bearing: initialCamera.bearing,
          pitch: initialCamera.pitch,
          padding,
        }}
      />
      {mapHillshade && (
        <RasterDEMSource id="dem" tiles={DEM_TILES} tileSize={256} maxzoom={14} encoding="terrarium" attribution="Terrain Tiles (AWS)">
          <Layer
            id="hillshade"
            type="hillshade"
            // Sólo propiedades numéricas/enumeradas: en MapLibre iOS las sombras y luces
            // del relieve son listas de colores y un color suelto cierra la app.
            paint={{ 'hillshade-exaggeration': 0.4, 'hillshade-illumination-anchor': 'map' }}
          />
        </RasterDEMSource>
      )}
      {/* Capas propias del estilo de calles: se ocultan o muestran sin quitarlas (si se
          desmontaran, MapLibre las borraría del estilo y no se podrían recuperar). */}
      {style.effective === 'streets' &&
        STREETS_POI_LAYERS.map((id) => (
          <Layer key={id} id={id} type="symbol" layout={{ visibility: mapPois ? 'visible' : 'none' }} />
        ))}
      {style.effective === 'streets' && (
        <Layer
          id={STREETS_BUILDINGS_3D_LAYER}
          type="fill-extrusion"
          layout={{ visibility: mapBuildings3d ? 'visible' : 'none' }}
        />
      )}
      <GeoJSONSource id="route" data={line}>
        <Layer
          id="route-casing"
          type="line"
          layout={{ 'line-join': 'round', 'line-cap': 'round' }}
          paint={{ 'line-color': '#1a1530', 'line-width': width(7, 13, 30), 'line-opacity': 0.55 }}
        />
        {!colored && (
          <Layer id="route-line" type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': colors.route, 'line-width': width(4, 8, 19) }} />
        )}
      </GeoJSONSource>
      {colored && (
        <GeoJSONSource id="route-grade" data={segments}>
          <Layer
            id="route-grade-line"
            type="line"
            layout={{ 'line-join': 'round', 'line-cap': 'round' }}
            paint={{ 'line-color': ['get', 'color'], 'line-width': width(4, 8, 19) }}
          />
        </GeoJSONSource>
      )}
      <GeoJSONSource id="route-done" data={line} lineMetrics>
        <Layer
          id="route-done-line"
          type="line"
          layout={{ 'line-join': 'round', 'line-cap': 'butt', visibility: doneFrac > 0 ? 'visible' : 'none' }}
          paint={{
            'line-width': width(5, 9, 21),
            'line-gradient':
              doneFrac >= 1
                ? ['step', ['line-progress'], DONE_COLOR, 2, DONE_COLOR]
                : ['step', ['line-progress'], DONE_COLOR, Math.max(doneFrac, 0.0005), 'rgba(0,0,0,0)'],
          }}
        />
      </GeoJSONSource>
      <GeoJSONSource id="km" data={markers}>
        <Layer
          id="km-dot"
          type="circle"
          paint={{ 'circle-radius': 9, 'circle-color': '#ffffff', 'circle-stroke-color': '#1a1530', 'circle-stroke-width': 2, 'circle-pitch-alignment': 'map' }}
        />
        <Layer
          id="km-label"
          type="symbol"
          layout={{
            'text-field': ['get', 'label'],
            'text-font': ['Noto Sans Bold'],
            'text-size': 10,
            'text-allow-overlap': true,
            'text-ignore-placement': true,
            'text-pitch-alignment': 'map',
            'text-rotation-alignment': 'map',
          }}
          paint={{ 'text-color': '#1a1530' }}
        />
      </GeoJSONSource>
      <GeoJSONSource id="ghost" data={ghost}>
        <Layer
          id="ghost-halo"
          type="circle"
          paint={{ 'circle-radius': 14, 'circle-color': colors.violet, 'circle-opacity': 0.3, 'circle-pitch-alignment': 'map' }}
        />
        <Layer
          id="ghost-dot"
          type="circle"
          paint={{
            'circle-radius': 7,
            'circle-color': '#c4b5fd',
            'circle-opacity': 0.9,
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 2,
            'circle-pitch-alignment': 'map',
          }}
        />
      </GeoJSONSource>
      <GeoJSONSource id="rider" data={rider}>
        <Layer
          id="rider-icon"
          type="symbol"
          layout={{
            'icon-image': 'rider-arrow',
            'icon-size': 0.38,
            'icon-rotate': ['get', 'bearing'],
            'icon-rotation-alignment': 'map',
            'icon-pitch-alignment': 'map',
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            visibility: riderIcon ? 'visible' : 'none',
          }}
        />
      </GeoJSONSource>
    </MLMap>
  );
});
