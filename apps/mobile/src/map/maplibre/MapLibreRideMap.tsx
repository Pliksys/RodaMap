import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet } from 'react-native';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as MLMap,
  type CameraRef,
} from '@maplibre/maplibre-react-native';
import type { Feature, LineString } from 'geojson';
import { colors } from '../../theme';
import { useSettings } from '../../state/settings';
import { resolveMapStyle } from '../styles';
import type { MapCamera, RideMapHandle, RideMapProps } from '../types';

/** Implementación 2D (con inclinación) del contrato RideMap sobre MapLibre Native. */
export const MapLibreRideMap = forwardRef<RideMapHandle, RideMapProps>(function MapLibreRideMap(
  { route, initialCamera, focusOffsetTop, interactive = false },
  ref,
) {
  const cameraRef = useRef<CameraRef>(null);
  const { mapStyle, maptilerKey } = useSettings((s) => s.settings);
  const style = useMemo(() => resolveMapStyle(mapStyle, maptilerKey), [mapStyle, maptilerKey]);
  const padding = useMemo(() => ({ top: focusOffsetTop, left: 0, right: 0, bottom: 0 }), [focusOffsetTop]);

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
    }),
    [padding],
  );

  const routeFeature = useMemo<Feature<LineString>>(
    () => ({ type: 'Feature', properties: {}, geometry: route }),
    [route],
  );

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
      <GeoJSONSource id="route" data={routeFeature}>
        <Layer
          id="route-casing"
          type="line"
          layout={{ 'line-join': 'round', 'line-cap': 'round' }}
          paint={{ 'line-color': '#000000', 'line-width': 10, 'line-opacity': 0.45 }}
        />
        <Layer
          id="route-line"
          type="line"
          layout={{ 'line-join': 'round', 'line-cap': 'round' }}
          paint={{ 'line-color': colors.route, 'line-width': 6 }}
        />
      </GeoJSONSource>
    </MLMap>
  );
});
