import { Image, type ImageProps } from 'expo-image';
import { useState } from 'react';
import { FlatList, Modal, Pressable, useWindowDimensions, View } from 'react-native';
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon } from './icon';
import { ThemedText } from './themed-text';

export type ViewerPhoto = { uri: string; label: string };

type Props = {
  photos: ViewerPhoto[];
  /** Which photo is open, or null when the viewer is closed. */
  openIndex: number | null;
  onClose: () => void;
  /** Passed to expo-image: "memory" for photos that must not stay on the phone. */
  cachePolicy?: ImageProps['cachePolicy'];
};

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
/** How far down (or how fast) a drag must go to close the viewer. */
const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 800;

/**
 * Photos on the whole screen: pinch or double-tap to zoom, drag a zoomed photo around,
 * swipe sideways to the next photo, drag down (or tap ✕) to close.
 *
 * A Modal is a new native window: gestures there need their own GestureHandlerRootView.
 */
export function PhotoViewer({ photos, openIndex, onClose, cachePolicy }: Props) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(openIndex ?? 0);
  // Sideways swiping is off while a photo is zoomed: the finger then moves the photo.
  const [zoomed, setZoomed] = useState(false);
  const [lastOpen, setLastOpen] = useState(openIndex);
  // Opening at another photo starts there (state adjusted during render, not in an effect).
  if (openIndex !== lastOpen) {
    setLastOpen(openIndex);
    if (openIndex !== null) setIndex(openIndex);
    setZoomed(false);
  }

  return (
    <Modal
      visible={openIndex !== null}
      animationType="fade"
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: 'black' }}>
        <FlatList
          data={photos}
          horizontal
          pagingEnabled
          scrollEnabled={!zoomed}
          initialScrollIndex={openIndex ?? 0}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(photo) => photo.uri}
          onMomentumScrollEnd={(event) =>
            setIndex(Math.round(event.nativeEvent.contentOffset.x / width))
          }
          renderItem={({ item }) => (
            <ZoomablePhoto
              photo={item}
              cachePolicy={cachePolicy}
              zoomed={zoomed}
              onZoomChange={setZoomed}
              onDismiss={onClose}
            />
          )}
        />

        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top: insets.top + 8,
            left: 16,
            right: 16,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <ThemedText weight="semibold" style={{ flex: 1, color: 'white' }}>
            {photos.length > 1
              ? `${photos[index]?.label} (${index + 1} of ${photos.length})`
              : photos[index]?.label}
          </ThemedText>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={12}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(255, 255, 255, 0.18)',
            }}
          >
            <Icon name="x" color="onAccent" />
          </Pressable>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

type PhotoProps = {
  photo: ViewerPhoto;
  cachePolicy: ImageProps['cachePolicy'];
  zoomed: boolean;
  onZoomChange: (zoomed: boolean) => void;
  onDismiss: () => void;
};

/**
 * One photo with its gestures. The numbers live in shared values on the UI thread, so the
 * photo follows the fingers without waiting for JavaScript.
 */
function ZoomablePhoto({ photo, cachePolicy, zoomed, onZoomChange, onDismiss }: PhotoProps) {
  const { width, height } = useWindowDimensions();
  const scale = useSharedValue(1);
  const startScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const drop = useSharedValue(0);

  /** Keeps a zoomed photo from being dragged off the screen. */
  function clamp(value: number, size: number, currentScale: number) {
    'worklet';
    const limit = (size * (currentScale - 1)) / 2;
    return Math.min(limit, Math.max(-limit, value));
  }

  function reset() {
    'worklet';
    scale.value = withTiming(1);
    startScale.value = 1;
    x.value = withTiming(0);
    y.value = withTiming(0);
    scheduleOnRN(onZoomChange, false);
  }

  const pinch = usePinchGesture({
    onActivate: () => {
      startScale.value = scale.value;
    },
    onUpdate: (event) => {
      scale.value = Math.min(MAX_SCALE, Math.max(1, startScale.value * event.scale));
    },
    onDeactivate: () => {
      if (scale.value < 1.05) {
        reset();
      } else {
        x.value = withTiming(clamp(x.value, width, scale.value));
        y.value = withTiming(clamp(y.value, height, scale.value));
        scheduleOnRN(onZoomChange, true);
      }
    },
  });

  // A zoomed photo: one finger moves it around.
  const move = usePanGesture({
    enabled: zoomed,
    onActivate: () => {
      startX.value = x.value;
      startY.value = y.value;
    },
    onUpdate: (event) => {
      x.value = clamp(startX.value + event.translationX, width, scale.value);
      y.value = clamp(startY.value + event.translationY, height, scale.value);
    },
  });

  // Not zoomed: dragging down closes. Sideways movement fails it, so the list can swipe.
  const dismiss = usePanGesture({
    enabled: !zoomed,
    activeOffsetY: 15,
    failOffsetX: [-15, 15],
    onUpdate: (event) => {
      drop.value = Math.max(0, event.translationY);
    },
    onDeactivate: (event) => {
      if (drop.value > DISMISS_DISTANCE || event.velocityY > DISMISS_VELOCITY) {
        scheduleOnRN(onDismiss);
      }
      drop.value = withSpring(0);
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onDeactivate: (event) => {
      if (event.canceled) return;
      if (scale.value > 1) {
        reset();
      } else {
        scale.value = withTiming(DOUBLE_TAP_SCALE);
        startScale.value = DOUBLE_TAP_SCALE;
        scheduleOnRN(onZoomChange, true);
      }
    },
  });

  const gestures = useSimultaneousGestures(pinch, move, dismiss, doubleTap);

  const style = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(drop.value / (DISMISS_DISTANCE * 3), 0.6),
    transform: [
      { translateX: x.value },
      { translateY: y.value + drop.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={gestures}>
      <Animated.View style={[{ width, height, justifyContent: 'center' }, style]}>
        <Image
          source={photo.uri}
          cachePolicy={cachePolicy}
          contentFit="contain"
          accessibilityLabel={photo.label}
          style={{ width, height }}
        />
      </Animated.View>
    </GestureDetector>
  );
}
