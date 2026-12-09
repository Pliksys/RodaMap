import { forwardRef, memo, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, type MapType } from 'react-native-maps';
import { gradeSegments, kmMarkers, routeSlice, type ProcessedRoute } from '@mapride/core';
import { useSettings, type MapStyleId } from '../../state/settings';
import { colors } from '../../theme';
import type { MapCamera, RideMapHandle, RideMapProps } from '../types';

/**
 * Mapa de la sesión con Apple Maps (solo iOS, MapKit con react-native-maps): satélite o
 * calles de Apple sin clave ni cupos. Mismo contrato que MapLibreRideMap; diferencias:
 * MapKit limita la inclinación (~60° según la altura), no hay relieve sombreado y el
 * zoom se traduce a la distancia de la cámara.
 */

const MAP_TYPE: Record<MapStyleId, MapType> = {
  satellite: 'satelliteFlyover',
  hybrid: 'hybridFlyover',
  streets: 'mutedStandard',
};

/** Campo de visión vertical aproximado de MapKit (para pasar de zoom a distancia). */
const HALF_FOV_TAN = Math.tan((30 / 2) * (Math.PI / 180));

/** Distancia de la cámara (m) que muestra lo mismo que un zoom de MapLibre (teselas de 512 px). */
function altitudeFor(zoom: number, lat: number, viewHeight: number): number {
  const metersPerPoint = (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  return Math.max(50, (metersPerPoint * viewHeight) / (2 * HALF_FOV_TAN));
}

type LatLng = { latitude: number; longitude: number };
const toLatLng = ([lon, lat]: [number, number]): LatLng => ({ latitude: lat, longitude: lon });

/** La ruta (contorno, color por pendiente o uno solo) y las marcas de km: no cambian al rodar. */
const RouteLayers = memo(function RouteLayers({ route, colored }: { route: ProcessedRoute; colored: boolean }) {
  const line = useMemo(() => route.lat.map((la, i) => ({ latitude: la, longitude: route.lon[i]! })), [route]);
  // Por pendiente: una sola línea con un color por punto (con cientos de líneas MapKit va lento).
  const graded = useMemo(() => {
    if (!colored) return null;
    const coords: LatLng[] = [];
    const strokeColors: string[] = [];
    for (const sg of gradeSegments(route)) {
      for (const c of sg.coordinates) {
        coords.push(toLatLng(c));
        strokeColors.push(sg.color);
      }
    }
    return { coords, strokeColors };
  }, [route, colored]);
  const km = useMemo(() => kmMarkers(route), [route]);
  return (
    <>
      <Polyline coordinates={line} strokeColor="rgba(26,21,48,0.55)" strokeWidth={11} lineCap="round" lineJoin="round" />
      {graded ? (
        <Polyline coordinates={graded.coords} strokeColors={graded.strokeColors} strokeWidth={6} lineCap="round" lineJoin="round" />
      ) : (
        <Polyline coordinates={line} strokeColor={colors.route} strokeWidth={6} lineCap="round" lineJoin="round" />
      )}
      {km.map((m) => (
        <Marker key={m.label} coordinate={{ latitude: m.lat, longitude: m.lon }} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
          <View style={styles.km}>
            <Text style={styles.kmText}>{m.label}</Text>
          </View>
        </Marker>
      ))}
    </>
  );
});

export const AppleRideMap = forwardRef<RideMapHandle, RideMapProps>(function AppleRideMap(
  { route, initialCamera, focusPadding, interactive = false, riderIcon = true },
  ref,
) {
  const mapRef = useRef<MapView>(null);
  const height = useRef(800);
  const follow = useRef({ on: true, zoomOffset: 0, northUp: false, snapBack: false, heading: initialCamera.bearing });
  const { mapStyle, mapGradeColors, mapPois, mapBuildings3d } = useSettings((s) => s.settings);
  const [rider, setRiderState] = useState<{ lat: number; lon: number; bearing: number } | null>(null);
  const [done, setDone] = useState<LatLng[]>([]);
  const [ghost, setGhostState] = useState<LatLng | null>(null);
  const padding = useMemo(() => ({ top: focusPadding.top, left: 0, right: 0, bottom: focusPadding.bottom }), [focusPadding.top, focusPadding.bottom]);

  const routeRef = useRef(route);
  routeRef.current = route;
  useImperativeHandle(
    ref,
    () => ({
      setCamera(cam: MapCamera, durationMs: number) {
        const f = follow.current;
        if (!f.on) return;
        const back = f.snapBack;
        f.snapBack = false;
        f.heading = f.northUp ? 0 : cam.bearing;
        mapRef.current?.animateCamera(
          {
            center: { latitude: cam.center.lat, longitude: cam.center.lon },
            heading: f.heading,
            pitch: cam.pitch,
            altitude: altitudeFor(cam.zoom + f.zoomOffset, cam.center.lat, height.current),
          },
          { duration: back ? 700 : durationMs },
        );
      },
      setRider(pos) {
        setRiderState(pos);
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
          void mapRef.current?.getCamera().then((c) => {
            if (c.altitude) mapRef.current?.animateCamera({ altitude: c.altitude / 2 ** delta }, { duration: 250 });
          });
        }
      },
      setNorthUp(northUp) {
        follow.current.northUp = northUp;
        follow.current.snapBack = true;
      },
      setProgress(positionM) {
        const coords = positionM > 1 ? routeSlice(routeRef.current, 0, positionM) : [];
        setDone(coords.length >= 2 ? coords.map(toLatLng) : []);
      },
      setGhost(pos) {
        setGhostState(pos ? { latitude: pos.lat, longitude: pos.lon } : null);
      },
    }),
    [],
  );

  const colored = mapGradeColors && route.hasElevation;
  const startCamera = useMemo(
    () => ({
      center: { latitude: initialCamera.center.lat, longitude: initialCamera.center.lon },
      heading: initialCamera.bearing,
      pitch: initialCamera.pitch,
      altitude: altitudeFor(initialCamera.zoom, initialCamera.center.lat, 800),
    }),
    [initialCamera],
  );

  return (
    <MapView
      ref={mapRef}
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height || 800;
      }}
      initialCamera={startCamera}
      mapType={MAP_TYPE[mapStyle]}
      mapPadding={padding}
      showsPointsOfInterests={mapPois}
      showsBuildings={mapBuildings3d}
      showsCompass={false}
      showsScale={false}
      toolbarEnabled={false}
      scrollEnabled={interactive}
      zoomEnabled={interactive}
      rotateEnabled={interactive}
      pitchEnabled={interactive}
      legalLabelInsets={{ top: 0, left: 8, right: 0, bottom: 110 }}
    >
      <RouteLayers route={route} colored={colored} />
      {done.length >= 2 && <Polyline coordinates={done} strokeColor="rgba(138,135,156,0.85)" strokeWidth={7} lineCap="round" lineJoin="round" />}
      {ghost && (
        <Marker coordinate={ghost} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
          <View style={styles.ghost} />
        </Marker>
      )}
      {rider && riderIcon && (
        <Marker coordinate={{ latitude: rider.lat, longitude: rider.lon }} anchor={{ x: 0.5, y: 0.5 }}>
          {/* MapKit no gira los marcadores con el mapa: se gira según el rumbo de la cámara. */}
          <Image
            source={require('../../../assets/rider-arrow.png')}
            style={[styles.arrow, { transform: [{ rotate: `${rider.bearing - follow.current.heading}deg` }] }]}
          />
        </Marker>
      )}
    </MapView>
  );
});

const styles = StyleSheet.create({
  km: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#ffffff',
    borderWidth: 2,
    borderColor: '#1a1530',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kmText: { color: '#1a1530', fontSize: 9, fontWeight: '800' },
  ghost: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#c4b5fd',
    borderWidth: 2,
    borderColor: '#ffffff',
    shadowColor: colors.violet,
    shadowOpacity: 0.6,
    shadowRadius: 6,
  },
  arrow: { width: 36, height: 36 },
});
