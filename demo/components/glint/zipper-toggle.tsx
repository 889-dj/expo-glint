import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Dimensions,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  BlurMask,
  Canvas,
  Circle,
  DashPathEffect,
  Group,
  LinearGradient,
  Path,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * ZipperToggle — a horizontal zipper. Drag the metal slider and the two tooth
 * rows part behind it into a V; the fabric tapes peel away and `children` shows
 * through the opening. Ahead of the slider the teeth stay interlocked.
 *
 * It follows your finger and stays wherever you stop it. A quick flick carries
 * it the rest of the way; a tap on the pull zips it fully open or shut. The pull
 * tab hangs from a hinge and swings like a pendulum, then settles.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type ZipperToggleProps = {
  /** Controlled open state (true once the zip reaches the far end). */
  open?: boolean;
  defaultOpen?: boolean;
  onChange?: (open: boolean) => void;
  /** Revealed through the opening. */
  children?: ReactNode;
  height?: number;
  /** Fabric colour. */
  color?: string;
  /** Metal colour of the teeth and the slider body. */
  teethColor?: string;
  /** Enamel colour of the pull tab. */
  pullColor?: string;
  /** Background of the revealed section. */
  contentColor?: string;
  /** Ticks over the teeth and a knock at either end. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const PAD = 34; // slider centre inset at either end
const PITCH = 12; // tooth column pitch (alternating top / bottom tape)
const TW = 10.2; // tooth width
const TH = 13; // tooth height
const SLIDER_FRONT = 17; // narrow end, ahead of centre
const SLIDER_REAR = 29; // wide end, behind centre
const G0 = 11; // half opening at the slider's wide end
const MARGIN = 12; // fabric kept above/below a fully open mouth
const STEP = 4;
const HIT_W = 80;
const FLICK = 650; // px/s
const OVERPULL = 7; // px the slider may be pushed past either end
const TAB_L = 48;
const SK = 1.2; // slider drawing scale

/** Half-opening (px) at x for a slider centred at cx. V-shaped, widens with distance. */
function gapAt(x: number, cx: number, maxHalf: number, ramp: number) {
  "worklet";
  const front = cx + SLIDER_FRONT;
  const rear = cx - SLIDER_REAR;
  if (x >= front) return 0;
  if (x >= rear) return (G0 * (front - x)) / (front - rear);
  const t = Math.min((rear - x) / ramp, 1);
  const s = t * t * (3 - 2 * t);
  return G0 + (maxHalf - G0) * (0.72 * t + 0.28 * s);
}

/** y of an edge curve. kind 0 board edge, 1 tape edge, 2 window edge, 3 stitch line. s = -1 top, +1 bottom. */
function edgeY(kind: number, s: number, g: number, yc: number, H: number) {
  "worklet";
  if (kind === 0) return s < 0 ? 0 : H;
  if (kind === 1) return yc + s * (g + 0.9 * TH);
  if (kind === 2) return yc + s * Math.max(0, g - 0.1 * TH);
  return yc + s * (g + 0.9 * TH + 7);
}

/** Closed band between two edge curves (padA/padB push the curve toward the centreline). */
function bandPath(
  W: number, H: number, cx: number, maxHalf: number, ramp: number, s: number,
  kA: number, padA: number, kB: number, padB: number,
) {
  "worklet";
  const b = Skia.PathBuilder.Make();
  const yc = H / 2;
  const n = Math.ceil(W / STEP);
  for (let i = 0; i <= n; i++) {
    const x = Math.min(W, i * STEP);
    const y = edgeY(kA, s, gapAt(x, cx, maxHalf, ramp), yc, H) - s * padA;
    if (i === 0) b.moveTo(x, y);
    else b.lineTo(x, y);
  }
  for (let i = n; i >= 0; i--) {
    const x = Math.min(W, i * STEP);
    b.lineTo(x, edgeY(kB, s, gapAt(x, cx, maxHalf, ramp), yc, H) - s * padB);
  }
  b.close();
  return b.detach();
}

function linePath(W: number, H: number, cx: number, maxHalf: number, ramp: number, s: number, kind: number) {
  "worklet";
  const b = Skia.PathBuilder.Make();
  const yc = H / 2;
  const n = Math.ceil(W / STEP);
  for (let i = 0; i <= n; i++) {
    const x = Math.min(W, i * STEP);
    const y = edgeY(kind, s, gapAt(x, cx, maxHalf, ramp), yc, H);
    if (i === 0) b.moveTo(x, y);
    else b.lineTo(x, y);
  }
  return b.detach();
}

/** Teeth: mode 0 body, 1 top highlight, 2 underside shadow. Even columns hang from the top tape, odd rise from the bottom. */
function teethPath(W: number, H: number, cx: number, maxHalf: number, ramp: number, mode: number) {
  "worklet";
  const b = Skia.PathBuilder.Make();
  const yc = H / 2;
  const n = Math.floor(W / PITCH);
  const x0 = (W - n * PITCH) / 2;
  for (let i = 0; i < n; i++) {
    const xc = x0 + (i + 0.5) * PITCH;
    // Skip teeth hidden under the slider body.
    if (xc > cx - SLIDER_REAR + 2 && xc < cx + SLIDER_FRONT) continue;
    const g = gapAt(xc, cx, maxHalf, ramp);
    const top = i % 2 === 0;
    const y = top ? yc - g - 0.9 * TH : yc + g - 0.1 * TH;
    const x = xc - TW / 2;
    if (mode === 0) b.addRRect(Skia.RRectXY(Skia.XYWHRect(x, y, TW, TH), 2.2, 2.2));
    else if (mode === 1) b.addRect(Skia.XYWHRect(x + 1.4, y + 1.2, TW - 2.8, 2));
    else b.addRect(Skia.XYWHRect(x + 0.6, y + TH - 3, TW - 1.2, 2.4));
  }
  return b.detach();
}

// Static slider geometry (local space: origin at slider centre, +x toward the closed teeth).
const BODY = Skia.Path.MakeFromSVGString(
  "M-21 -19 L13 -10.5 Q18 -9.5 18 -5 L18 5 Q18 9.5 13 10.5 L-21 19 Q-24 19 -24 15 L-24 -15 Q-24 -19 -21 -19 Z",
)!;
const PLATE = Skia.Path.MakeFromSVGString(
  "M-17 -11 L11 -5.5 Q13 -5 13 -3 L13 3 Q13 5 11 5.5 L-17 11 Q-19 11 -19 9 L-19 -9 Q-19 -11 -17 -11 Z",
)!;
const SLOT = Skia.Path.MakeFromSVGString("M-12 0 L10 0")!;
const RIM = Skia.Path.MakeFromSVGString("M-21 -17.6 L12 -9.4")!;
const TAB = Skia.Path.MakeFromSVGString("M-7 -4 L7 -4 L7 27 Q7 38 0 38 Q-7 38 -7 27 Z")!;
const TAB_HOLE = Skia.Path.MakeFromSVGString("M-3.4 18 L3.4 18 L3.4 28 Q3.4 31.4 0 31.4 Q-3.4 31.4 -3.4 28 Z")!;
const TAB_RIM = Skia.Path.MakeFromSVGString("M-5.2 -2 L-5.2 27 Q-5.2 36 0 36")!;

/** Lighten (amt > 0) or darken (amt < 0) a #rrggbb colour. Anything else is returned untouched. */
function shade(hex: string, amt: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const t = amt < 0 ? 0 : 255;
  const p = Math.abs(amt);
  const ch = (v: number) => Math.round((t - v) * p + v);
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** pageX on native; falls back to the touch list on web, where the DOM TouchEvent has no pageX. */
function pageXOf(e: GestureResponderEvent) {
  const n = e.nativeEvent;
  if (typeof n.pageX === "number") return n.pageX;
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return t ? t.pageX : 0;
}

export function ZipperToggle({
  open,
  defaultOpen = false,
  onChange,
  children,
  height = 180,
  color = "#52525b",
  teethColor = "#d4d4d8",
  pullColor = "#f59e0b",
  contentColor = "#1e1b4b",
  haptics = true,
  style,
}: ZipperToggleProps) {
  const buzz = useHaptics(haptics);
  const endStop = useHaptics(haptics); // own throttle, so a tooth tick never swallows the stop
  const [width, setWidth] = useState(() => Dimensions.get("window").width - 48);
  const [inner, setInner] = useState(defaultOpen);
  const isOpen = open ?? inner;
  const openRef = useRef(isOpen);
  openRef.current = isOpen;

  const yc = height / 2;
  const travel = Math.max(width - PAD * 2, 1);
  const maxHalf = Math.max(yc - MARGIN - 0.9 * TH, G0 + 4);
  const ramp = Math.max(Math.min(140, width * 0.45), 1);

  const progress = useSharedValue(isOpen ? 1 : 0); // 0 zipped ... 1 open
  const over = useSharedValue(0); // px past either end (soft stop)
  const dragging = useSharedValue(0);
  const fingerT = useSharedValue(0); // unclamped finger position, in travel units
  const theta = useSharedValue(0); // pull-tab angle (rad), + swings toward +x
  const omega = useSharedValue(0);
  const hx = useSharedValue(PAD + (isOpen ? travel : 0)); // smoothed hinge x
  const hv = useSharedValue(0); // hinge velocity (px/s)
  const vel = useSharedValue(0);
  const byUser = useSharedValue(false); // only the user's own zipping is felt
  const tooth = useSharedValue(0);
  const atEnd = useSharedValue(isOpen ? 1 : 0); // -1 while between the ends

  const startOffset = useRef(0);
  const moved = useRef(0);
  const startX = useRef(0);
  const last = useRef({ x: 0, t: 0, v: 0 });
  const targetRef = useRef<number | null>(null); // end we are animating toward

  const commit = useCallback(
    (next: boolean) => {
      if (next === openRef.current) return;
      openRef.current = next;
      if (open === undefined) setInner(next);
      onChange?.(next);
    },
    [open, onChange],
  );
  const settled = useCallback((end: number) => commit(end === 1), [commit]);

  const animateTo = useCallback(
    (end: number, flickVelocity?: number) => {
      targetRef.current = end;
      cancelAnimation(progress);
      const done = (fin?: boolean) => {
        "worklet";
        if (fin) runOnJS(settled)(end);
      };
      if (flickVelocity !== undefined) {
        progress.value = withSpring(
          end,
          { velocity: flickVelocity / travel, damping: 26, stiffness: 150, mass: 1, overshootClamping: true },
          done,
        );
      } else {
        const dist = Math.abs(end - progress.value);
        progress.value = withTiming(end, { duration: 240 + 560 * dist, easing: Easing.inOut(Easing.cubic) }, done);
      }
    },
    [progress, settled, travel],
  );

  // Follow controlled / external open changes.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      progress.value = isOpen ? 1 : 0;
      return;
    }
    const end = isOpen ? 1 : 0;
    if (targetRef.current === end) return;
    byUser.value = false;
    animateTo(end);
  }, [isOpen, progress, animateTo, byUser]);

  // Finger smoothing (slight resistance) + pendulum for the pull tab.
  useFrameCallback((f) => {
    const dt = Math.min(Math.max((f.timeSincePreviousFrame ?? 16) / 1000, 0.004), 0.05);
    if (dragging.value === 1) {
      const t = fingerT.value;
      const dp = Math.min(Math.max(t, 0), 1);
      const ex = t > 1 ? (t - 1) * travel : t < 0 ? t * travel : 0;
      const dOver = OVERPULL * Math.tanh(ex / 16);
      const k = 1 - Math.exp(-dt * 30);
      progress.value += (dp - progress.value) * k;
      over.value += (dOver - over.value) * k;
    }
    const end = progress.value >= 0.995 ? 1 : progress.value <= 0.005 ? 0 : -1;
    const notch = Math.floor((progress.value * travel) / PITCH);
    const arrived = end !== atEnd.value && end !== -1;
    if (byUser.value) {
      if (arrived) runOnJS(endStop)("medium");
      else if (end === -1 && notch !== tooth.value) runOnJS(buzz)("tick");
    }
    atEnd.value = end;
    tooth.value = notch;
    const x = PAD + progress.value * travel + over.value;
    const ks = 1 - Math.exp(-dt * 45);
    const nx = hx.value + (x - hx.value) * ks;
    const v = (nx - hx.value) / dt;
    const a = Math.max(-9000, Math.min(9000, (v - hv.value) / dt));
    hx.value = nx;
    hv.value = v;
    vel.value = v;

    const th = theta.value;
    const held = dragging.value === 1;
    let acc = -(2300 / TAB_L) * Math.sin(th) - 9.5 * omega.value - ((a / TAB_L) * Math.cos(th)) * 0.9;
    if (held) acc += 42 * (0.42 * Math.tanh(v / 500) - th);
    const w = omega.value + acc * dt;
    let nt = th + w * dt;
    let nw = w;
    if (nt > 1.25) {
      nt = 1.25; // tab meets the slider body: soft stop
      nw = -Math.abs(w) * 0.25;
    } else if (nt < -1.25) {
      nt = -1.25;
      nw = Math.abs(w) * 0.25;
    }
    if (Math.abs(nt) < 0.0005 && Math.abs(nw) < 0.004 && !held) {
      nt = 0;
      nw = 0;
    }
    if (nt !== theta.value) theta.value = nt;
    if (nw !== omega.value) omega.value = nw;
  });

  const onStart = (e: GestureResponderEvent) => {
    const px = pageXOf(e);
    cancelAnimation(progress);
    cancelAnimation(over);
    targetRef.current = null;
    startOffset.current = px - progress.value * travel;
    moved.current = 0;
    startX.current = px;
    last.current = { x: px, t: Date.now(), v: 0 };
    fingerT.value = progress.value;
    tooth.value = Math.floor((progress.value * travel) / PITCH);
    byUser.value = true;
    dragging.value = 1;
  };
  const onMove = (e: GestureResponderEvent) => {
    const px = pageXOf(e);
    fingerT.value = (px - startOffset.current) / travel;
    moved.current = Math.max(moved.current, Math.abs(px - startX.current));
    const now = Date.now();
    const dt = now - last.current.t;
    if (dt > 0) {
      const inst = ((px - last.current.x) / dt) * 1000;
      last.current = { x: px, t: now, v: last.current.v * 0.5 + inst * 0.5 };
    }
  };
  const onEnd = () => {
    dragging.value = 0;
    over.value = withSpring(0, { damping: 16, stiffness: 260, mass: 0.6, overshootClamping: true });
    const p = progress.value;
    if (moved.current < 5) {
      animateTo(p > 0.5 ? 0 : 1); // a tap on the pull
      return;
    }
    const v = Date.now() - last.current.t > 90 ? 0 : last.current.v; // paused before release: no flick
    if (Math.abs(v) > FLICK) {
      animateTo(v > 0 ? 1 : 0, v);
      return;
    }
    // Stopped midway: stays right where it is. Only report when it sits at an end.
    if (p >= 0.995) {
      targetRef.current = 1;
      commit(true);
    } else if (p <= 0.005) {
      targetRef.current = 0;
      commit(false);
    }
  };

  const cx = useDerivedValue(() => PAD + progress.value * travel + over.value, [travel]);

  /* Each derived value rebuilds one Skia path from the slider position. */
  const fabTop = useDerivedValue(() => bandPath(width, height, cx.value, maxHalf, ramp, -1, 0, 0, 1, 1), [width, height, maxHalf, ramp]);
  const fabBot = useDerivedValue(() => bandPath(width, height, cx.value, maxHalf, ramp, 1, 0, 0, 1, 1), [width, height, maxHalf, ramp]);
  const ringTop = useDerivedValue(() => bandPath(width, height, cx.value, maxHalf, ramp, -1, 1, 0, 2, -0.75), [width, height, maxHalf, ramp]);
  const ringBot = useDerivedValue(() => bandPath(width, height, cx.value, maxHalf, ramp, 1, 1, 0, 2, -0.75), [width, height, maxHalf, ramp]);
  const stitchTop = useDerivedValue(() => linePath(width, height, cx.value, maxHalf, ramp, -1, 3), [width, height, maxHalf, ramp]);
  const stitchBot = useDerivedValue(() => linePath(width, height, cx.value, maxHalf, ramp, 1, 3), [width, height, maxHalf, ramp]);
  const edgeTop = useDerivedValue(() => linePath(width, height, cx.value, maxHalf, ramp, -1, 1), [width, height, maxHalf, ramp]);
  const edgeBot = useDerivedValue(() => linePath(width, height, cx.value, maxHalf, ramp, 1, 1), [width, height, maxHalf, ramp]);
  const teeth = useDerivedValue(() => teethPath(width, height, cx.value, maxHalf, ramp, 0), [width, height, maxHalf, ramp]);
  const teethHi = useDerivedValue(() => teethPath(width, height, cx.value, maxHalf, ramp, 1), [width, height, maxHalf, ramp]);
  const teethLo = useDerivedValue(() => teethPath(width, height, cx.value, maxHalf, ramp, 2), [width, height, maxHalf, ramp]);

  const sliderT = useDerivedValue(() => {
    // faint ratchet: the slider ticks over each tooth while it moves
    const tick = 0.8 * Math.sin((cx.value / PITCH) * Math.PI * 2) * Math.min(1, Math.abs(vel.value) / 140);
    return [{ translateX: cx.value }, { translateY: yc + tick }, { scale: SK }];
  }, [yc]);
  const tabT = useDerivedValue(() => [{ translateX: -3 }, { translateY: 6 }, { rotate: theta.value }]);

  const hitStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * travel + over.value }],
  }), [travel]);

  const fabricHi = shade(color, 0.1);
  const fabricLo = shade(color, -0.22);
  const metal = [shade(teethColor, 0.55), teethColor, shade(teethColor, -0.38), shade(teethColor, -0.12)];
  const enamel = [shade(pullColor, -0.28), shade(pullColor, 0.22), pullColor, shade(pullColor, -0.3)];

  return (
    <View
      style={[styles.box, { height, backgroundColor: contentColor }, style]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      <View style={styles.content} pointerEvents="box-none">
        {children ?? <Text style={styles.defaultText}>Surprise inside</Text>}
      </View>

      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* fabric tapes */}
        <Path path={fabTop}>
          <LinearGradient start={vec(0, 0)} end={vec(0, yc)} colors={[fabricLo, fabricHi]} />
        </Path>
        <Path path={fabBot}>
          <LinearGradient start={vec(0, height)} end={vec(0, yc)} colors={[fabricLo, fabricHi]} />
        </Path>
        {/* dark seam between the tapes, behind the teeth */}
        <Path path={ringTop} color="#141416" />
        <Path path={ringBot} color="#141416" />
        {/* tape edges + stitching */}
        <Path path={edgeTop} style="stroke" strokeWidth={1.4} color="rgba(0,0,0,0.45)" />
        <Path path={edgeBot} style="stroke" strokeWidth={1.4} color="rgba(0,0,0,0.45)" />
        <Path path={stitchTop} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.38)">
          <DashPathEffect intervals={[5, 4]} />
        </Path>
        <Path path={stitchBot} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.38)">
          <DashPathEffect intervals={[5, 4]} />
        </Path>
        {/* teeth */}
        <Path path={teeth} color={teethColor} />
        <Path path={teethHi} color="rgba(255,255,255,0.75)" />
        <Path path={teethLo} color="rgba(0,0,0,0.32)" />

        {/* slider */}
        <Group transform={sliderT}>
          <Path path={BODY} color="rgba(0,0,0,0.45)" transform={[{ translateX: 2 }, { translateY: 5 }]}>
            <BlurMask blur={4} style="normal" />
          </Path>
          {/* pull tab hangs from a hinge, tucked behind the body */}
          <Group transform={tabT}>
            <Path path={TAB} color="rgba(0,0,0,0.35)" transform={[{ translateX: 1.5 }, { translateY: 3 }]}>
              <BlurMask blur={3} style="normal" />
            </Path>
            <Path path={TAB}>
              <LinearGradient start={vec(-7, 0)} end={vec(7, 0)} colors={enamel} />
            </Path>
            <Path path={TAB_RIM} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.55)" />
            <Path path={TAB_HOLE} color="rgba(0,0,0,0.55)" />
            <Path path={TAB} style="stroke" strokeWidth={0.8} color="rgba(0,0,0,0.35)" />
          </Group>
          <Path path={BODY}>
            <LinearGradient start={vec(0, -19)} end={vec(0, 19)} colors={metal} positions={[0, 0.35, 0.8, 1]} />
          </Path>
          <Path path={BODY} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.4)" />
          <Path path={RIM} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.8)" />
          <Path path={PLATE}>
            <LinearGradient start={vec(0, -11)} end={vec(0, 11)} colors={[shade(teethColor, -0.3), shade(teethColor, 0.35), shade(teethColor, -0.1)]} />
          </Path>
          <Path path={PLATE} style="stroke" strokeWidth={0.8} color="rgba(0,0,0,0.35)" />
          <Path path={SLOT} style="stroke" strokeWidth={2.4} color="rgba(0,0,0,0.5)" strokeCap="round" />
          {/* hinge pin */}
          <Circle cx={-3} cy={6} r={3.4} color={shade(teethColor, -0.45)} />
          <Circle cx={-3} cy={5.6} r={1.8} color={shade(teethColor, 0.6)} />
        </Group>
      </Canvas>

      <Animated.View
        style={[
          styles.hit,
          { left: PAD - HIT_W / 2, top: yc - 34, width: HIT_W, height: TAB_L + 70 },
          hitStyle,
        ]}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
        accessible
        accessibilityRole="switch"
        accessibilityLabel="Zipper"
        accessibilityState={{ checked: isOpen }}
        onAccessibilityTap={() => {
          byUser.value = true;
          animateTo(isOpen ? 0 : 1);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: "stretch", minWidth: 240, borderRadius: 22, overflow: "hidden" },
  content: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center", padding: 18 },
  defaultText: { color: "#e0e7ff", fontSize: 18, fontWeight: "700" },
  hit: { position: "absolute" },
});
