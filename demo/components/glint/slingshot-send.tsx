import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, DashPathEffect, Group, LinearGradient, Path, Skia, vec } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * SlingshotSend — a card sits in a wooden slingshot. Drag it back (down) and
 * the two rubber bands stretch and thin out while a dotted arc previews where
 * it will go. Let go and the card is flung along that arc, spinning and
 * shrinking into the distance, the bands snap with a short damped twang, and a
 * fresh card drops into the sling. Pull too gently and it just springs back.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type SlingshotSendProps = {
  /** Card title. Alias of children when no custom content is given. */
  label?: string;
  subtitle?: string;
  /** Accent colour of the card and the rubber bands. */
  accent?: string;
  /** Custom card content. Replaces label/subtitle. */
  children?: ReactNode;
  /** Launch strength multiplier. */
  power?: number;
  /** Width of the whole slingshot area in px. */
  width?: number;
  /** Fires the moment the card is released into the air. */
  onSend?: () => void;
  /** Haptic feedback when the card is launched. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const H = 500;
const CW = 150;
const CH = 92;
const R0Y = 204; // card centre at rest
const TIP_Y = 112;
const TIP_DX = 122;
const JUNC_Y = 345;
const BASE_Y = 482;
const MAX_PULL = 140;
const MIN_FIRE = 26;
const REST_LEN = 34; // un-stretched band length
const PW = 172; // pouch width
const EAR_Y = -36; // pouch ear height relative to the pouch centre
const TS = 110; // ms the bands take to whip the card back to the sling
const TF = 1300; // ms of flight
const G = 2000; // px/s^2
const K = 9; // launch speed = pull * K * power
const PX = 40;
const PT = 240;
const PB = 16;

type RGB = [number, number, number];

function parse(hex: string): RGB {
  const h = hex.replace("#", "");
  const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const n = parseInt(f, 16);
  if (Number.isNaN(n)) return [245, 158, 11];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(c: RGB, w: number, a = 1): string {
  const t = w >= 0 ? 255 : 0;
  const k = Math.abs(w);
  return `rgba(${Math.round(c[0] + (t - c[0]) * k)},${Math.round(c[1] + (t - c[1]) * k)},${Math.round(c[2] + (t - c[2]) * k)},${a})`;
}
const clamp01 = (v: number) => {
  "worklet";
  return v < 0 ? 0 : v > 1 ? 1 : v;
};

type PointerLike = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };
function pagePoint(e: GestureResponderEvent) {
  const ne = e.nativeEvent as unknown as PointerLike & { touches?: PointerLike[]; changedTouches?: PointerLike[] };
  const t: PointerLike = Number.isFinite(ne.pageX) ? ne : (ne.touches?.[0] ?? ne.changedTouches?.[0] ?? ne);
  return { x: t.pageX ?? t.clientX ?? 0, y: t.pageY ?? t.clientY ?? 0 };
}
function localPoint(e: GestureResponderEvent, page: { x: number; y: number }) {
  const ne = e.nativeEvent as unknown as { locationX?: number; locationY?: number; touches?: PointerLike[] };
  if (Number.isFinite(ne.locationX) && Number.isFinite(ne.locationY)) return { x: ne.locationX as number, y: ne.locationY as number };
  const el = e.currentTarget as unknown as { getBoundingClientRect?: () => { left: number; top: number } };
  if (el && typeof el.getBoundingClientRect === "function") {
    const r = el.getBoundingClientRect();
    const t = ne.touches?.[0];
    return { x: (t?.clientX ?? page.x) - r.left, y: (t?.clientY ?? page.y) - r.top };
  }
  return page;
}

export function SlingshotSend({
  label = "Send it",
  subtitle = "Pull back, let go",
  accent = "#f59e0b",
  children,
  power = 1,
  width = 320,
  onSend,
  haptics = true,
  style,
}: SlingshotSendProps) {
  const buzz = useHaptics(haptics);
  const W = width;
  const CX = W / 2;
  const acc = parse(accent);
  const bandBase = mix(acc, 0.1);
  const bandHot = mix(acc, 0.55);

  // gesture / flight state, all shared values so the UI thread draws everything
  const ox = useSharedValue(0); // card offset from the rest pose
  const oy = useSharedValue(0);
  const flight = useSharedValue(-1); // -1 = not flying, else ms since release
  const vx = useSharedValue(0);
  const vy = useSharedValue(0);
  const spin = useSharedValue(0);
  const dropY = useSharedValue(0);
  const cardOp = useSharedValue(1);
  const grab = useSharedValue(0);

  const g = useRef({ on: false, sx: 0, sy: 0, locked: false });
  const timers = useRef<{ fire: ReturnType<typeof setTimeout> | null; lock: ReturnType<typeof setTimeout> | null }>({ fire: null, lock: null });
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;

  useEffect(() => {
    const tm = timers.current;
    return () => {
      if (tm.fire) clearTimeout(tm.fire);
      if (tm.lock) clearTimeout(tm.lock);
    };
  }, []);

  const pull = (dx: number, dy: number) => {
    // rubber: the further you drag the harder it resists, up to MAX_PULL
    const d = Math.hypot(dx, dy);
    if (d < 0.001) return { x: 0, y: 0 };
    const m = MAX_PULL * (1 - Math.exp(-d / (MAX_PULL * 0.85)));
    let x = (dx / d) * m;
    let y = (dy / d) * m;
    if (y < 0) {
      // you can't push it forward through the bands
      y = y * 0.1;
      x = x * 0.6;
    }
    return { x, y };
  };

  const onStart = (e: GestureResponderEvent) => {
    const d = g.current;
    if (d.locked || flight.value >= 0) return;
    const p = pagePoint(e);
    const l = localPoint(e, p);
    // must grab the card (with a generous margin)
    if (Math.abs(l.x - CX) > CW / 2 + 40 || Math.abs(l.y - (R0Y + oy.value)) > CH / 2 + 40) return;
    d.on = true;
    d.sx = p.x;
    d.sy = p.y;
    cancelAnimation(ox);
    cancelAnimation(oy);
    grab.value = withTiming(1, { duration: 120 });
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (!d.on) return;
    const p = pagePoint(e);
    const v = pull(p.x - d.sx, p.y - d.sy);
    ox.value = v.x;
    oy.value = v.y;
  };
  const onEnd = () => {
    const d = g.current;
    if (!d.on) return;
    d.on = false;
    grab.value = withTiming(0, { duration: 160 });
    const px = ox.value;
    const py = oy.value;
    const mag = Math.hypot(px, py);
    if (mag < MIN_FIRE) {
      const cfg = { damping: 16, stiffness: 360, mass: 0.7 };
      ox.value = withSpring(0, cfg);
      oy.value = withSpring(0, cfg);
      return;
    }
    d.locked = true;
    buzz("medium");
    vx.value = -px * K * power;
    vy.value = -py * K * power;
    spin.value = -px * K * power * 0.28 + (px >= 0 ? -1 : 1) * 140;
    flight.value = 0;
    flight.value = withTiming(TS + TF, { duration: TS + TF, easing: Easing.linear });
    onSendRef.current?.();
    const tm = timers.current;
    if (tm.fire) clearTimeout(tm.fire);
    tm.fire = setTimeout(() => {
      // a fresh card drops into the sling
      flight.value = -1;
      ox.value = 0;
      oy.value = 0;
      cardOp.value = 0;
      dropY.value = -210;
      cardOp.value = withTiming(1, { duration: 180 });
      dropY.value = withSpring(0, { damping: 12, stiffness: 150, mass: 0.8 });
      tm.lock = setTimeout(() => {
        d.locked = false;
      }, 520);
    }, TS + TF + 60);
  };

  // Card pose: following the finger, whipping back into the sling, then flying.
  const pose = useDerivedValue(() => {
    const f = flight.value;
    if (f < 0) {
      return { x: ox.value, y: oy.value + dropY.value, bx: ox.value, by: oy.value, rot: ox.value * 0.0024, sc: 1 + 0.03 * grab.value, op: cardOp.value };
    }
    if (f < TS) {
      const u = f / TS;
      const e = u * u * (0.4 + 0.6 * u);
      const x = ox.value * (1 - e);
      const y = oy.value * (1 - e);
      return { x, y, bx: x, by: y, rot: ox.value * 0.0024 * (1 - e), sc: 1, op: 1 };
    }
    const t = (f - TS) / 1000;
    const x = vx.value * t;
    const y = vy.value * t + 0.5 * G * t * t;
    const fade = 1 - clamp01((t - 0.5 * (TF / 1000)) / (0.5 * (TF / 1000)));
    return {
      x,
      y,
      bx: 0,
      by: 0,
      rot: (spin.value * t * Math.PI) / 180,
      sc: Math.max(0.2, 1 - 0.75 * (t / (TF / 1000))),
      op: fade,
    };
  });

  const cardStyle = useAnimatedStyle(() => {
    const p = pose.value;
    return {
      opacity: p.op,
      transform: [{ translateX: p.x }, { translateY: p.y }, { rotate: `${p.rot}rad` }, { scale: p.sc }],
    };
  });

  // The pouch that joins the two bands. It follows the finger, whips back to the
  // rest pose, then overshoots forward and settles (damped) after the card leaves.
  const pouch = useDerivedValue(() => {
    const f = flight.value;
    if (f < 0) return { x: ox.value, y: oy.value, rot: ox.value * 0.0024, sc: 1 + 0.03 * grab.value };
    if (f < TS) {
      const u = f / TS;
      const e = u * u * (0.4 + 0.6 * u);
      return { x: ox.value * (1 - e), y: oy.value * (1 - e), rot: ox.value * 0.0024 * (1 - e), sc: 1 };
    }
    const tw = (f - TS) / 1000;
    const k = 0.2 * Math.exp(-tw / 0.11) * Math.sin(tw * Math.PI * 2 * 8);
    return { x: -ox.value * k, y: -oy.value * k, rot: 0, sc: 1 };
  });
  const pouchT = useDerivedValue(() => {
    const p = pouch.value;
    return [{ translateX: CX + p.x }, { translateY: R0Y + p.y }, { rotate: p.rot }, { scale: p.sc }];
  });

  // The two rubber bands, from the fork tips to the pouch ears (always joined).
  const bands = useDerivedValue(() => {
    const p = pouch.value;
    const f = flight.value;
    const released = f >= TS;
    const tw = released ? f - TS : 0;
    const bl = Skia.PathBuilder.Make();
    const br = Skia.PathBuilder.Make();
    let wSum = 0;
    let tSum = 0;
    const cr = Math.cos(p.rot);
    const sr = Math.sin(p.rot);
    for (let side = -1; side <= 1; side += 2) {
      const lx = side * (PW / 2 + 1);
      const ax = CX + p.x + (lx * cr - EAR_Y * sr) * p.sc;
      const ay = R0Y + p.y + (lx * sr + EAR_Y * cr) * p.sc;
      const tx = CX + side * TIP_DX;
      const ty = TIP_Y;
      const dx = ax - tx;
      const dy = ay - ty;
      const len = Math.max(1, Math.hypot(dx, dy));
      const stretch = len / REST_LEN;
      const nx = -dy / len;
      const ny = dx / len;
      // slack bands sag a little; after the release they shiver, always ending on the pouch
      const sag = Math.max(0, 1.12 - stretch) * 38;
      const twang = released ? 9 * Math.exp(-tw / 90) * Math.cos((tw / 1000) * Math.PI * 2 * 14) * -side : 0;
      const off = sag + twang;
      const mx = (tx + ax) / 2 + nx * off;
      const my = (ty + ay) / 2 + ny * off;
      const b = side < 0 ? bl : br;
      b.moveTo(tx, ty);
      b.quadTo(mx, my, ax, ay);
      wSum += 8 / Math.sqrt(Math.max(0.85, stretch));
      tSum += clamp01((stretch - 1) / 4);
    }
    return { l: bl.build(), r: br.build(), w: wSum / 2, ten: tSum / 2 };
  });
  const bandL = useDerivedValue(() => bands.value.l);
  const bandR = useDerivedValue(() => bands.value.r);
  const bandW = useDerivedValue(() => bands.value.w);
  const bandHiW = useDerivedValue(() => Math.max(0.8, bands.value.w * 0.3));
  const hotOp = useDerivedValue(() => clamp01(bands.value.ten * 1.4));

  // Dotted preview of the flight path (same maths as the real flight).
  const dots = useDerivedValue(() => {
    const px = ox.value;
    const py = oy.value;
    const mag = Math.hypot(px, py);
    const a = Skia.PathBuilder.Make();
    const b = Skia.PathBuilder.Make();
    const c = Skia.PathBuilder.Make();
    if (flight.value < 0 && mag > 8) {
      const ux = -px * K * power;
      const uy = -py * K * power;
      const N = 18;
      for (let k = 1; k <= N; k++) {
        const t = k * 0.065;
        const x = CX + ux * t;
        const y = R0Y + uy * t + 0.5 * G * t * t;
        const rad = 3.6 * (1 - (k / (N + 4)) * 0.6);
        const bb = k <= 6 ? a : k <= 12 ? b : c;
        bb.addCircle(x, y, rad);
      }
    }
    return { a: a.build(), b: b.build(), c: c.build() };
  });
  const dotsA = useDerivedValue(() => dots.value.a);
  const dotsB = useDerivedValue(() => dots.value.b);
  const dotsC = useDerivedValue(() => dots.value.c);
  const dotsOp = useDerivedValue(() => clamp01((Math.hypot(ox.value, oy.value) - 10) / 40));

  // A short streak behind the card while it flies.
  const trail = useDerivedValue(() => {
    const f = flight.value;
    const b = Skia.PathBuilder.Make();
    if (f >= TS) {
      const T = (f - TS) / 1000;
      for (let k = 1; k <= 7; k++) {
        const t = T - k * 0.026;
        if (t < 0) break;
        const x = CX + vx.value * t;
        const y = R0Y + vy.value * t + 0.5 * G * t * t;
        b.addCircle(x, y, Math.max(1, 14 * (1 - k / 8) * Math.max(0.25, 1 - 0.75 * (T / (TF / 1000)))));
      }
    }
    return b.build();
  });
  const trailOp = useDerivedValue(() => {
    const f = flight.value;
    if (f < TS) return 0;
    const T = (f - TS) / 1000;
    return 0.22 * (1 - clamp01(T / 0.7));
  });

  const fork = useMemo(() => forkPath(CX), [CX]);
  const pouchShape = useMemo(() => pouchPaths(), []);

  return (
    <View style={[{ width: W, height: H }, style]}>
      <View
        style={StyleSheet.absoluteFill}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
      >
        <Canvas
          pointerEvents="none"
          style={{ position: "absolute", left: -PX, top: -PT, width: W + PX * 2, height: H + PT + PB }}
        >
          <Group transform={[{ translateX: PX }, { translateY: PT }]}>
            {/* the wooden fork, behind everything */}
            <Group transform={[{ translateX: 3 }, { translateY: 5 }]} opacity={0.35}>
              <Path path={fork} style="stroke" strokeWidth={22} strokeCap="round" strokeJoin="round" color="#000" />
            </Group>
            <Path path={fork} style="stroke" strokeWidth={22} strokeCap="round" strokeJoin="round" color="#2a1a10" />
            <Path path={fork} style="stroke" strokeWidth={17} strokeCap="round" strokeJoin="round">
              <LinearGradient start={vec(CX - 120, 0)} end={vec(CX + 120, 0)} colors={["#6b4423", "#a0703c", "#5a3719"]} positions={[0, 0.45, 1]} />
            </Path>
            <Group transform={[{ translateX: -3 }]}>
              <Path path={fork} style="stroke" strokeWidth={4} strokeCap="round" strokeJoin="round" color="rgba(255,220,170,0.35)" />
            </Group>
            {/* leather grip on the stem */}
            <Path path={`M ${CX} ${JUNC_Y + 44} L ${CX} ${BASE_Y - 10}`} style="stroke" strokeWidth={21} strokeCap="butt" color="#1c1917" />
            <Path path={`M ${CX - 3} ${JUNC_Y + 44} L ${CX - 3} ${BASE_Y - 10}`} style="stroke" strokeWidth={4} strokeCap="butt" color="rgba(255,255,255,0.12)" />
            {/* tip wraps the bands are tied to */}
            <Circle cx={CX - TIP_DX} cy={TIP_Y} r={9} color={bandBase} />
            <Circle cx={CX + TIP_DX} cy={TIP_Y} r={9} color={bandBase} />
            <Circle cx={CX - TIP_DX - 2} cy={TIP_Y - 2} r={3} color="rgba(255,255,255,0.4)" />
            <Circle cx={CX + TIP_DX - 2} cy={TIP_Y - 2} r={3} color="rgba(255,255,255,0.4)" />

            {/* trajectory preview */}
            <Group opacity={dotsOp}>
              <Path path={dotsA} color="#fafafa" opacity={0.85} />
              <Path path={dotsB} color="#fafafa" opacity={0.5} />
              <Path path={dotsC} color="#fafafa" opacity={0.22} />
            </Group>

            <Path path={trail} color="#ffffff" opacity={trailOp} />

            {/* rubber bands */}
            <Path path={bandL} style="stroke" strokeWidth={bandW} strokeCap="round" color={bandBase} />
            <Path path={bandR} style="stroke" strokeWidth={bandW} strokeCap="round" color={bandBase} />
            <Group opacity={hotOp}>
              <Path path={bandL} style="stroke" strokeWidth={bandW} strokeCap="round" color={bandHot} />
              <Path path={bandR} style="stroke" strokeWidth={bandW} strokeCap="round" color={bandHot} />
              <Path path={bandL} style="stroke" strokeWidth={bandHiW} strokeCap="round" color="rgba(255,255,255,0.6)" />
              <Path path={bandR} style="stroke" strokeWidth={bandHiW} strokeCap="round" color="rgba(255,255,255,0.6)" />
            </Group>

            {/* the sling pouch joins the bands; the card sits in it */}
            <Group transform={pouchT}>
              <Group transform={[{ translateX: 2 }, { translateY: 5 }]} opacity={0.35}>
                <Path path={pouchShape.body} color="#000" />
              </Group>
              <Path path={pouchShape.body}>
                <LinearGradient start={vec(-60, -36)} end={vec(60, 64)} colors={["#8a5a35", "#5e3a20", "#3a2112"]} positions={[0, 0.55, 1]} />
              </Path>
              <Path path={pouchShape.body} style="stroke" strokeWidth={1.5} color="#24140a" />
              <Path path={pouchShape.inner} color="rgba(0,0,0,0.22)" />
              <Path path={pouchShape.stitch} style="stroke" strokeWidth={1.4} strokeCap="round" color="rgba(255,226,180,0.6)">
                <DashPathEffect intervals={[4, 3]} />
              </Path>
              <Path path={pouchShape.sheen} style="stroke" strokeWidth={3} strokeCap="round" color="rgba(255,255,255,0.22)" />
              <Circle cx={-PW / 2 - 1} cy={EAR_Y} r={7.5} color="#24140a" />
              <Circle cx={PW / 2 + 1} cy={EAR_Y} r={7.5} color="#24140a" />
              <Circle cx={-PW / 2 - 1} cy={EAR_Y} r={5} color={bandBase} />
              <Circle cx={PW / 2 + 1} cy={EAR_Y} r={5} color={bandBase} />
              <Circle cx={-PW / 2 - 2.5} cy={EAR_Y - 1.5} r={1.8} color="rgba(255,255,255,0.5)" />
              <Circle cx={PW / 2 - 0.5} cy={EAR_Y - 1.5} r={1.8} color="rgba(255,255,255,0.5)" />
            </Group>
          </Group>
        </Canvas>

        <Animated.View
          pointerEvents="none"
          style={[
            styles.card,
            { left: CX - CW / 2, top: R0Y - CH / 2, width: CW, height: CH, borderColor: mix(acc, 0, 0.9) },
            cardStyle,
          ]}
        >
          {children ?? (
            <>
              <View style={[styles.bar, { backgroundColor: accent }]} />
              <View style={styles.row}>
                <View style={[styles.icon, { backgroundColor: accent }]}>
                  <View style={styles.arrow} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title} numberOfLines={1}>
                    {label}
                  </Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {subtitle}
                  </Text>
                </View>
              </View>
            </>
          )}
        </Animated.View>
      </View>
    </View>
  );
}

