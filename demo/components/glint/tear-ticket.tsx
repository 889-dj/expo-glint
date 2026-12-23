import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, DashPathEffect, LinearGradient, Path, Skia, vec } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * TearTicket — a ticket with a perforated stub. Drag down along the
 * perforation and it tears open with a ragged edge; keep going and the stub
 * rips free and tumbles away. Let go early and the tear closes again. After a
 * tear the ticket resets itself (or tap it to restore right away).
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type TearTicketProps = {
  /** Content of the main (left) part. */
  children?: ReactNode;
  /** Content of the tear-off stub (right). */
  stub?: ReactNode;
  width?: number;
  height?: number;
  stubWidth?: number;
  /** Paper colour of the main part. */
  color?: string;
  /** Paper colour of the stub. Defaults to `color`. */
  stubColor?: string;
  /** Fraction (0..1) of the tear needed before it rips free on release. */
  threshold?: number;
  /** Auto-reset after this many ms. 0 = only on tap. */
  resetDelay?: number;
  onTear?: () => void;
  onReset?: () => void;
  /** Perforations ticking as they tear, and the final rip. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const PAD = 18;
const NOTCH = 9;
const RADIUS = 14;
const K = 0.5523;
const MAX_TILT = (17 * Math.PI) / 180;
const TICKS = 8; // perforations felt over a full tear

// Deterministic jagged offsets so the two halves tear along the same line.
function makeJag(n: number) {
  let s = 1337;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const out: number[] = [];
  for (let k = 0; k <= n; k++) {
    out.push(k === 0 || k === n ? 0 : (k % 2 ? 1 : -1) * (1.5 + rnd() * 3.5));
  }
  return out;
}

function bodyPath(perfX: number, H: number, jag: number[]) {
  const n = jag.length - 1;
  const r = RADIUS;
  const b = Skia.PathBuilder.Make();
  b.moveTo(r, 0);
  b.lineTo(perfX - NOTCH, 0);
  b.cubicTo(perfX - NOTCH, NOTCH * K, perfX - NOTCH * K, NOTCH, perfX, NOTCH);
  for (let k = 1; k <= n; k++) b.lineTo(perfX + jag[k], NOTCH + ((H - 2 * NOTCH) * k) / n);
  b.cubicTo(perfX - NOTCH * K, H - NOTCH, perfX - NOTCH, H - NOTCH * K, perfX - NOTCH, H);
  b.lineTo(r, H);
  b.quadTo(0, H, 0, H - r);
  b.lineTo(0, r);
  b.quadTo(0, 0, r, 0);
  b.close();
  return b.build();
}

function stubPath(stubW: number, H: number, jag: number[]) {
  const n = jag.length - 1;
  const r = RADIUS;
  const b = Skia.PathBuilder.Make();
  b.moveTo(NOTCH, 0);
  b.cubicTo(NOTCH, NOTCH * K, NOTCH * K, NOTCH, 0, NOTCH);
  for (let k = 1; k <= n; k++) b.lineTo(k === n ? 0 : jag[k] - 1, NOTCH + ((H - 2 * NOTCH) * k) / n);
  b.cubicTo(0, H - NOTCH * K, NOTCH * K, H - NOTCH, NOTCH, H);
  b.lineTo(stubW - r, H);
  b.quadTo(stubW, H, stubW, H - r);
  b.lineTo(stubW, r);
  b.quadTo(stubW, 0, stubW - r, 0);
  b.close();
  return b.build();
}

export function TearTicket({
  children,
  stub,
  width = 310,
  height = 130,
  stubWidth = 92,
  color = "#f6ecd6",
  stubColor,
  threshold = 0.5,
  resetDelay = 1800,
  onTear,
  onReset,
  haptics = true,
  style,
}: TearTicketProps) {
  const buzz = useHaptics(haptics);
  const snap = useHaptics(haptics); // own throttle, so a tick never swallows the rip
  const W = width;
  const H = height;
  const perfX = W - stubWidth;
  const tint = stubColor ?? color;

  const t = useSharedValue(0); // tear progress 0..1
  const fly = useSharedValue(0); // stub flight 0..1
  const appear = useSharedValue(1);
  // notch: furthest perforation felt this drag; armed: past the point of no return
  const g = useRef({ sy: 0, sx: 0, moved: 0, torn: false, notch: 0, armed: false });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const paths = useMemo(() => {
    const jag = makeJag(16);
    const guide = Skia.Path.MakeFromSVGString(
      `M ${perfX - 6 + PAD} ${PAD + NOTCH + 6} L ${perfX - 6 + PAD} ${PAD + H - NOTCH - 6}`,
    )!;
    return { body: bodyPath(perfX, H, jag), stub: stubPath(stubWidth, H, jag), guide };
  }, [perfX, stubWidth, H]);

  const reset = () => {
    if (timer.current) clearTimeout(timer.current);
    cancelAnimation(t);
    cancelAnimation(fly);
    g.current.torn = false;
    t.value = 0;
    fly.value = 0;
    appear.value = 0;
    appear.value = withTiming(1, { duration: 380, easing: Easing.out(Easing.cubic) });
    onReset?.();
  };

  const rip = () => {
    const d = g.current;
    if (d.torn) return;
    d.torn = true;
    snap("heavy");
    t.value = withTiming(1, { duration: 110, easing: Easing.out(Easing.quad) });
    fly.value = withDelay(60, withTiming(1, { duration: 820, easing: Easing.in(Easing.quad) }));
    onTear?.();
    if (resetDelay > 0) timer.current = setTimeout(reset, resetDelay + 880);
  };

  const onStart = (e: GestureResponderEvent) => {
    const d = g.current;
    d.sx = e.nativeEvent.pageX;
    d.sy = e.nativeEvent.pageY;
    d.moved = 0;
    if (!d.torn) cancelAnimation(t);
    d.notch = Math.floor(t.value * TICKS);
    d.armed = t.value >= threshold;
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    const dx = e.nativeEvent.pageX - d.sx;
    const dy = e.nativeEvent.pageY - d.sy;
    d.moved = Math.max(d.moved, Math.abs(dx) + Math.abs(dy));
    if (d.torn) return;
    const pull = dy + Math.max(dx, 0) * 0.6;
    const next = Math.min(Math.max(pull / (H * 0.9), 0), 1);
    t.value = next;
    if (next >= 1) return rip();
    const notch = Math.floor(next * TICKS);
    const armed = next >= threshold;
    if (armed && !d.armed) snap("light");
    else if (notch > d.notch) buzz("tick");
    d.notch = Math.max(d.notch, notch);
    d.armed = d.armed || armed;
  };
  const onEnd = () => {
    const d = g.current;
    if (d.torn) {
      if (d.moved < 8 && fly.value > 0.15) reset();
      return;
    }
    if (t.value >= threshold) rip();
    else t.value = withSpring(0, { damping: 20, stiffness: 220, overshootClamping: true });
  };

  const stubStyle = useAnimatedStyle(() => {
    const hx = -stubWidth / 2;
    const hy = t.value * H - H / 2;
    const f = fly.value;
    return {
      opacity: appear.value * (1 - f * f * f),
      transform: [
        { translateX: f * 70 },
        { translateY: f * f * 360 },
        { rotate: `${f * 0.7}rad` },
        { translateX: hx },
        { translateY: hy },
        { rotate: `${t.value * MAX_TILT}rad` },
        { translateX: -hx },
        { translateY: -hy },
      ],
    };
  });
  const bodyStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -1.5 * t.value }, { rotate: `${-0.012 * t.value}rad` }],
  }));

  const canvasStyle = (w: number): ViewStyle => ({
    position: "absolute",
    left: -PAD,
    top: -PAD,
    width: w + PAD * 2,
    height: H + PAD * 2,
  });
  const originStyle = { transform: [{ translateX: PAD }, { translateY: PAD }] };

  return (
    <View
      style={[{ width: W, height: H }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      {/* shadows live under both papers so they never smudge the seam */}
      <Animated.View pointerEvents="none" style={[styles.part, { left: perfX, width: stubWidth, height: H }, stubStyle]}>
        <Canvas style={canvasStyle(stubWidth)}>
          <Path path={paths.stub} color="#000" opacity={0.3} transform={[{ translateX: PAD }, { translateY: PAD + 5 }]}>
            <Blur blur={8} />
          </Path>
        </Canvas>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.part, { left: 0, width: perfX, height: H }, bodyStyle]}>
        <Canvas style={canvasStyle(perfX)}>
          <Path path={paths.body} color="#000" opacity={0.3} transform={[{ translateX: PAD }, { translateY: PAD + 5 }]}>
            <Blur blur={8} />
          </Path>
        </Canvas>
      </Animated.View>

      <Animated.View style={[styles.part, { left: perfX, width: stubWidth, height: H }, stubStyle]}>
        <Canvas style={canvasStyle(stubWidth)} pointerEvents="none">
          <Path path={paths.stub} transform={originStyle.transform}>
            <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={[tint, shade(tint)]} />
          </Path>
        </Canvas>
        <View style={styles.content} pointerEvents="none">
          {stub ?? <DefaultStub />}
        </View>
      </Animated.View>
      <Animated.View style={[styles.part, { left: 0, width: perfX, height: H }, bodyStyle]}>
        <Canvas style={canvasStyle(perfX)} pointerEvents="none">
          <Path path={paths.body} transform={originStyle.transform}>
            <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={[color, shade(color)]} />
          </Path>
          <Path
            path={paths.guide}
            style="stroke"
            strokeWidth={1.5}
            color="rgba(60,40,10,0.28)"
          >
            <DashPathEffect intervals={[3, 5]} />
          </Path>
        </Canvas>
        <View style={styles.content} pointerEvents="none">
          {children ?? <DefaultBody />}
        </View>
      </Animated.View>
    </View>
  );
}

