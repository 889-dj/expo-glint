import { useEffect, useRef, type ReactNode } from "react";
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
 * ElasticSticker — a die-cut sticker you can pick up and peel.
 *  - Drag it anywhere: it lifts, tilts with your movement and wobbles to a stop.
 *  - Press near a corner and pull toward the middle: the corner curls back
 *    along a straight fold, showing the sticker's back. Let go and it
 *    sticks down again with a bounce.
 *  - Now and then a corner lifts by itself so people know it can be peeled.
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
  /** Color of the sticker's back, seen on the peeled flap. */
  backColor?: string;
  /** 0..1 — strength of the gloss that slides across when it tilts. */
  sheen?: number;
  /** Resting tilt in degrees. */
  rotation?: number;
  /** How far it tilts while moving, in degrees. */
  tilt?: number;
  /** 0..1 — how bouncy the wobble is. */
  elasticity?: number;
  /** Lift a corner every few seconds until someone touches it. */
  idleHint?: boolean;
  draggable?: boolean;
  /** Spring back to where it started when released. */
  snapBack?: boolean;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

const R2 = Math.SQRT2;

/**
 * Geometry of a peel, in the sticker's own pixels.
 * The fold is a straight line across the corner, `p` px in from it along the
 * diagonal. Everything on the corner side of the line is cut away, and its
 * mirror image lies on top as the flap.
 */