function pouchPaths() {
  const h = PW / 2;
  const body = Skia.PathBuilder.Make();
  body.moveTo(-h, EAR_Y);
  body.quadTo(0, -20, h, EAR_Y);
  body.lineTo(h, 28);
  body.cubicTo(h, 50, h - 17, 63, h - 42, 63);
  body.lineTo(-h + 42, 63);
  body.cubicTo(-h + 17, 63, -h, 50, -h, 28);
  body.close();
  const inner = Skia.PathBuilder.Make();
  const st = Skia.PathBuilder.Make();
  const i = h - 8;
  for (const b of [inner, st]) {
    b.moveTo(-i, EAR_Y + 9);
    b.quadTo(0, -12, i, EAR_Y + 9);
    b.lineTo(i, 28);
    b.cubicTo(i, 45, i - 14, 55, i - 36, 55);
    b.lineTo(-i + 36, 55);
    b.cubicTo(-i + 14, 55, -i, 45, -i, 28);
    b.close();
  }
  const sheen = Skia.PathBuilder.Make();
  sheen.moveTo(-h + 5, 20);
  sheen.cubicTo(-h + 5, 44, -h + 18, 56, -h + 40, 58);
  return { body: body.build(), inner: inner.build(), stitch: st.build(), sheen: sheen.build() };
}