// A touch darker than the base colour, for the paper's vertical gradient.
function shade(hex: string) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const f = (c: number) => Math.round(c * 0.93);
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function DefaultBody() {
  return (
    <View style={styles.body}>
      <Text style={styles.kicker}>ADMIT ONE</Text>
      <Text style={styles.title}>Glint Festival</Text>
      <Text style={styles.meta}>Sat 14 Jun · Gate B · Row 4, Seat 12</Text>
    </View>
  );
}

function DefaultStub() {
  return (
    <View style={styles.stubBox}>
      <Text style={styles.kicker}>NO.</Text>
      <Text style={styles.number}>0042</Text>
      <View style={styles.bars}>
        {[3, 1, 2, 1, 3, 2, 1, 2].map((w, i) => (
          <View key={i} style={{ width: w, height: 22, backgroundColor: "#3b2f1e" }} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  part: { position: "absolute", top: 0 },
  content: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
  body: { flex: 1, justifyContent: "center", paddingHorizontal: 22, gap: 4 },
  kicker: { color: "#a16207", fontSize: 11, fontWeight: "800", letterSpacing: 2 },
  title: { color: "#3b2f1e", fontSize: 26, fontWeight: "800", letterSpacing: -0.5 },
  meta: { color: "#6b5a3e", fontSize: 12, fontWeight: "500" },
  stubBox: { flex: 1, alignItems: "center", justifyContent: "center", gap: 4 },
  number: { color: "#3b2f1e", fontSize: 22, fontWeight: "800", letterSpacing: 1 },
  bars: { flexDirection: "row", gap: 2, marginTop: 6 },
});
