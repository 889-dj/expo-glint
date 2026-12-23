import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Canvas,
  Circle,
  Group,
  Path,
  RadialGradient,
  Skia,
  useClock,
  vec,
  type Transforms3d,
} from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * Balloon — hold to inflate a glossy balloon on a curved string. It grows with
 * squash-and-stretch puffs, and as it nears its limit the skin thins, lightens
 * and starts to creak and shiver. Let go early and it floats and bobs on its
 * string at that size (tap to deflate, tap again to re-inflate). Hold past the
 * limit and it POPS: rubber shreds, a shock ring and confetti, then a fresh
 * balloon appears after a moment.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type BalloonProps = {
  /** Balloon colour. */
  color?: string;
  /** Body width in px at the moment it pops. */
  maxSize?: number;
  /** Body width in px when it is limp and empty. */
  minSize?: number;
  /** Fires when it pops. */
  onPop?: () => void;
  /** Fires when you let go, with how full it is (0..1). */
  onInflate?: (level: number) => void;
  /** ms before a new balloon appears after a pop. */
  resetDelay?: number;
  /** Throw confetti with the pop. */
  confetti?: boolean;
  /** Small caption shown until you first inflate. Pass null to hide. */
  hint?: ReactNode;
  /** Haptic feedback when the balloon pops. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

type RGB = [number, number, number];

function parse(hex: string): RGB {
  const h = hex.replace("#", "");
  const f = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const n = parseInt(f, 16);
  if (Number.isNaN(n)) return [239, 68, 68];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixc(c: RGB, w: number, a: number): string {
  "worklet";
  const t = w >= 0 ? 255 : 0;
  const k = Math.abs(w);
  return `rgba(${Math.round(c[0] + (t - c[0]) * k)},${Math.round(c[1] + (t - c[1]) * k)},${Math.round(c[2] + (t - c[2]) * k)},${a})`;
}

function rng(seed: number) {
  let s = (seed * 9301 + 49297) % 233280;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

const clamp01 = (v: number) => {
  "worklet";
  return v < 0 ? 0 : v > 1 ? 1 : v;
};
const smooth = (a: number, b: number, v: number) => {
  "worklet";
  const x = clamp01((v - a) / (b - a));
  return x * x * (3 - 2 * x);
};

const INFLATE_MS = 3600; // empty -> limit when you hold the whole way
const HOLD_DELAY = 150; // shorter than this is a tap
const SHARDS = 16;
const CONFETTI = 24;
const CONFETTI_COLORS = ["#fde047", "#38bdf8", "#f472b6"];

// A balloon body in unit space: width 1, apex (the neck) at 0,0, growing up.
function bodyPath() {
  const a = 0.5;
  const h = 1.14;
  const b = Skia.PathBuilder.Make();
  b.moveTo(0, 0);
  b.cubicTo(-a * 0.16, -h * 0.07, -a * 1.0, -h * 0.28, -a, -h * 0.56);
  b.cubicTo(-a, -h * 0.87, -a * 0.56, -h, 0, -h);
  b.cubicTo(a * 0.56, -h, a, -h * 0.87, a, -h * 0.56);
  b.cubicTo(a, -h * 0.28, a * 0.16, -h * 0.07, 0, 0);
  b.close();
  return b.build();
}

// Faint creases around the neck while the rubber is still slack.
function neckPath() {
  const b = Skia.PathBuilder.Make();
  for (let k = -3; k <= 3; k++) {
    const x1 = k * 0.028;
    const x2 = k * 0.075;
    b.moveTo(x1, -0.035);
    b.quadTo(x1 * 1.6, -0.08, x2, -0.14 - Math.abs(k) * 0.012);
  }
  return b.build();
}

// Stress sheen: bright streaks along the sides that only show when it is tight.
function stressPath() {
  const b = Skia.PathBuilder.Make();
  b.moveTo(-0.4, -0.33);
  b.quadTo(-0.47, -0.5, -0.45, -0.68);
  b.moveTo(-0.36, -0.28);
  b.quadTo(-0.42, -0.34, -0.43, -0.4);
  b.moveTo(0.4, -0.33);
  b.quadTo(0.47, -0.5, 0.45, -0.68);
  b.moveTo(0.34, -0.9);
  b.quadTo(0.28, -1.0, 0.18, -1.04);
  return b.build();
}

export function Balloon({
  color = "#ef4444",
  maxSize = 150,
  minSize = 34,
  onPop,
  onInflate,
  resetDelay = 1600,
  confetti = true,
  hint = "Hold to inflate",
  haptics = true,
  style,
}: BalloonProps) {
  const buzz = useHaptics(haptics);
  const lo = Math.max(16, Math.min(minSize, maxSize - 20));
  const hi = Math.max(maxSize, lo + 20);
  const Ls = Math.round(hi * 0.66);
  const W = Math.round(hi * 1.6);
  const H = Math.round(Ls + hi * 1.3 + 56);
  const AX = W / 2;
  const AY = H - 34;

  const c = useMemo(() => parse(color), [color]);
  const body = useMemo(() => bodyPath(), []);
  const neck = useMemo(() => neckPath(), []);
  const stress = useMemo(() => stressPath(), []);
  const empty = useMemo(() => Skia.PathBuilder.Make().build(), []);
  const shards = useMemo(() => {
    const rnd = rng(77);
    return Array.from({ length: SHARDS }, (_, k) => ({
      a: (k / SHARDS) * Math.PI * 2 + (rnd() - 0.5) * 0.35,
      v: 170 + rnd() * 260,
      s: 0.05 + rnd() * 0.06,
      spin: (rnd() - 0.5) * 16,
      ph: rnd() * 6,
      sh: rnd(),
    }));
  }, []);
  const bits = useMemo(() => {
    const rnd = rng(5);
    return Array.from({ length: CONFETTI * 3 }, (_, k) => ({
      a: rnd() * Math.PI * 2,
      v: 160 + rnd() * 380,
      w: 3 + rnd() * 4,
      spin: (rnd() - 0.5) * 22,
      ph: rnd() * 6,
      grp: k % 3,
    }));
  }, []);

  const clock = useClock();
  const size = useSharedValue(lo);
  const holdAmt = useSharedValue(0);
  const jelly = useSharedValue(0);
  const flutter = useSharedValue(0);
  const swing = useSharedValue(0);
  const floatAmt = useSharedValue(1);
  const appear = useSharedValue(1);
  const popT = useSharedValue(-1);
  const popO = useSharedValue({ x: AX, y: AY - Ls - hi * 0.5, w: hi });
  const touched = useSharedValue(0);

  const timers = useRef<{ hold: ReturnType<typeof setTimeout> | null; pop: ReturnType<typeof setTimeout> | null; reset: ReturnType<typeof setTimeout> | null }>({
    hold: null,
    pop: null,
    reset: null,
  });
  const g = useRef({ mode: "idle" as "idle" | "inflating" | "popped", t0: 0, sx: 0, sy: 0, moved: 0, started: false, prev: 0 });
  const cb = useRef({ onPop, onInflate });
  cb.current = { onPop, onInflate };

  useEffect(() => {
    const tm = timers.current;
    return () => {
      if (tm.hold) clearTimeout(tm.hold);
      if (tm.pop) clearTimeout(tm.pop);
      if (tm.reset) clearTimeout(tm.reset);
    };
  }, []);

  // Where the neck is: swings on the string from a fixed hand at the bottom.
  const geo = useDerivedValue(() => {
    const now = clock.value / 1000;
    const s = size.value;
    const s01 = clamp01((s - lo) / (hi - lo));
    const lift = floatAmt.value * (0.4 + 0.6 * s01);
    const breeze = (0.045 * Math.sin(now * 0.9) + 0.025 * Math.sin(now * 1.7 + 1)) * lift;
    const th = swing.value + breeze;
    const bob = Math.sin(now * 1.5) * 3 * lift;
    const L = Ls * (0.8 + 0.2 * lift) + bob;
    return { kx: AX + Math.sin(th) * L, ky: AY - Math.cos(th) * L, th, s, s01, lift, now };
  });

  const bodyT = useDerivedValue<Transforms3d>(() => {
    const q = geo.value;
    const hold = holdAmt.value;
    const tens = q.s01;
    const ph = q.now * Math.PI * 2 * 1.9;
    // puffs: it stretches tall then settles, volume roughly kept
    const puff = hold * (0.03 + 0.02 * tens) * Math.sin(ph);
    const amp = Math.pow(smooth(0.72, 1, tens), 2) * hold;
    const shiver = amp * (0.016 * Math.sin(q.now * 52) + 0.009 * Math.sin(q.now * 83 + 2));
    const fl = flutter.value * 0.07 * Math.sin(q.now * 58);
    const jy = jelly.value;
    const syB = puff + jy + fl + shiver;
    const sxB = -(puff + jy + fl) * 0.6 - shiver * 0.8;
    const k = q.s * Math.max(0, appear.value);
    return [
      { translateX: q.kx },
      { translateY: q.ky },
      { rotate: q.th },
      { scaleX: k * (1 + sxB) },
      { scaleY: k * (1 + syB) },
    ];
  });

  const bodyOp = useDerivedValue(() => (popT.value >= 0 ? 0 : 1));

  // The skin gets thinner (lighter, more see-through) as it fills.
  const skin = useDerivedValue(() => {
    const thin = smooth(0.5, 1, geo.value.s01);
    return [
      mixc(c, 0.58 + 0.25 * thin, 1 - 0.1 * thin),
      mixc(c, 0.1 + 0.3 * thin, 1 - 0.2 * thin),
      mixc(c, -(0.34 - 0.22 * thin), 1 - 0.16 * thin),
    ];
  });
  const glowOp = useDerivedValue(() => smooth(0.45, 1, geo.value.s01) * 0.32);
  const hlT = useDerivedValue<Transforms3d>(() => {
    const thin = smooth(0.5, 1, geo.value.s01);
    return [{ translateX: -0.2 }, { translateY: -0.8 }, { rotate: -0.5 }, { scaleY: 0.55 }, { scale: 1 + 0.4 * thin }];
  });
  const stressOp = useDerivedValue(() => smooth(0.55, 1, geo.value.s01) * 0.6 * (0.7 + 0.3 * Math.sin(geo.value.now * 9)));
  const neckOp = useDerivedValue(() => (1 - smooth(0.1, 0.55, geo.value.s01)) * 0.5);

  const knotT = useDerivedValue<Transforms3d>(() => {
    const q = geo.value;
    const k = (0.8 + 0.4 * q.s01) * Math.max(0.3, appear.value);
    return [{ translateX: q.kx }, { translateY: q.ky }, { rotate: q.th }, { scale: k }];
  });
  const scrapOp = useDerivedValue(() => (popT.value >= 0 ? 1 : 0));

  const stringPath = useDerivedValue(() => {
    const q = geo.value;
    const dx = AX - q.kx;
    const dy = AY - q.ky;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    const slack = 1 - q.lift;
    const sag = slack * 20 + q.lift * 2.5 * Math.sin(q.now * 2.2);
    const curl = Math.sin(q.now * 1.3) * 3.5 * q.lift + slack * Math.sin(q.now * 2.6) * 3;
    const b = Skia.PathBuilder.Make();
    b.moveTo(q.kx, q.ky + 3);
    b.cubicTo(
      q.kx + dx * 0.33 + nx * (sag + curl),
      q.ky + dy * 0.33 + ny * (sag + curl),
      q.kx + dx * 0.66 - nx * (sag * 0.7 - curl),
      q.ky + dy * 0.66 - ny * (sag * 0.7 - curl),
      AX,
      AY,
    );
    return b.build();
  });

  // ---- pop ----
  const age = useDerivedValue(() => (popT.value < 0 ? -1 : Math.max(0, clock.value - popT.value)));

  const popX = useDerivedValue(() => popO.value.x);
  const popY = useDerivedValue(() => popO.value.y);
  const popC = useDerivedValue(() => vec(popO.value.x, popO.value.y));
  const flashOp = useDerivedValue(() => {
    const a = age.value;
    return a < 0 || a > 180 ? 0 : 0.85 * (1 - a / 180);
  });
  const flashR = useDerivedValue(() => popO.value.w * (0.45 + 0.5 * clamp01(age.value / 180)));
  const ring1 = useDerivedValue(() => popO.value.w * (0.3 + 0.95 * (1 - Math.pow(1 - clamp01(age.value / 420), 3))));
  const ring1W = useDerivedValue(() => 5 * (1 - clamp01(age.value / 420)) + 0.4);
  const ring1Op = useDerivedValue(() => {
    const a = age.value;
    return a < 0 || a > 420 ? 0 : 0.75 * (1 - a / 420);
  });
  const ring2 = useDerivedValue(() => popO.value.w * (0.2 + 1.4 * (1 - Math.pow(1 - clamp01((age.value - 70) / 520), 3))));
  const ring2Op = useDerivedValue(() => {
    const a = age.value - 70;
    return a < 0 || a > 520 ? 0 : 0.4 * (1 - a / 520);
  });

  const shardPaths = useDerivedValue(() => {
    const a = age.value;
    if (a < 0 || a > 1400) return { p0: empty, p1: empty };
    const t = a / 1000;
    const o = popO.value;
    const kdrag = 1.5;
    const ed = 1 - Math.exp(-kdrag * t);
    const grav = 900 * (t / kdrag - ed / (kdrag * kdrag));
    const sc = o.w / 150;
    const b0 = Skia.PathBuilder.Make();
    const b1 = Skia.PathBuilder.Make();
    for (let k = 0; k < SHARDS; k++) {
      const s = shards[k];
      const x0 = o.x + Math.cos(s.a) * o.w * 0.42;
      const y0 = o.y + Math.sin(s.a) * o.w * 0.48;
      const x = x0 + (Math.cos(s.a) * s.v * sc * ed) / kdrag;
      const y = y0 + (Math.sin(s.a) * s.v * sc * ed) / kdrag + grav * sc;
      const rot = s.ph + s.spin * t;
      const cr = Math.cos(rot);
      const sr = Math.sin(rot);
      const sz = o.w * s.s;
      const flip = Math.cos(t * 9 + s.ph); // tumbling: squashes as it turns edge-on
      // a jagged little rubber scrap
      const px = [0, sz * 0.9, sz * 0.25, -sz * 0.7];
      const py = [-sz, sz * 0.2, sz * 0.8, sz * 0.1];
      const bb = k % 2 === 0 ? b0 : b1;
      for (let m = 0; m < 4; m++) {
        const lx = px[m] * flip;
        const ly = py[m];
        const wx = x + lx * cr - ly * sr;
        const wy = y + lx * sr + ly * cr;
        if (m === 0) bb.moveTo(wx, wy);
        else bb.lineTo(wx, wy);
      }
      bb.close();
    }
    return { p0: b0.build(), p1: b1.build() };
  });
  const shardP0 = useDerivedValue(() => shardPaths.value.p0);
  const shardP1 = useDerivedValue(() => shardPaths.value.p1);
  const shardOp = useDerivedValue(() => {
    const a = age.value;
    return a < 0 ? 0 : 1 - clamp01((a - 800) / 600);
  });

  const confettiPaths = useDerivedValue(() => {
    const a = age.value;
    if (!confetti || a < 0 || a > 2200) return { p0: empty, p1: empty, p2: empty };
    const t = a / 1000;
    const o = popO.value;
    const kdrag = 1.3;
    const ed = 1 - Math.exp(-kdrag * t);
    const grav = 620 * (t / kdrag - ed / (kdrag * kdrag));
    const bs = [Skia.PathBuilder.Make(), Skia.PathBuilder.Make(), Skia.PathBuilder.Make()];
    for (let k = 0; k < bits.length; k++) {
      const s = bits[k];
      const x = o.x + (Math.cos(s.a) * s.v * ed) / kdrag + Math.sin(t * 5 + s.ph) * 6 * t;
      const y = o.y + (Math.sin(s.a) * s.v * ed) / kdrag + grav;
      const rot = s.ph + s.spin * t;
      const cr = Math.cos(rot);
      const sr = Math.sin(rot);
      const w = s.w * (0.35 + 0.65 * Math.abs(Math.cos(t * 7 + s.ph)));
      const h = s.w * 0.55;
      const bb = bs[s.grp];
      bb.moveTo(x + -w * cr + h * sr, y + -w * sr - h * cr);
      bb.lineTo(x + w * cr + h * sr, y + w * sr - h * cr);
      bb.lineTo(x + w * cr - h * sr, y + w * sr + h * cr);
      bb.lineTo(x + -w * cr - h * sr, y + -w * sr + h * cr);
      bb.close();
    }
    return { p0: bs[0].build(), p1: bs[1].build(), p2: bs[2].build() };
  });
  const conP0 = useDerivedValue(() => confettiPaths.value.p0);
  const conP1 = useDerivedValue(() => confettiPaths.value.p1);
  const conP2 = useDerivedValue(() => confettiPaths.value.p2);
  const conOp = useDerivedValue(() => {
    const a = age.value;
    return a < 0 ? 0 : 1 - clamp01((a - 1500) / 700);
  });

  const hintStyle = useAnimatedStyle(() => ({
    opacity: touched.value ? 0 : 0.85,
  }));

  // ---- behaviour (JS side only writes shared values) ----
  const doPop = () => {
    const d = g.current;
    if (d.mode === "popped") return;
    d.mode = "popped";
    const tm = timers.current;
    if (tm.hold) clearTimeout(tm.hold);
    if (tm.pop) clearTimeout(tm.pop);
    const q = geo.value;
    const hh = q.s * 0.57;
    popO.value = { x: q.kx + Math.sin(q.th) * hh, y: q.ky - Math.cos(q.th) * hh, w: q.s };
    cancelAnimation(size);
    cancelAnimation(holdAmt);
    holdAmt.value = 0;
    popT.value = clock.value;
    buzz("heavy");
    // the string whips and goes limp
    swing.value = withSequence(withTiming(0.5 * (q.th >= 0 ? -1 : 1), { duration: 70 }), withSpring(0, { damping: 6, stiffness: 70, mass: 0.7 }));
    floatAmt.value = withTiming(0, { duration: 500 });
    cb.current.onPop?.();
    tm.reset = setTimeout(() => {
      popT.value = -1;
      size.value = lo;
      jelly.value = 0;
      flutter.value = 0;
      swing.value = 0;
      appear.value = 0;
      appear.value = withSpring(1, { damping: 11, stiffness: 150, mass: 0.7 });
      floatAmt.value = withTiming(1, { duration: 700 });
      touched.value = 0;
      d.mode = "idle";
    }, resetDelay);
  };

  const popOnJS = () => doPop();

  const beginInflate = () => {
    const d = g.current;
    if (d.mode !== "idle") return;
    d.mode = "inflating";
    touched.value = 1;
    const tm = timers.current;
    cancelAnimation(size);
    cancelAnimation(floatAmt);
    cancelAnimation(jelly);
    cancelAnimation(flutter);
    flutter.value = 0;
    const remaining = Math.max(0, (hi - size.value) / (hi - lo));
    const dur = Math.max(1, remaining * INFLATE_MS);
    size.value = withTiming(hi, { duration: dur, easing: Easing.linear });
    holdAmt.value = withTiming(1, { duration: 220 });
    // sits a touch lower while you pinch the neck
    floatAmt.value = withTiming(0.55, { duration: 300 });
    if (tm.pop) clearTimeout(tm.pop);
    tm.pop = setTimeout(popOnJS, dur);
  };

  const tap = () => {
    const d = g.current;
    if (d.mode !== "idle") return;
    touched.value = 1;
    cancelAnimation(size);
    cancelAnimation(jelly);
    if (size.value > lo * 1.18) {
      // let the air out: it shrinks, skitters and flutters
      d.prev = size.value;
      size.value = withTiming(lo, { duration: 720, easing: Easing.out(Easing.cubic) });
      flutter.value = withSequence(withTiming(1, { duration: 40 }), withTiming(0, { duration: 700, easing: Easing.out(Easing.quad) }));
      swing.value = withSequence(withTiming(0.38, { duration: 90 }), withTiming(-0.3, { duration: 160 }), withSpring(0, { damping: 7, stiffness: 55, mass: 0.8 }));
    } else {
      const target = Math.min(d.prev > lo * 1.2 ? d.prev : lo + (hi - lo) * 0.55, hi * 0.92);
      size.value = withTiming(target, { duration: 950, easing: Easing.out(Easing.back(1.5)) });
      holdAmt.value = withSequence(withTiming(1, { duration: 140 }), withTiming(1, { duration: 650 }), withTiming(0, { duration: 220 }));
      swing.value = withSequence(withTiming(-0.1, { duration: 120 }), withSpring(0, { damping: 8, stiffness: 60, mass: 0.8 }));
    }
  };

  const point = (e: GestureResponderEvent) => {
    const ne = e.nativeEvent as unknown as {
      pageX?: number;
      pageY?: number;
      clientX?: number;
      clientY?: number;
      touches?: { pageX?: number; pageY?: number; clientX?: number; clientY?: number }[];
      changedTouches?: { pageX?: number; pageY?: number; clientX?: number; clientY?: number }[];
    };
    const t = Number.isFinite(ne.pageX) ? ne : (ne.touches?.[0] ?? ne.changedTouches?.[0] ?? ne);
    return { x: t.pageX ?? t.clientX ?? 0, y: t.pageY ?? t.clientY ?? 0 };
  };

  const onStart = (e: GestureResponderEvent) => {
    const d = g.current;
    const p = point(e);
    d.t0 = Date.now();
    d.sx = p.x;
    d.sy = p.y;
    d.moved = 0;
    d.started = false;
    if (d.mode !== "idle") return;
    const tm = timers.current;
    if (tm.hold) clearTimeout(tm.hold);
    tm.hold = setTimeout(() => {
      d.started = true;
      beginInflate();
    }, HOLD_DELAY);
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    const p = point(e);
    d.moved = Math.max(d.moved, Math.hypot(p.x - d.sx, p.y - d.sy));
  };
  const onEnd = () => {
    const d = g.current;
    const tm = timers.current;
    if (tm.hold) clearTimeout(tm.hold);
    if (d.started && d.mode === "inflating") {
      d.mode = "idle";
      d.started = false;
      if (tm.pop) clearTimeout(tm.pop);
      cancelAnimation(size);
      const level = clamp01((size.value - lo) / (hi - lo));
      holdAmt.value = withTiming(0, { duration: 320 });
      floatAmt.value = withSpring(1, { damping: 10, stiffness: 90, mass: 0.8 });
      jelly.value = withSequence(withTiming(-0.06 * (0.4 + level), { duration: 90 }), withSpring(0, { damping: 6, stiffness: 150, mass: 0.6 }));
      const dir = Math.random() < 0.5 ? -1 : 1;
      swing.value = withSequence(withTiming(dir * (0.1 + 0.16 * level), { duration: 0 }), withSpring(0, { damping: 4.5, stiffness: 36, mass: 0.9 }));
      cb.current.onInflate?.(level);
    } else if (!d.started && d.mode === "idle" && d.moved < 12 && Date.now() - d.t0 < 400) {
      tap();
    }
  };

  const lightC = mixc(c, 0.6, 0.9);
  const darkC = mixc(c, -0.35, 1);
  const knotC = mixc(c, -0.25, 1);
  const bodyColor = mixc(c, 0, 1);

  return (
    <View style={[{ width: W, height: H }, style]}>
      <View
        style={StyleSheet.absoluteFill}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
      >
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          {/* the hand/weight the string is tied to */}
          <Circle cx={AX} cy={AY + 12} r={hi * 0.17}>
            <RadialGradient c={vec(AX, AY + 12)} r={hi * 0.17} colors={["rgba(0,0,0,0.28)", "rgba(0,0,0,0)"]} />
          </Circle>
          <Path path={stringPath} style="stroke" strokeWidth={1.7} strokeCap="round" color="rgba(244,244,245,0.8)" />
          <Circle cx={AX} cy={AY} r={4.5} color="#71717a" />
          <Circle cx={AX - 1} cy={AY - 1} r={2} color="#d4d4d8" />

          {/* knot (and the scrap left on it after a pop) */}
          <Group transform={knotT}>
            <Path path="M -5.5 1 C -6 -3 6 -3 5.5 1 C 5 7 -5 7 -5.5 1 Z" color={knotC} />
            <Path path="M -5 0.5 C -9 4 -10 9 -7 12 M 5 0.5 C 9 4 10 8 7 11" style="stroke" strokeWidth={2} strokeCap="round" color={knotC} />
            <Group opacity={scrapOp}>
              <Path path="M -2 -2 C -9 -12 -3 -24 3 -19 C 8 -15 5 -8 2 -2 Z" color={bodyColor} />
            </Group>
          </Group>

          {/* the body, drawn in unit space (width 1) and scaled */}
          <Group transform={bodyT} opacity={bodyOp}>
            <Path path={body}>
              <RadialGradient c={vec(-0.14, -0.74)} r={1.0} colors={skin} positions={[0, 0.5, 1]} />
            </Path>
            {/* thin-skin glow */}
            <Path path={body} opacity={glowOp}>
              <RadialGradient c={vec(0, -0.55)} r={0.55} colors={["rgba(255,255,255,0.9)", "rgba(255,255,255,0)"]} />
            </Path>
            {/* rim lit from behind on the right */}
            <Path path={body} style="stroke" strokeWidth={0.014} color={lightC} opacity={0.55} />
            <Path path={body} style="stroke" strokeWidth={0.008} color={darkC} opacity={0.5} />
            {/* bounce light low on the body */}
            <Circle cx={0.12} cy={-0.2} r={0.2}>
              <RadialGradient c={vec(0.12, -0.2)} r={0.2} colors={["rgba(255,255,255,0.3)", "rgba(255,255,255,0)"]} />
            </Circle>
            <Group transform={hlT}>
              <Circle cx={0} cy={0} r={0.17}>
                <RadialGradient c={vec(0, 0)} r={0.17} colors={["rgba(255,255,255,0.95)", "rgba(255,255,255,0.4)", "rgba(255,255,255,0)"]} positions={[0, 0.5, 1]} />
              </Circle>
            </Group>
            <Circle cx={-0.31} cy={-0.62} r={0.022} color="rgba(255,255,255,0.85)" />
            <Circle cx={0.33} cy={-0.42} r={0.03} color="rgba(255,255,255,0.28)" />
            <Path path={stress} style="stroke" strokeWidth={0.014} strokeCap="round" color="#ffffff" opacity={stressOp} />
            <Path path={neck} style="stroke" strokeWidth={0.007} strokeCap="round" color={darkC} opacity={neckOp} />
          </Group>

          {/* pop: flash, shock rings, shreds, confetti */}
          <Circle cx={popX} cy={popY} r={flashR} opacity={flashOp}>
            <RadialGradient
              c={popC}
              r={hi * 0.7}
              colors={["rgba(255,255,255,0.95)", mixc(c, 0.4, 0.4), "rgba(255,255,255,0)"]}
              positions={[0, 0.4, 1]}
            />
          </Circle>
          <Circle cx={popX} cy={popY} r={ring1} style="stroke" strokeWidth={ring1W} color={lightC} opacity={ring1Op} />
          <Circle cx={popX} cy={popY} r={ring2} style="stroke" strokeWidth={1.4} color="#ffffff" opacity={ring2Op} />
          <Group opacity={shardOp}>
            <Path path={shardP0} color={bodyColor} />
            <Path path={shardP1} color={lightC} />
          </Group>
          <Group opacity={conOp}>
            <Path path={conP0} color={CONFETTI_COLORS[0]} />
            <Path path={conP1} color={CONFETTI_COLORS[1]} />
            <Path path={conP2} color={CONFETTI_COLORS[2]} />
          </Group>
        </Canvas>
      </View>
      {hint != null && hint !== false ? (
        <Animated.Text pointerEvents="none" style={[styles.hint, hintStyle]}>
          {hint}
        </Animated.Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hint: {
    position: "absolute",
    bottom: 2,
    left: 0,
    right: 0,
    textAlign: "center",
    color: "#a1a1aa",
    fontSize: 13,
    fontWeight: "500",
  },
});
