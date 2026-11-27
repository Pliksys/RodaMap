import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Camera, GeoJSONSource, Layer, Map as MLMap } from '@maplibre/maplibre-react-native';
import type { Feature, LineString } from 'geojson';
import { colors } from '../../theme';
import { useSettings } from '../../state/settings';
import { resolveMapStyle } from '../styles';

/** Mapa estático (interactivo) con la ruta completa encuadrada. */
export function RoutePreviewMap({
  route,
  bbox,
  plannedRoute,
}: {
  route: LineString;
  bbox: [number, number, number, number];
  /** Ruta completa de fondo (p. ej. en una actividad que no llegó al final). */
  plannedRoute?: LineString | null;
}) {
  const { mapStyle, maptilerKey } = useSettings((s) => s.settings);
  const style = useMemo(() => resolveMapStyle(mapStyle, maptilerKey), [mapStyle, maptilerKey]);
  const feature = useMemo<Feature<LineString>>(
    () => ({ type: 'Feature', properties: {}, geometry: route }),
    [route],
  );
  const start = route.coordinates[0]!;
  const end = route.coordinates[route.coordinates.length - 1]!;
  const endpoints = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: [
        { type: 'Feature' as const, properties: { kind: 'start' }, geometry: { type: 'Point' as const, coordinates: start } },
        { type: 'Feature' as const, properties: { kind: 'end' }, geometry: { type: 'Point' as const, coordinates: end } },
      ],
    }),
    [start, end],
  );

  return (
    <View style={styles.container}>
      <MLMap style={StyleSheet.absoluteFill} mapStyle={style.style} logo={false} compass={false}>
        <Camera
          initialViewState={{ bounds: bbox, padding: { top: 40, bottom: 40, left: 40, right: 40 } }}
        />
        {plannedRoute && (
          <GeoJSONSource id="preview-planned" data={{ type: 'Feature', properties: {}, geometry: plannedRoute }}>
            <Layer
              id="preview-planned-line"
              type="line"
              layout={{ 'line-join': 'round', 'line-cap': 'round' }}
              paint={{ 'line-color': '#ffffff', 'line-width': 3, 'line-opacity': 0.45, 'line-dasharray': [1.5, 1.5] }}
            />
          </GeoJSONSource>
        )}
        <GeoJSONSource id="preview-route" data={feature}>
          <Layer
            id="preview-casing"
            type="line"
            layout={{ 'line-join': 'round', 'line-cap': 'round' }}
            paint={{ 'line-color': '#000000', 'line-width': 7, 'line-opacity': 0.45 }}
          />
          <Layer
            id="preview-line"
            type="line"
            layout={{ 'line-join': 'round', 'line-cap': 'round' }}
            paint={{ 'line-color': colors.route, 'line-width': 4 }}
          />
        </GeoJSONSource>
        <GeoJSONSource id="preview-endpoints" data={endpoints}>
          <Layer
            id="preview-endpoints-circle"
            type="circle"
            paint={{
              'circle-radius': 7,
              'circle-stroke-width': 2,
              'circle-stroke-color': '#ffffff',
              'circle-color': ['match', ['get', 'kind'], 'start', colors.ok, colors.danger],
            }}
          />
        </GeoJSONSource>
      </MLMap>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.surface },
});