function geo(c: number, p: number, W: number, H: number) {
  "worklet";
  const cx = c === 1 || c === 2 ? W : 0;
  const cy = c >= 2 ? H : 0;
  const dx = (c === 1 || c === 2 ? -1 : 1) / R2;
  const dy = (c >= 2 ? -1 : 1) / R2;
  const phi = Math.atan2(-dx, dy); // rotation that turns "down" into the inward diagonal
  return { cx, cy, dx, dy, phi, fx: cx + dx * p, fy: cy + dy * p };
}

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
  const W = width;
  const H = height;
  const S = Math.max(W, H) * 3;
  const pmax = Math.min(W, H) * 0.5;

  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const lift = useSharedValue(0);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const peel = useSharedValue(0); // 0..1 of pmax
  const corner = useSharedValue(2); // 0 TL, 1 TR, 2 BR, 3 BL
  const g = useRef({ px: 0, py: 0, x: 0, y: 0, lastX: 0, lastY: 0, mode: "none" as "none" | "drag" | "peel", c: 2, base: 0 });
  const pos = useRef({ x: 0, y: 0 });

  const damping = 18 - 14 * Math.max(0, Math.min(1, elasticity));

  useEffect(() => {
    if (!idleHint) return;
    peel.value = withDelay(
      1800,
      withRepeat(
        withSequence(
          withTiming(0.3, { duration: 800 }),
          withTiming(0.3, { duration: 500 }),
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
    const right = lx > W / 2;
    const bottom = ly > H / 2;
    const c = bottom ? (right ? 2 : 3) : right ? 1 : 0;
    const dxc = right ? W - lx : lx;
    const dyc = bottom ? H - ly : ly;
    const near = Math.hypot(dxc, dyc) < Math.min(W, H) * 0.34;
    g.current = { px: pageX, py: pageY, x: pos.current.x, y: pos.current.y, lastX: pageX, lastY: pageY, mode: near ? "peel" : draggable ? "drag" : "none", c, base: 0.14 };
    if (near) {
      corner.value = c;
      peel.value = withTiming(0.14, { duration: 90 });
    } else if (draggable) {
      lift.value = withSpring(1, { damping: 12, stiffness: 180 });
      onDragStart?.();
    }
  };

  const move = (e: GestureResponderEvent) => {
    const s = g.current;
    const { pageX, pageY } = e.nativeEvent;
    if (s.mode === "peel") {
      const dx = (s.c === 1 || s.c === 2 ? -1 : 1) / R2;
      const dy = (s.c >= 2 ? -1 : 1) / R2;
      // Pull toward the middle to peel; push back to lay it flat again.
      const along = (pageX - s.px) * dx + (pageY - s.py) * dy;
      peel.value = Math.max(0, Math.min(1, s.base + along / pmax));
      return;
    }
    if (s.mode !== "drag") return;
    const nx = s.x + (pageX - s.px);
    const ny = s.y + (pageY - s.py);
    pos.current = { x: nx, y: ny };
    x.value = nx;
    y.value = ny;
    const vx = pageX - s.lastX;
    const vy = pageY - s.lastY;
    s.lastX = pageX;
    s.lastY = pageY;
    ty.value = withSpring(Math.max(-1, Math.min(1, vx / 14)), { damping: 14, stiffness: 200 });
    tx.value = withSpring(Math.max(-1, Math.min(1, -vy / 14)), { damping: 14, stiffness: 200 });
  };

  const up = () => {
    const s = g.current;
    if (s.mode === "peel") {
      // Sticks back down with a little bounce.
      peel.value = withSpring(0, { damping: 9, stiffness: 150, mass: 0.8 });
    } else if (s.mode === "drag") {
      const wobble = { damping, stiffness: 160, mass: 0.9 };
      lift.value = withSpring(0, wobble);
      tx.value = withSpring(0, { damping: damping * 0.45, stiffness: 120 });
      ty.value = withSpring(0, { damping: damping * 0.45, stiffness: 120 });
      if (snapBack) {
        pos.current = { x: 0, y: 0 };
        x.value = withSpring(0, wobble);
        y.value = withSpring(0, wobble);
      }
      onDragEnd?.();
    }
    s.mode = "none";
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
    transform: [{ translateX: ty.value * W * 0.5 - W * 0.1 }, { rotate: "24deg" }],
  }));

  // A: a big square, rotated so its far edge lies on the fold line. It clips
  // the sticker to the part that is still stuck down.
  const clipA = useAnimatedStyle(() => {
    const k = geo(corner.value, peel.value * pmax, W, H);
    const ax = k.fx + k.dx * (S / 2);
    const ay = k.fy + k.dy * (S / 2);
    return { left: ax - S / 2, top: ay - S / 2, transform: [{ rotate: `${k.phi}rad` }] };
  });
  // B: the sticker itself, counter-rotated and moved back to its true place.
  const faceB = useAnimatedStyle(() => {
    const k = geo(corner.value, peel.value * pmax, W, H);
    const ax = k.fx + k.dx * (S / 2);
    const ay = k.fy + k.dy * (S / 2);
    const vx = W / 2 - ax;
    const vy = H / 2 - ay;
    const c = Math.cos(k.phi);
    const s = Math.sin(k.phi);
    const lx = vx * c + vy * s;
    const ly = -vx * s + vy * c;
    return { left: S / 2 + lx - W / 2, top: S / 2 + ly - H / 2, transform: [{ rotate: `${-k.phi}rad` }] };
  });
  // The flap (and its shadow): the cut-off corner, mirrored across the fold.
  const flap = useAnimatedStyle(() => {
    const p = peel.value * pmax;
    const q = Math.max(p, 0.01);
    const k = geo(corner.value, p, W, H);
    return {
      opacity: p < 1.5 ? 0 : 1,
      width: 2 * q,
      height: q,
      left: k.fx + k.dx * (q / 2) - q,
      top: k.fy + k.dy * (q / 2) - q / 2,
      transform: [{ rotate: `${k.phi}rad` }],
    };
  });
  const flapShadow = useAnimatedStyle(() => {
    const p = peel.value * pmax;
    const q = Math.max(p * 1.22, 0.01);
    const k = geo(corner.value, p, W, H);
    return {
      opacity: p < 1.5 ? 0 : 0.22,
      width: 2 * q,
      height: q,
      left: k.fx + k.dx * (q / 2) - q,
      top: k.fy + k.dy * (q / 2) - q / 2,
      transform: [{ rotate: `${k.phi}rad` }],
    };
  });
  const flapSquare = useAnimatedStyle(() => {
    const q = Math.max(peel.value * pmax, 0.01);
    const L = q * R2;
    return { width: L, height: L, left: q - L / 2, top: -L / 2 };
  });
  const shadowSquare = useAnimatedStyle(() => {
    const q = Math.max(peel.value * pmax * 1.22, 0.01);
    const L = q * R2;
    return { width: L, height: L, left: q - L / 2, top: -L / 2 };
  });

  const face = (
    <View style={{ width: W, height: H, borderRadius: radius, backgroundColor: borderColor, padding: border, overflow: "hidden" }}>
      <View style={{ flex: 1, borderRadius: Math.max(0, radius - border), overflow: "hidden", backgroundColor: "#27272a" }}>
        {src ? <Image source={{ uri: src }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : children}
      </View>
      <Animated.View
        pointerEvents="none"
        style={[
          { position: "absolute", top: -H * 0.2, bottom: -H * 0.2, width: W * 0.28, left: W * 0.35, backgroundColor: "#fff" },
          gloss,
        ]}
      />
    </View>
  );

  return (
    <View style={[{ width: W, height: H }, style]}>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { borderRadius: radius, backgroundColor: "#000", filter: "blur(8px)" } as ViewStyle,
          shadow,
        ]}
      />
      <Animated.View style={[{ width: W, height: H }, card]}>
        {/* Sticker, clipped to the part that is still stuck down. */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: W, height: H }}>
            <Animated.View pointerEvents="none" style={[{ position: "absolute", width: S, height: S, overflow: "hidden" }, clipA]}>
              <Animated.View pointerEvents="none" style={[{ position: "absolute", width: W, height: H }, faceB]}>
                {face}
              </Animated.View>
            </Animated.View>
            {/* Shadow the flap casts, then the flap: the sticker's back. */}
            <Animated.View pointerEvents="none" style={[{ position: "absolute", overflow: "hidden" }, flapShadow]}>
              <Animated.View style={[{ position: "absolute", backgroundColor: "#000", transform: [{ rotate: "45deg" }] }, shadowSquare]} />
            </Animated.View>
            <Animated.View pointerEvents="none" style={[{ position: "absolute", overflow: "hidden" }, flap]}>
              <Animated.View
                style={[
                  { position: "absolute", backgroundColor: backColor, transform: [{ rotate: "45deg" }] },
                  flapSquare,
                ]}
              />
              {/* Light falling off the curl, and a crease on the fold. */}
              <View style={styles.crease} />
            </Animated.View>
          </View>
        </View>
        {/* Touch surface. */}
        <View
          style={StyleSheet.absoluteFill}
          onTouchStart={down}
          onTouchMove={move}
          onTouchEnd={up}
          onTouchCancel={up}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  crease: { position: "absolute", left: 0, right: 0, top: 0, height: 2, backgroundColor: "rgba(0,0,0,0.14)" },
});
