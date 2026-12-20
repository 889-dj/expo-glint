import { useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Blur, Canvas, Path, Skia } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * PaperPlaneSend — a message card. Swipe it up (the fold follows your finger)
 * or tap Send and the card folds in on itself into a paper plane, which dips,
 * then launches off the screen. A moment later a fresh card fades back in.
 *
 * The plane flies outside the card's bounds, so do not put the component in
 * a parent that clips (overflow hidden / ScrollView) if you want it to leave.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type PaperPlaneSendProps = {
  /** Replaces the default card body. The default Send button is still shown unless `showButton` is false. */
  children?: ReactNode;
  to?: string;
  message?: string;
  width?: number;
  height?: number;
  /** Card / plane colour. */
  paperColor?: string;
  accent?: string;
  /** Show the built-in Send button. */
  showButton?: boolean;
  /** Fraction (0..1) of the fold needed on release to launch. */
  threshold?: number;
  /** Pause after the plane is gone, before the card comes back. */
  resetDelay?: number;
  onSend?: () => void;
  style?: StyleProp<ViewStyle>;
};

const PAD = 70;
const FLIGHT_MS = 980;

// Vertex order: TL, TM, TR, BL, BM, BR as (x, y) pairs.
// Card: the full rectangle, in units of half-width / half-height.
const K0 = [-1, -1, 0, -1, 1, -1, -1, 1, 0, 1, 1, 1];
// Halfway: top corners folded in, a narrow "house" shape.
const K1 = [-0.5, -0.25, 0, -1, 0.5, -0.25, -0.5, 1, 0, 1, 0.5, 1];
// Plane: nose up, in units of S.
const K2 = [-0.66, 0.64, 0, -1, 0.66, 0.64, -0.12, 0.95, 0, 0.5, 0.12, 0.95];
// Triangles as indices into the vertex list, and how dark each facet is.
const TRIS = [
  [0, 1, 4],
  [0, 4, 3],
  [1, 2, 4],
  [2, 5, 4],
];
const SHADE = [0.04, 0.2, 0.1, 0.3];

function ease(x: number) {
  "worklet";
  const c = Math.min(Math.max(x, 0), 1);
  return c * c * (3 - 2 * c);
}

// Vertex positions (px, centred on the card) for fold progress p.
function verts(p: number, W: number, H: number, S: number): number[] {
  "worklet";
  const a = ease(p / 0.5);
  const b = ease((p - 0.5) / 0.5);
  const out: number[] = [];
  for (let i = 0; i < 12; i += 2) {
    const x1 = (K0[i] + (K1[i] - K0[i]) * a) * (W / 2);
    const y1 = (K0[i + 1] + (K1[i + 1] - K0[i + 1]) * a) * (H / 2);
    const x2 = K2[i] * S;
    const y2 = K2[i + 1] * S;
    out.push(x1 + (x2 - x1) * b, y1 + (y2 - y1) * b);
  }
  return out;
}

function Facet({
  tri,
  shade,
  p,
  W,
  H,
  S,
  paper,
}: {
  tri: number[];
  shade: number;
  p: SharedValue<number>;
  W: number;
  H: number;
  S: number;
  paper: string;
}) {
  const path = useDerivedValue(() => {
    const v = verts(p.value, W, H, S);
    const b = Skia.PathBuilder.Make();
    for (let i = 0; i < 3; i++) {
      const x = PAD + W / 2 + v[tri[i] * 2];
      const y = PAD + H / 2 + v[tri[i] * 2 + 1];
      if (i === 0) b.moveTo(x, y);
      else b.lineTo(x, y);
    }
    b.close();
    return b.build();
  });
  const dark = useDerivedValue(() => shade * ease(p.value * 1.6));
  const line = useDerivedValue(() => 0.14 * ease(p.value * 1.6));
  return (
    <>
      <Path path={path} color={paper} />
      <Path path={path} color="#1c1917" opacity={dark} />
      <Path path={path} color="#1c1917" opacity={line} style="stroke" strokeWidth={0.8} />
    </>
  );
}

