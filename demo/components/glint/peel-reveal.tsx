import { useEffect, useRef, type ReactNode } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Group, LinearGradient, Path, Skia } from "@shopify/react-native-skia";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * PeelReveal — drag the bottom-right corner of a card up and over: it peels
 * back like a sticker, showing a curled flap with the paper's back side and a
 * soft shadow, and reveals what is underneath. Peel past the threshold and it
 * lifts away; let go early and it springs back. Tap the revealed content to
 * restore.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type PeelRevealProps = {
  /** What sits on top and gets peeled. Alias: `front`. */
  children?: ReactNode;
  front?: ReactNode;
  /** What is revealed underneath. */
  back?: ReactNode;
  width?: number;
  height?: number;
  borderRadius?: number;
  /** Colour of the flap (the back side of the sticker). */
  peelColor?: string;
  /** Fraction (0..1) of the card diagonal you have to peel before it lets go. */
  threshold?: number;
  /** How much of the corner is already curled at rest, in px. */
  restPeel?: number;
  /** Auto-restore after this many ms once peeled. 0 = wait for a tap. */
  resetDelay?: number;
  onPeel?: () => void;
  onReset?: () => void;
  style?: StyleProp<ViewStyle>;
};

type Fold = { mx: number; my: number; nx: number; ny: number };

// The corner C = (W, H) is lifted to P. The fold line is the perpendicular
// bisector of C-P; n points from the fold line toward the lifted corner.
function fold(px: number, py: number, W: number, H: number): Fold {
  "worklet";
  const dx = W - px;
  const dy = H - py;
  const len = Math.sqrt(dx * dx + dy * dy);
  const inv = len > 0.001 ? 1 / len : 0;
  return {
    mx: (W + px) / 2,
    my: (H + py) / 2,
    nx: len > 0.001 ? dx * inv : Math.SQRT1_2,
    ny: len > 0.001 ? dy * inv : Math.SQRT1_2,
  };
}

// Card rectangle clipped to the half-plane beyond the fold (Sutherland-Hodgman).
function removedPoly(f: Fold, W: number, H: number): number[] {
  "worklet";
  const pts = [0, 0, W, 0, W, H, 0, H];
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const ax = pts[i * 2];
    const ay = pts[i * 2 + 1];
    const bx = pts[j * 2];
    const by = pts[j * 2 + 1];
    const da = (ax - f.mx) * f.nx + (ay - f.my) * f.ny;
    const db = (bx - f.mx) * f.nx + (by - f.my) * f.ny;
    if (da >= 0) out.push(ax, ay);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
    }
  }
  return out;
}

function toPath(pts: number[], reflect: Fold | null) {
  "worklet";
  const b = Skia.PathBuilder.Make();
  if (pts.length >= 6) {
    for (let i = 0; i < pts.length; i += 2) {
      let x = pts[i];
      let y = pts[i + 1];
      if (reflect) {
        const d = (x - reflect.mx) * reflect.nx + (y - reflect.my) * reflect.ny;
        x -= 2 * d * reflect.nx;
        y -= 2 * d * reflect.ny;
      }
      if (i === 0) b.moveTo(x, y);
      else b.lineTo(x, y);
    }
    b.close();
  }
  return b.build();
}

