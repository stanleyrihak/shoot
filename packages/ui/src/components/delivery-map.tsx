import { type Coordinates, fitCamera } from '@shoot/shared';
import * as Location from 'expo-location';
import { AppleMaps, GoogleMaps } from 'expo-maps';
import { useEffect, useState } from 'react';
import { AppState, Platform, type StyleProp, View, type ViewStyle } from 'react-native';

import { Radius } from '../constants/theme';
import { useTheme } from '../hooks/use-theme';

/** Google Maps style: no shops, gyms and the like, so only the places of this order stand out. */
const HIDE_POINTS_OF_INTEREST = JSON.stringify([
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
]);

/** A fixed place: the café's stand or the customer's delivery spot. Drawn as a marker. */
export type MapPlace = {
  id: string;
  kind: 'cafe' | 'spot';
  coordinates: Coordinates;
  title: string;
};

/** Someone moving during the walk. Drawn as a small filled circle that follows them. */
export type MapDot = { id: string; kind: 'seller' | 'customer'; coordinates: Coordinates };

type Props = {
  places: MapPlace[];
  dots: MapDot[];
  /** The phone's own blue dot (the platform draws it). Shown only once location is allowed. */
  showMyLocation: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel: string;
  /** A tap on the map (not on a marker), for placing a pin. */
  onPress?: (coordinates: Coordinates) => void;
  /**
   * False: no dragging or zooming, for Android maps inside a scrolling page, where the page
   * takes the drag from the map (see ExpandableMap). Android only: Apple Maps has no such
   * setting, and on iOS a map in a scrolling page works. Default true.
   */
  interactive?: boolean;
  /** A café's delivery area: a soft filled circle round its stand. */
  area?: { center: Coordinates; radiusM: number };
};

/** expo-maps' coordinates have optional fields; a tap always has both. */
function asCoordinates(point: { latitude?: number; longitude?: number }): Coordinates {
  return { latitude: point.latitude ?? 0, longitude: point.longitude ?? 0 };
}

/** The northmost, southmost, eastmost and westmost points of a circle on the map. */
function areaEdges({ center, radiusM }: { center: Coordinates; radiusM: number }) {
  const METRES_PER_DEGREE = 111_320;
  const lat = radiusM / METRES_PER_DEGREE;
  const lng = radiusM / (METRES_PER_DEGREE * Math.cos((center.latitude * Math.PI) / 180));
  return [
    { latitude: center.latitude + lat, longitude: center.longitude },
    { latitude: center.latitude - lat, longitude: center.longitude },
    { latitude: center.latitude, longitude: center.longitude + lng },
    { latitude: center.latitude, longitude: center.longitude - lng },
  ];
}

/** Metres. Small enough to read as a dot at street zoom, big enough to see. */
const DOT_RADIUS_M = 6;

/**
 * The delivery map: Apple Maps on iPhone, Google Maps on Android (expo-maps; needs a
 * development build, not Expo Go). Places are markers, people are dots.
 *
 * The camera fits everything on the map when it first shows, and again when someone appears
 * or leaves (the seller's dot at "On my way"). In between it stays where the person moved it:
 * a map that jumps back every time the seller takes a step can't be read.
 */
export function DeliveryMap({
  places,
  dots,
  showMyLocation,
  style,
  accessibilityLabel,
  onPress,
  interactive = true,
  area,
}: Props) {
  const theme = useTheme();
  const points = [...places, ...dots];
  // The camera shows the whole delivery area too: its four edges count as points.
  const fitPoints = [...points.map((point) => point.coordinates), ...(area ? areaEdges(area) : [])];
  // Who's on the map. When it changes, the camera is fitted again (and the native map starts
  // over with it, through `key`: its camera prop only sets where it starts).
  const layout = points.map((point) => point.id).join(',');
  const [fit, setFit] = useState(() => ({
    layout,
    camera: fitCamera(fitPoints),
  }));
  if (fit.layout !== layout) {
    setFit({ layout, camera: fitCamera(fitPoints) });
  }
  const { camera } = fit;
  // Android's Google Maps crashes when asked for the blue dot without location permission,
  // so the dot waits for it (the seller app asks at "On my way").
  // Read again whenever the app comes back to the front: the system's permission dialog (or
  // Settings) sends it to the background for a moment.
  const [permission, , readPermission] = Location.useForegroundPermissions();
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void readPermission();
    });
    return () => subscription.remove();
  }, [readPermission]);
  const myLocation = showMyLocation && permission?.granted === true;
  const dotColor = { seller: theme.accent, customer: theme.ink };

  const circles = [
    // First, so the dots are drawn on top of it.
    ...(area
      ? [
          {
            id: 'area',
            center: area.center,
            radius: area.radiusM,
            color: theme.mapHalo,
            lineColor: theme.success,
            lineWidth: 2,
          },
        ]
      : []),
    ...dots.map((dot) => ({
      id: dot.id,
      center: dot.coordinates,
      radius: DOT_RADIUS_M,
      color: dotColor[dot.kind],
      lineColor: theme.surface,
      lineWidth: 2,
    })),
  ];

  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel}
      style={[{ borderRadius: Radius.card, overflow: 'hidden' }, style]}
    >
      {Platform.OS === 'ios' ? (
        <AppleMaps.View
          key={layout}
          style={{ flex: 1 }}
          cameraPosition={camera}
          markers={places.map((place) => ({
            id: place.id,
            coordinates: place.coordinates,
            title: place.title,
            systemImage: place.kind === 'cafe' ? 'cup.and.saucer.fill' : 'mappin',
            tintColor: place.kind === 'cafe' ? theme.primary : theme.ink,
          }))}
          circles={circles}
          onMapClick={onPress && ((event) => onPress(asCoordinates(event.coordinates)))}
          // No shops, gyms and the like, and no 3D button: only the places of this order.
          properties={{ isMyLocationEnabled: myLocation, pointsOfInterest: { including: [] } }}
          uiSettings={{ myLocationButtonEnabled: false, togglePitchEnabled: false }}
        />
      ) : (
        <GoogleMaps.View
          key={layout}
          style={{ flex: 1 }}
          cameraPosition={camera}
          markers={places.map((place) => ({
            id: place.id,
            coordinates: place.coordinates,
            title: place.title,
          }))}
          circles={circles}
          onMapClick={onPress && ((event) => onPress(asCoordinates(event.coordinates)))}
          properties={{
            isMyLocationEnabled: myLocation,
            mapStyleOptions: { json: HIDE_POINTS_OF_INTEREST },
          }}
          uiSettings={{
            myLocationButtonEnabled: false,
            mapToolbarEnabled: false,
            scrollGesturesEnabled: interactive,
            zoomGesturesEnabled: interactive,
            rotationGesturesEnabled: interactive,
            tiltGesturesEnabled: interactive,
          }}
        />
      )}
    </View>
  );
}