export function PaperPlaneSend({
  children,
  to = "Mia",
  message = "Running ten minutes late, save me a seat by the window?",
  width = 280,
  height = 190,
  paperColor = "#fafaf9",
  accent = "#0ea5e9",
  showButton = true,
  threshold = 0.4,
  resetDelay = 700,
  onSend,
  style,
}: PaperPlaneSendProps) {
  const W = width;
  const H = height;
  const S = Math.min(W, H) * 0.5;

  const p = useSharedValue(0); // fold 0..1
  const f = useSharedValue(0); // flight 0..1
  const s = useSharedValue(1); // card presence
  const g = useRef({ sy: 0, sending: false });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
    },
    [],
  );

  const launch = () => {
    const d = g.current;
    if (d.sending) return;
    d.sending = true;
    cancelAnimation(p);
    const fold = Math.round(240 + 520 * (1 - p.value));
    p.value = withTiming(1, { duration: fold, easing: Easing.out(Easing.cubic) });
    f.value = withDelay(fold + 70, withTiming(1, { duration: FLIGHT_MS, easing: Easing.in(Easing.cubic) }));
    onSend?.();
    const done = fold + 70 + FLIGHT_MS + resetDelay;
    timers.current.push(
      setTimeout(() => {
        s.value = 0;
        p.value = 0;
        f.value = 0;
        s.value = withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) });
        timers.current.push(
          setTimeout(() => {
            g.current.sending = false;
          }, 300),
        );
      }, done),
    );
  };

  const onStart = (e: GestureResponderEvent) => {
    if (g.current.sending) return;
    cancelAnimation(p);
    g.current.sy = e.nativeEvent.pageY + p.value * H * 0.85;
  };
  const onMove = (e: GestureResponderEvent) => {
    if (g.current.sending) return;
    p.value = Math.min(Math.max((g.current.sy - e.nativeEvent.pageY) / (H * 0.85), 0), 1);
  };
  const onEnd = () => {
    if (g.current.sending) return;
    if (p.value >= threshold) launch();
    else p.value = withSpring(0, { damping: 20, stiffness: 200, overshootClamping: true });
  };

  const D = Math.max(W, H) * 2.6;
  const stack = useAnimatedStyle(() => {
    const t = f.value;
    const dip = t < 0.18 ? 16 * Math.sin((t / 0.18) * Math.PI) : 0;
    return {
      opacity: 1 - ease((t - 0.72) / 0.28),
      transform: [
        { translateX: D * 0.6 * t },
        { translateY: -p.value * 12 - D * 0.95 * t + dip },
        { rotate: `${ease(t * 3) * 0.59}rad` },
        { scale: (0.94 + 0.06 * s.value) * (1 - 0.6 * t) },
      ],
    };
  });
  const cardStyle = useAnimatedStyle(() => ({
    opacity: s.value * (1 - ease(p.value / 0.22)),
  }));
  const planeStyle = useAnimatedStyle(() => ({ opacity: ease(p.value / 0.12) * s.value }));

  const all = useDerivedValue(() => {
    const v = verts(p.value, W, H, S);
    const b = Skia.PathBuilder.Make();
    for (let k = 0; k < 4; k++) {
      for (let i = 0; i < 3; i++) {
        const x = PAD + W / 2 + v[TRIS[k][i] * 2];
        const y = PAD + H / 2 + v[TRIS[k][i] * 2 + 1];
        if (i === 0) b.moveTo(x, y);
        else b.lineTo(x, y);
      }
      b.close();
    }
    return b.build();
  });
  const shadowOp = useDerivedValue(() => 0.28 * ease(p.value * 1.4));

  const canvasBox = useMemo<ViewStyle>(
    () => ({ position: "absolute", left: -PAD, top: -PAD, width: W + PAD * 2, height: H + PAD * 2 }),
    [W, H],
  );

  return (
    <View
      style={[{ width: W, height: H }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      <Animated.View style={[{ width: W, height: H }, stack]}>
        <Animated.View style={[StyleSheet.absoluteFill, planeStyle]} pointerEvents="none">
          <Canvas style={canvasBox}>
            <Path path={all} color="#000" opacity={shadowOp} transform={[{ translateX: 6 }, { translateY: 12 }]}>
              <Blur blur={10} />
            </Path>
            {TRIS.map((tri, i) => (
              <Facet key={i} tri={tri} shade={SHADE[i]} p={p} W={W} H={H} S={S} paper={paperColor} />
            ))}
          </Canvas>
        </Animated.View>
        <Animated.View style={[styles.card, { backgroundColor: paperColor }, cardStyle]}>
          {children ?? (
            <View style={styles.body}>
              <Text style={styles.to}>
                To <Text style={{ color: accent }}>{to}</Text>
              </Text>
              <Text style={styles.msg}>{message}</Text>
            </View>
          )}
          {showButton ? (
            <View style={styles.footer}>
              <Text style={styles.hint}>swipe up to send</Text>
              <Pressable onPress={launch} style={[styles.btn, { backgroundColor: accent }]}>
                <Text style={styles.btnText}>Send</Text>
              </Pressable>
            </View>
          ) : null}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: "absolute",
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    borderRadius: 14,
    padding: 18,
    justifyContent: "space-between",
    shadowColor: "#000",
    shadowOpacity: 0.28,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  body: { gap: 8 },
  to: { color: "#78716c", fontSize: 13, fontWeight: "600", letterSpacing: 0.3 },
  msg: { color: "#1c1917", fontSize: 18, lineHeight: 24, fontWeight: "600", letterSpacing: -0.2 },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  hint: { color: "#a8a29e", fontSize: 12, fontWeight: "500" },
  btn: { paddingHorizontal: 18, paddingVertical: 9, borderRadius: 999 },
  btnText: { color: "#fff", fontSize: 14, fontWeight: "700" },
});
