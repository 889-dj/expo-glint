import { memo, useMemo, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

/**
 * InfiniteGallery — a field of pictures scattered through depth that you drift
 * through forever. Far pictures fade into fog.
 *  - Drag up / down to fly forward and back; it coasts when you let go.
 *  - The view leans toward your finger.
 *  - Tap a picture to bring it forward, tap again to go back.
 *
 * Dependencies: react-native-reanimated
 */

export type InfiniteGalleryProps = {
  images: readonly string[];
  width?: number;
  height?: number;
  /** How many pictures are in the field (images repeat if there are fewer). */
  density?: number;
  /** Picture width in px at the focal plane. */
  imageSize?: number;
  /** Drift speed when idle. Negative flies backward. 0 stops it. */
  drift?: number;
  /** How hard a drag throws the camera. */
  dragSpeed?: number;
  backgroundColor?: string;
  onImageClick?: (index: number) => void;
  style?: StyleProp<ViewStyle>;
};

const DEPTH = 1800;
const FOCAL = 520;

export function InfiniteGallery({
  images,
  width = 340,
  height = 480,
  density = 16,
  imageSize = 150,
  drift = 90,
  dragSpeed = 5,
  backgroundColor = "#09090b",
  onImageClick,
  style,
}: InfiniteGalleryProps) {
  const cam = useSharedValue(0);
  const vel = useSharedValue(0);
  const lean = useSharedValue({ x: 0, y: 0 });
  const leanTo = useSharedValue({ x: 0, y: 0 });
  const fingerY = useSharedValue(0);
  const prevY = useSharedValue(0);
  const touching = useSharedValue(0);
  const paused = useSharedValue(0);
  const [focus, setFocus] = useState<number | null>(null);
  const moved = useRef(0);
  const last = useRef({ x: 0, y: 0 });

  const tiles = useMemo(
    () =>
      Array.from({ length: density }, (_, j) => {
        const ang = j * 2.39996;
        const rad = 0.3 + 0.7 * ((j * 0.618) % 1);
        return {
          j,
          src: images[j % images.length],
          x: Math.cos(ang) * rad * width * 0.62,
          y: Math.sin(ang) * rad * height * 0.4,
          z: (j / density) * DEPTH,
          tilt: ((j * 37) % 11) - 5,
        };
      }),
    [density, images, width, height],
  );

  useFrameCallback((f) => {
    const dt = Math.min((f.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (touching.value) {
      // Dragging up flies forward; remember the speed so it coasts on release.
      const d = fingerY.value - prevY.value;
      prevY.value = fingerY.value;
      cam.value -= d * dragSpeed;
      vel.value = (-d * dragSpeed) / Math.max(dt, 0.001);
    } else {
      cam.value += (vel.value + (paused.value ? 0 : drift)) * dt;
      vel.value *= Math.pow(0.92, dt * 60);
    }
    lean.value = {
      x: lean.value.x + (leanTo.value.x - lean.value.x) * Math.min(1, dt * 5),
      y: lean.value.y + (leanTo.value.y - lean.value.y) * Math.min(1, dt * 5),
    };
  });

  const down = (e: GestureResponderEvent) => {
    moved.current = 0;
    last.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
    fingerY.value = e.nativeEvent.pageY;
    prevY.value = e.nativeEvent.pageY;
    touching.value = 1;
    vel.value = 0;
  };
  const move = (e: GestureResponderEvent) => {
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    moved.current += Math.abs(pageY - last.current.y) + Math.abs(pageX - last.current.x);
    last.current = { x: pageX, y: pageY };
    fingerY.value = pageY;
    // The view leans toward the finger.
    leanTo.value = { x: (locationX / width - 0.5) * -80, y: (locationY / height - 0.5) * -80 };
  };
  const up = () => {
    touching.value = 0;
    leanTo.value = { x: 0, y: 0 };
  };
  const onTile = (j: number) => {
    if (moved.current > 8) return;
    onImageClick?.(j);
    paused.value = 1;
    setFocus(j);
  };
  const closeFocus = () => {
    paused.value = 0;
    setFocus(null);
  };

  return (
    <View
      style={[{ width, height, overflow: "hidden", backgroundColor, borderRadius: 24 }, style]}
      onTouchStart={down}
      onTouchMove={move}
      onTouchEnd={up}
      onTouchCancel={up}
    >
      {tiles.map((t) => (
        <Tile
          key={t.j}
          t={t}
          cam={cam}
          lean={lean}
          width={width}
          height={height}
          size={imageSize}
          onPress={onTile}
        />
      ))}
      {focus != null && (
        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)} style={styles.focus}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeFocus} />
          <Image
            source={{ uri: tiles[focus].src }}
            style={{ width: width * 0.78, height: width * 0.78 * 1.25, borderRadius: 16 }}
            pointerEvents="none"
          />
        </Animated.View>
      )}
    </View>
  );
}

type TileData = { j: number; src: string; x: number; y: number; z: number; tilt: number };

const Tile = memo(function Tile({
  t,
  cam,
  lean,
  width,
  height,
  size,
  onPress,
}: {
  t: TileData;
  cam: SharedValue<number>;
  lean: SharedValue<{ x: number; y: number }>;
  width: number;
  height: number;
  size: number;
  onPress: (j: number) => void;
}) {
  const h = size * 1.25;
  const anim = useAnimatedStyle(() => {
    // Distance in front of the camera, wrapping so the field never ends.
    const rel = (((t.z - cam.value) % DEPTH) + DEPTH) % DEPTH;
    const s = FOCAL / (FOCAL + rel);
    const near = Math.min(1, rel / 140);
    const fog = Math.pow(1 - rel / DEPTH, 1.4);
    // Nearer pictures shift more with the lean, which sells the depth.
    const par = s * 1.4;
    return {
      opacity: near * fog,
      zIndex: Math.round(10000 - rel),
      transform: [
        { translateX: width / 2 - size / 2 + (t.x + lean.value.x * par) * s },
        { translateY: height / 2 - h / 2 + (t.y + lean.value.y * par) * s },
        { scale: s },
        { rotate: `${t.tilt * s}deg` },
      ],
    };
  });
  return (
    <Animated.View
      style={[styles.tile, { width: size, height: h }, anim]}
      onTouchEnd={() => onPress(t.j)}
    >
      <Image source={{ uri: t.src }} style={styles.img} />
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  tile: { position: "absolute", left: 0, top: 0, borderRadius: 12, overflow: "hidden", backgroundColor: "#27272a" },
  img: { width: "100%", height: "100%" },
  focus: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.7)", zIndex: 20000 },
});
