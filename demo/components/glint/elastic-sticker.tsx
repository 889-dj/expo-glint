import { useEffect, useRef, useState, type ReactNode } from "react";
import { Image, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * ElasticSticker — a die-cut sticker you can pick up.
 *  - Drag it anywhere: it lifts, tilts with your movement and wobbles to a stop.
 *  - Press near a corner to peel it back; now and then a corner lifts by
 *    itself so people know it can be peeled.
 *
 * Dependencies: react-native-reanimated
 */

export type ElasticStickerProps = {
  /** Picture for the sticker. Or pass `children`. */
  src?: string;
  width?: number;
  height?: number;
  /** Sticker corner radius. */
  radius?: number;
  /** White die-cut border width. */
  border?: number;
  borderColor?: string;
  /** Color of the sticker's back, seen when a corner peels. */
  backColor?: string;
  /** 0..1 — strength of the gloss that slides across when it tilts. */
  sheen?: number;
  /** Resting tilt in degrees. */
  rotation?: number;
  /** How far it tilts while moving, in degrees. */
  tilt?: number;
  /** 0..1 — how bouncy the wobble is. */
  elasticity?: number;
  /** Lift a corner every few seconds. */
  idleHint?: boolean;
  draggable?: boolean;
  /** Spring back to where it started when released. */
  snapBack?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

type Corner = 0 | 1 | 2 | 3; // top-left, top-right, bottom-right, bottom-left

export function ElasticSticker({
  src,
  width = 200,
  height = 200,
  radius = 28,
  border = 8,
  borderColor = "#fafafa",
  backColor = "#e4e4e7",
  sheen = 0.5,
  rotation = -6,
  tilt = 16,
  elasticity = 0.7,
  idleHint = true,
  draggable = true,
  snapBack = false,
  onDragStart,
  onDragEnd,
  children,
  style,
}: ElasticStickerProps) {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const lift = useSharedValue(0);
  const tx = useSharedValue(0); // tilt around the x axis (from vertical motion)
  const ty = useSharedValue(0);
  const peel = useSharedValue(0);
  const [corner, setCorner] = useState<Corner>(2);
  const start = useRef({ px: 0, py: 0, x: 0, y: 0, lastX: 0, lastY: 0, held: false });
  const pos = useRef({ x: 0, y: 0 });

  const damping = 18 - 14 * Math.max(0, Math.min(1, elasticity));

  // A corner lifts on its own now and then.
  useEffect(() => {
    if (!idleHint) return;
    peel.value = withDelay(
      1800,
      withRepeat(
        withSequence(
          withTiming(0.55, { duration: 700 }),
          withTiming(0.55, { duration: 500 }),
          withSpring(0, { damping: 8, stiffness: 140 }),
          withTiming(0, { duration: 3600 }),
        ),
        -1,
        false,
      ),
    );
  }, [idleHint, peel]);

  const down = (e: GestureResponderEvent) => {
    const { locationX: lx, locationY: ly, pageX, pageY } = e.nativeEvent;
    start.current = { px: pageX, py: pageY, x: pos.current.x, y: pos.current.y, lastX: pageX, lastY: pageY, held: true };
    const right = lx > width / 2;
    const bottom = ly > height / 2;
    const nearCorner = Math.min(right ? width - lx : lx, bottom ? height - ly : ly) < Math.min(width, height) * 0.3;
    if (nearCorner || !draggable) {
      setCorner((bottom ? (right ? 2 : 3) : right ? 1 : 0) as Corner);
      peel.value = withSpring(1, { damping: 14, stiffness: 160 });
    }
    if (draggable) {
      lift.value = withSpring(1, { damping: 12, stiffness: 180 });
      onDragStart?.();
    }
  };
  const move = (e: GestureResponderEvent) => {
    if (!draggable || !start.current.held) return;
    const { pageX, pageY } = e.nativeEvent;
    const nx = start.current.x + (pageX - start.current.px);
    const ny = start.current.y + (pageY - start.current.py);
    pos.current = { x: nx, y: ny };
    x.value = nx;
    y.value = ny;
    // Tilt follows how fast the finger is moving.
    const vx = pageX - start.current.lastX;
    const vy = pageY - start.current.lastY;
    start.current.lastX = pageX;
    start.current.lastY = pageY;
    ty.value = withSpring(Math.max(-1, Math.min(1, vx / 14)), { damping: 14, stiffness: 200 });
    tx.value = withSpring(Math.max(-1, Math.min(1, -vy / 14)), { damping: 14, stiffness: 200 });
  };
  const up = () => {
    start.current.held = false;
    peel.value = withSpring(0, { damping: 9, stiffness: 150 });
    // Let go: wobble to a stop.
    const wobble = { damping, stiffness: 160, mass: 0.9 };
    lift.value = withSpring(0, wobble);
    tx.value = withSpring(0, { damping: damping * 0.45, stiffness: 120 });
    ty.value = withSpring(0, { damping: damping * 0.45, stiffness: 120 });
    if (snapBack) {
      pos.current = { x: 0, y: 0 };
      x.value = withSpring(0, wobble);
      y.value = withSpring(0, wobble);
    }
    if (draggable) onDragEnd?.();
  };

  const card = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { perspective: 600 },
      { rotateX: `${tx.value * tilt}deg` },
      { rotateY: `${ty.value * tilt}deg` },
      { rotate: `${rotation + ty.value * 5}deg` },
      { scale: 1 + lift.value * 0.07 },
    ],
  }));
  const shadow = useAnimatedStyle(() => ({
    opacity: 0.25 + lift.value * 0.2,
    transform: [
      { translateX: x.value + 2 + lift.value * 6 },
      { translateY: y.value + 6 + lift.value * 14 },
      { rotate: `${rotation}deg` },
      { scale: 1 + lift.value * 0.04 },
    ],
  }));
  const gloss = useAnimatedStyle(() => ({
    opacity: sheen * (0.35 + Math.abs(ty.value) * 0.5 + Math.abs(tx.value) * 0.3),
    transform: [{ translateX: ty.value * width * 0.5 - width * 0.1 }, { rotate: "24deg" }],
  }));
  const fold = useAnimatedStyle(() => {
    const p = Math.max(0, peel.value) * Math.min(width, height) * 0.38;
    const s = p * 1.4142;
    return { width: s, height: s, transform: [{ rotate: "45deg" }] };
  });

  const foldPos: ViewStyle =
    corner === 0
      ? { left: 0, top: 0 }
      : corner === 1
        ? { right: 0, top: 0 }
        : corner === 2
          ? { right: 0, bottom: 0 }
          : { left: 0, bottom: 0 };

  return (
    <View style={[{ width, height }, style]}>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: radius, backgroundColor: "#000", filter: "blur(8px)" } as ViewStyle,
          shadow,
        ]}
      />
      <Animated.View
        style={[
          {
            width,
            height,
            borderRadius: radius,
            backgroundColor: borderColor,
            padding: border,
            overflow: "hidden",
          },
          card,
        ]}
        onTouchStart={down}
        onTouchMove={move}
        onTouchEnd={up}
        onTouchCancel={up}
      >
        <View style={{ flex: 1, borderRadius: Math.max(0, radius - border), overflow: "hidden", backgroundColor: "#27272a" }}>
          {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : children}
        </View>
        <Animated.View
          pointerEvents="none"
          style={[
            { position: "absolute", top: -height * 0.2, bottom: -height * 0.2, width: width * 0.28, left: width * 0.35, backgroundColor: "#fff" },
            gloss,
          ]}
        />
        {/* The peeled corner: a folded triangle showing the sticker's back. */}
        <View pointerEvents="none" style={[styles.foldBox, foldPos]}>
          <Animated.View
            style={[
              {
                position: "absolute",
                backgroundColor: backColor,
                borderWidth: 1,
                borderColor: "rgba(0,0,0,0.15)",
              },
              fold,
            ]}
          />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  foldBox: { position: "absolute", width: 0, height: 0, alignItems: "center", justifyContent: "center" },
});