function forkPath(cx: number) {
  const b = Skia.PathBuilder.Make();
  b.moveTo(cx - TIP_DX, TIP_Y);
  b.cubicTo(cx - TIP_DX - 10, 240, cx - 70, 300, cx, JUNC_Y);
  b.moveTo(cx + TIP_DX, TIP_Y);
  b.cubicTo(cx + TIP_DX + 10, 240, cx + 70, 300, cx, JUNC_Y);
  b.moveTo(cx, JUNC_Y);
  b.lineTo(cx, BASE_Y);
  return b.build();
}

const styles = StyleSheet.create({
  card: {
    position: "absolute",
    borderRadius: 18,
    borderWidth: 1.5,
    backgroundColor: "#1c1917",
    overflow: "hidden",
    justifyContent: "center",
    paddingHorizontal: 12,
    boxShadow: "0px 10px 22px rgba(0,0,0,0.45)",
  },
  bar: { position: "absolute", left: 0, right: 0, top: 0, height: 5 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 4 },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  arrow: {
    width: 0,
    height: 0,
    borderLeftWidth: 8,
    borderRightWidth: 8,
    borderBottomWidth: 14,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderBottomColor: "#1c1917",
    transform: [{ rotate: "35deg" }],
    marginLeft: 2,
  },
  title: { color: "#fafafa", fontSize: 17, fontWeight: "800", letterSpacing: -0.3 },
  sub: { color: "#a8a29e", fontSize: 12, marginTop: 2 },
});
