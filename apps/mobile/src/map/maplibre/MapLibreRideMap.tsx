import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as MLMap,
  RasterDEMSource,
  type CameraRef,
} from '@maplibre/maplibre-react-native';
import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import { gradeSegments, kmMarkers, routeToLineString, type ProcessedRoute } from '@mapride/core';
import { colors } from '../../theme';
import { useSettings } from '../../state/settings';
import { resolveMapStyle } from '../styles';
import type { MapCamera, RideMapHandle, RideMapProps } from '../types';

/** Modelo digital de elevación gratuito (AWS Terrain Tiles, formato Terrarium). */
const DEM_TILES = ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'];
// Vacío = colección sin elementos. Una LineString sin coordenadas no es GeoJSON
// válido y MapLibre Native puede cerrar la app al recibirla.
const EMPTY_LINES: FeatureCollection<LineString> = { type: 'FeatureCollection', features: [] };
const EMPTY_POINTS: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };

/**
 * Mapa de la sesión sobre MapLibre Native: satélite inclinado con relieve
 * sombreado, ruta coloreada por pendiente, lo recorrido atenuado, marcas de
 * kilómetro y el fantasma.
 */
export const MapLibreRideMap = forwardRef<RideMapHandle, RideMapProps>(function MapLibreRideMap(
  { route, initialCamera, focusOffsetTop, interactive = false },
  ref,
) {
  const cameraRef = useRef<CameraRef>(null);
  const { mapStyle, maptilerKey, mapHillshade, mapGradeColors } = useSettings((s) => s.settings);
  const style = useMemo(() => resolveMapStyle(mapStyle, maptilerKey), [mapStyle, maptilerKey]);
  const padding = useMemo(() => ({ top: focusOffsetTop, left: 0, right: 0, bottom: 0 }), [focusOffsetTop]);
  const [done, setDone] = useState<FeatureCollection<LineString>>(EMPTY_LINES);
  const [ghost, setGhost] = useState<FeatureCollection<Point>>(EMPTY_POINTS);

  useImperativeHandle(
    ref,
    () => ({
      setCamera(cam: MapCamera, durationMs: number) {
        cameraRef.current?.easeTo({
          center: [cam.center.lon, cam.center.lat],
          bearing: cam.bearing,
          zoom: cam.zoom,
          pitch: cam.pitch,
          padding,
          duration: durationMs,
          easing: 'linear',
        });
      },
      setProgress(coords) {
        setDone(
          coords.length >= 2
            ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] }
            : EMPTY_LINES,
        );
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
            paint={{
              'hillshade-exaggeration': 0.45,
              'hillshade-shadow-color': 'rgba(10, 6, 30, 0.75)',
              'hillshade-highlight-color': 'rgba(255, 240, 220, 0.25)',
              'hillshade-accent-color': 'rgba(10, 6, 30, 0.4)',
              'hillshade-illumination-anchor': 'map',
            }}
          />
        </RasterDEMSource>
      )}
      <GeoJSONSource id="route" data={line}>
        <Layer
          id="route-casing"
          type="line"
          layout={{ 'line-join': 'round', 'line-cap': 'round' }}
          paint={{ 'line-color': '#000000', 'line-width': 11, 'line-opacity': 0.5 }}
        />
        {!colored && (
          <Layer id="route-line" type="line" layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': colors.route, 'line-width': 6 }} />
        )}
      </GeoJSONSource>
      {colored && (
        <GeoJSONSource id="route-grade" data={segments}>
          <Layer
            id="route-grade-line"
            type="line"
            layout={{ 'line-join': 'round', 'line-cap': 'round' }}
            paint={{ 'line-color': ['get', 'color'], 'line-width': 6 }}
          />
        </GeoJSONSource>
      )}
      <GeoJSONSource id="route-done" data={done}>
        <Layer
          id="route-done-line"
          type="line"
          layout={{ 'line-join': 'round', 'line-cap': 'round' }}
          paint={{ 'line-color': '#1a1530', 'line-width': 7, 'line-opacity': 0.7 }}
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
    </MLMap>
  );
});