export function PeelReveal({
  children,
  front,
  back,
  width = 280,
  height = 220,
  borderRadius = 22,
  peelColor = "#e7e5e4",
  threshold = 0.5,
  restPeel = 30,
  resetDelay = 0,
  onPeel,
  onReset,
  style,
}: PeelRevealProps) {
  const W = width;
  const H = height;
  const diag = Math.sqrt(W * W + H * H);
  const L = diag * 2;

  const px = useSharedValue(W - restPeel);
  const py = useSharedValue(H - restPeel);
  const gone = useSharedValue(0);
  const g = useRef({ sx: 0, sy: 0, p0x: 0, p0y: 0, moved: 0, peeled: false });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const reset = () => {
    const d = g.current;
    if (timer.current) clearTimeout(timer.current);
    d.peeled = false;
    px.value = W - restPeel;
    py.value = H - restPeel;
    gone.value = withTiming(0, { duration: 320 });
    onReset?.();
  };

  const complete = () => {
    const d = g.current;
    d.peeled = true;
    px.value = withTiming(W * 0.1, { duration: 260 });
    py.value = withTiming(H * 0.1, { duration: 260 });
    gone.value = withDelay(120, withTiming(1, { duration: 300 }));
    onPeel?.();
    if (resetDelay > 0) timer.current = setTimeout(reset, resetDelay);
  };

  const onStart = (e: GestureResponderEvent) => {
    const d = g.current;
    d.sx = e.nativeEvent.pageX;
    d.sy = e.nativeEvent.pageY;
    d.moved = 0;
    if (d.peeled) return;
    cancelAnimation(px);
    cancelAnimation(py);
    d.p0x = px.value;
    d.p0y = py.value;
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    const dx = e.nativeEvent.pageX - d.sx;
    const dy = e.nativeEvent.pageY - d.sy;
    d.moved = Math.max(d.moved, Math.abs(dx) + Math.abs(dy));
    if (d.peeled) return;
    const nx = Math.min(Math.max(d.p0x + dx, 0), W);
    const ny = Math.min(Math.max(d.p0y + dy, 0), H);
    px.value = nx;
    py.value = ny;
    if (Math.hypot(W - nx, H - ny) >= diag * 0.85) complete();
  };
  const onEnd = () => {
    const d = g.current;
    if (d.peeled) {
      if (d.moved < 10 && gone.value > 0.5) reset();
      return;
    }
    const prog = Math.hypot(W - px.value, H - py.value) / diag;
    if (prog >= threshold) {
      complete();
    } else {
      const cfg = { damping: 18, stiffness: 190, mass: 0.8, overshootClamping: true };
      px.value = withSpring(W - restPeel, cfg);
      py.value = withSpring(H - restPeel, cfg);
    }
  };

  const geo = useDerivedValue(() => fold(px.value, py.value, W, H));
  const removed = useDerivedValue(() => toPath(removedPoly(geo.value, W, H), null));
  const flap = useDerivedValue(() => toPath(removedPoly(geo.value, W, H), geo.value));
  const foldStart = useDerivedValue(() => ({ x: geo.value.mx, y: geo.value.my }));
  const flapTip = useDerivedValue(() => ({ x: px.value, y: py.value }));
  const shadeEnd = useDerivedValue(() => ({
    x: geo.value.mx + geo.value.nx * 60,
    y: geo.value.my + geo.value.ny * 60,
  }));

  // The front is clipped to the kept side of the fold by a rotated, overflow
  // hidden box with a counter-rotated copy of the content inside.
  const wrapStyle = useAnimatedStyle(() => {
    const f = geo.value;
    const phi = Math.atan2(f.ny, f.nx);
    const qx = f.mx - (f.nx * L) / 2;
    const qy = f.my - (f.ny * L) / 2;
    return {
      left: qx - L / 2,
      top: qy - L / 2,
      transform: [{ rotate: `${phi}rad` }],
    };
  });
  const innerStyle = useAnimatedStyle(() => {
    const f = geo.value;
    const phi = Math.atan2(f.ny, f.nx);
    const qx = f.mx - (f.nx * L) / 2;
    const qy = f.my - (f.ny * L) / 2;
    const dx = W / 2 - qx;
    const dy = H / 2 - qy;
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    const lx = c * dx + s * dy;
    const ly = -s * dx + c * dy;
    return {
      left: L / 2 + lx - W / 2,
      top: L / 2 + ly - H / 2,
      transform: [{ rotate: `${-phi}rad` }],
    };
  });
  const topStyle = useAnimatedStyle(() => ({
    opacity: 1 - gone.value,
    transform: [{ scale: 1 + gone.value * 0.04 }],
  }));

  const frontNode = children ?? front ?? <DefaultFront />;

  return (
    <View
      style={[{ width: W, height: H, borderRadius, overflow: "hidden" }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      <View style={StyleSheet.absoluteFill}>{back ?? <DefaultBack />}</View>
      <Animated.View style={[StyleSheet.absoluteFill, topStyle]} pointerEvents="none">
        <Animated.View style={[styles.wrap, { width: L, height: L }, wrapStyle]}>
          <Animated.View style={[styles.inner, { width: W, height: H }, innerStyle]}>{frontNode}</Animated.View>
        </Animated.View>
        <Canvas style={StyleSheet.absoluteFill}>
          <Path path={removed}>
            <LinearGradient start={foldStart} end={shadeEnd} colors={["rgba(0,0,0,0.38)", "rgba(0,0,0,0)"]} />
          </Path>
          <Group transform={[{ translateX: 2 }, { translateY: 3 }]}>
            <Path path={flap} color="#000" opacity={0.4}>
              <Blur blur={7} />
            </Path>
          </Group>
          <Path path={flap} color={peelColor} />
          <Path path={flap}>
            <LinearGradient start={foldStart} end={flapTip} colors={["rgba(255,255,255,0.5)", "rgba(0,0,0,0.2)"]} />
          </Path>
        </Canvas>
      </Animated.View>
    </View>
  );
}

function DefaultFront() {
  return (
    <View style={[styles.fill, { backgroundColor: "#f97316" }]}>
      <Text style={styles.frontTitle}>Peel me</Text>
      <Text style={styles.frontSub}>drag the corner</Text>
    </View>
  );
}

function DefaultBack() {
  return (
    <View style={[styles.fill, { backgroundColor: "#18181b" }]}>
      <Text style={styles.backTitle}>20% off</Text>
      <Text style={styles.backSub}>code GLINT20</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", overflow: "hidden" },
  inner: { position: "absolute" },
  fill: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  frontTitle: { color: "#fff", fontSize: 34, fontWeight: "800", letterSpacing: -0.5 },
  frontSub: { color: "rgba(255,255,255,0.8)", fontSize: 14, fontWeight: "500" },
  backTitle: { color: "#fbbf24", fontSize: 38, fontWeight: "800", letterSpacing: -0.5 },
  backSub: { color: "#a1a1aa", fontSize: 14, fontWeight: "500", letterSpacing: 1 },
});
