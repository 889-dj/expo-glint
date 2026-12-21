import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Circle,
  DashPathEffect,
  Group,
  LinearGradient,
  Oval,
  Path,
  Points,
  RadialGradient,
  RoundedRect,
  Skia,
  rect,
  rrect,
  vec,
} from "@shopify/react-native-skia";
import Animated, { runOnJS, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";

/**
 * WaxSeal — a navy, gold-foiled envelope you seal in two steps.
 *
 * Step 1, pour: press and hold on the flap. A stick of sealing wax comes down,
 * glows at the tip and drips into a gooey puddle on the flap. Let go when the
 * puddle is the size you like; it stays molten, glossy and slowly cooling.
 *
 * Step 2, stamp: a brass signet with the monogram engraved on its face slides
 * in beside the envelope. Drag it onto the puddle (or just tap it): it presses
 * down, the wax squeezes out at the rim, the stamp lifts away and leaves the
 * raised monogram, and the wax cools from glossy to matte.
 *
 * Tap or drag across the finished seal to break it. The two halves fall, the
 * flap folds back to show the patterned lining, and a letter slides up out of
 * the pocket, tilts, comes to the front and holds.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type WaxSealProps = {
  /** Wax colour. */
  color?: string;
  /** Initials stamped into the seal (1 to 3 characters). */
  label?: string;
  /** Called once the stamp has lifted and the seal is made. */
  onSealed?: () => void;
  /** Called at the moment the seal is broken. */
  onOpen?: () => void;
  /** Close the envelope again a few seconds after it opens. Otherwise tap to close. */
  autoReset?: boolean;
  /** Width of the envelope in px. */
  size?: number;
  /** Envelope paper colour. */
  paper?: string;
  /** Large line on the letter. */
  heading?: string;
  /** Handwritten lines on the letter (use \n for a break). */
  message?: string;
  /** Small caps line under the message. */
  detail?: string;
  /** Handwritten signature. */
  signature?: string;
  style?: StyleProp<ViewStyle>;
};

const M = 44; // points on the wax outline
const MIN_STAMP = 0.42; // smallest puddle that can still be stamped
const RESET_AT = 5.5; // seconds after breaking before the envelope closes again

const LUMP_A = [0.4, 1.3, 2.2, 3.5, 4.4, 5.4, 5.95];
const LUMP_W = [0.22, 0.3, 0.18, 0.26, 0.2, 0.28, 0.17];
const LUMP_H = [0.1, 0.07, 0.12, 0.08, 0.13, 0.06, 0.09];

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return `rgb(${Math.round(x[0] + (y[0] - x[0]) * t)},${Math.round(x[1] + (y[1] - x[1]) * t)},${Math.round(x[2] + (y[2] - x[2]) * t)})`;
}

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return { x: n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0, y: n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0 };
}

function closedPath(p: number[]) {
  "worklet";
  const n = p.length / 2;
  const b = Skia.PathBuilder.Make();
  b.moveTo(p[0], p[1]);
  for (let i = 0; i < n; i++) {
    const i0 = ((i - 1 + n) % n) * 2;
    const i1 = i * 2;
    const i2 = ((i + 1) % n) * 2;
    const i3 = ((i + 2) % n) * 2;
    b.cubicTo(
      p[i1] + (p[i2] - p[i0]) / 6,
      p[i1 + 1] + (p[i2 + 1] - p[i0 + 1]) / 6,
      p[i2] - (p[i3] - p[i1]) / 6,
      p[i2 + 1] - (p[i3 + 1] - p[i1 + 1]) / 6,
      p[i2],
      p[i2 + 1],
    );
  }
  b.close();
  return b.build();
}

/** Zig-zag offset of a crack at distance t along it. */
function jag(t: number, R: number) {
  "worklet";
  const u = t / R;
  return R * (0.04 * Math.sin(u * 7.3 + 0.6) + 0.028 * Math.sin(u * 17.1 + 2.0));
}

function smooth(a: number, b: number, x: number) {
  "worklet";
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function clamp01(x: number) {
  "worklet";
  return Math.max(0, Math.min(1, x));
}

/** Polygon [x0,y0,x1,y1,...] moved inwards by d. */
function insetPoly(p: number[], d: number) {
  "worklet";
  const n = p.length / 2;
  let a = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1];
  }
  if (Math.abs(a) < 60) return p;
  const sg = a > 0 ? 1 : -1;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const pr = (i + n - 1) % n;
    const nx = (i + 1) % n;
    let e1x = p[i * 2] - p[pr * 2];
    let e1y = p[i * 2 + 1] - p[pr * 2 + 1];
    let e2x = p[nx * 2] - p[i * 2];
    let e2y = p[nx * 2 + 1] - p[i * 2 + 1];
    const l1 = Math.hypot(e1x, e1y) || 1;
    const l2 = Math.hypot(e2x, e2y) || 1;
    e1x /= l1;
    e1y /= l1;
    e2x /= l2;
    e2y /= l2;
    const n1x = -e1y * sg;
    const n1y = e1x * sg;
    const n2x = -e2y * sg;
    const n2y = e2x * sg;
    const k = d / (1 + n1x * n2x + n1y * n2y);
    out.push(p[i * 2] + (n1x + n2x) * k, p[i * 2 + 1] + (n1y + n2y) * k);
  }
  return out;
}

/** Outline of the wax, centred on (0, 0). */
function blobPts(R: number, rad: number, clk: number, loose: number, lobe: number, tongue: number, flash: number, bump: number) {
  "worklet";
  const out: number[] = [];
  for (let i = 0; i < M; i++) {
    const th = (i / M) * Math.PI * 2;
    const wob = 0.055 * Math.sin(3 * th + clk * 1.3 + 1.1) + 0.04 * Math.sin(5 * th - clk * 1.9 + 0.4) + 0.022 * Math.sin(8 * th + clk * 2.6);
    const lb = (Math.sin(2 * th + 1 + clk * 0.3) + 0.8 * Math.sin(3 * th + 2.3 - clk * 0.2) + 0.6 * Math.sin(5 * th + 0.7)) / 2.4;
    let r = R * rad * (1 + loose * wob + loose * lobe * lb + bump * 0.045 * Math.sin(th * 3 + clk * 26));
    // the tongue of wax creeping down the flap
    let dd = th - Math.PI / 2;
    dd = Math.atan2(Math.sin(dd), Math.cos(dd));
    r += R * loose * tongue * 0.24 * Math.exp(-(dd * dd) / (0.16 * 0.16 + 0.12));
    // wax squeezed out past the rim of the die
    for (let k = 0; k < 7; k++) {
      let d = th - LUMP_A[k];
      d = Math.atan2(Math.sin(d), Math.cos(d));
      r += R * flash * LUMP_H[k] * Math.exp(-(d * d) / (LUMP_W[k] * LUMP_W[k]));
    }
    out.push(Math.cos(th) * r, Math.sin(th) * r);
  }
  return out;
}

function halfClip(s: number, R: number, tx: number, ty: number, rot: number, ang: number) {
  "worklet";
  const L = R * 1.7;
  const T = [Math.cos(ang), Math.sin(ang)];
  const Nn = [-Math.sin(ang), Math.cos(ang)];
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const put = (b: ReturnType<typeof Skia.PathBuilder.Make>, x: number, y: number, first: boolean) => {
    const X = x * cr - y * sr + tx;
    const Y = x * sr + y * cr + ty;
    if (first) b.moveTo(X, Y);
    else b.lineTo(X, Y);
  };
  const b = Skia.PathBuilder.Make();
  const K = 24;
  for (let k = 0; k <= K; k++) {
    const t = -L + (2 * L * k) / K;
    const j = jag(t, R);
    put(b, T[0] * t + Nn[0] * j, T[1] * t + Nn[1] * j, k === 0);
  }
  put(b, T[0] * L + Nn[0] * s * L, T[1] * L + Nn[1] * s * L, false);
  put(b, -T[0] * L + Nn[0] * s * L, -T[1] * L + Nn[1] * s * L, false);
  b.close();
  return b.build();
}

/** Deterministic speckle + fibre texture for paper. */
function makeGrain(x: number, y: number, w: number, h: number) {
  let seed = 90210;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const light = Array.from({ length: 300 }, () => vec(x + rnd() * w, y + rnd() * h));
  const dark = Array.from({ length: 190 }, () => vec(x + rnd() * w, y + rnd() * h));
  const fib = Skia.PathBuilder.Make();
  for (let i = 0; i < 130; i++) {
    const px = x + rnd() * w;
    const py = y + rnd() * h;
    const a = rnd() * Math.PI * 2;
    const l = 4 + rnd() * 11;
    fib.moveTo(px, py);
    fib.quadTo(px + Math.cos(a + 0.5) * l * 0.5, py + Math.sin(a + 0.5) * l * 0.5, px + Math.cos(a) * l, py + Math.sin(a) * l);
  }
  return { light, dark, fib: fib.build() };
}

/** Criss-cross security-print lattice. */
function makeLattice(x: number, y: number, w: number, h: number, step: number) {
  const b = Skia.PathBuilder.Make();
  for (let k = -h; k <= w; k += step) {
    b.moveTo(x + k, y + h);
    b.lineTo(x + k + h, y);
  }
  for (let k = 0; k <= w + h; k += step) {
    b.moveTo(x + k, y + h);
    b.lineTo(x + k - h, y);
  }
  return b.build();
}

const SERIF = Platform.select({ ios: "Georgia", android: "serif", default: "Georgia, 'Times New Roman', serif" });
const SCRIPT = Platform.select({
  ios: "Snell Roundhand",
  android: "cursive",
  default: "'Snell Roundhand', 'Segoe Script', 'Brush Script MT', 'Lucida Handwriting', cursive",
});

function Mono({ label, R, base, hi, deep, mirror }: { label: string; R: number; base: string; hi: string; deep: string; mirror?: boolean }) {
  const len = Math.max(1, Math.min(3, label.length));
  const fs = R * (len === 1 ? 0.8 : len === 2 ? 0.62 : 0.46);
  const layer = (dx: number, dy: number, c: string) => (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { transform: [{ translateX: dx }, { translateY: dy }] }]}>
      <Text style={{ color: c, fontSize: fs, fontFamily: SERIF, fontWeight: "700", fontStyle: "italic", letterSpacing: len > 1 ? -0.5 : 0 }}>{label}</Text>
    </View>
  );
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: -R, top: -R, width: R * 2, height: R * 2, transform: mirror ? [{ scaleX: -1 }] : undefined }}>
      {layer(1.3, 1.5, deep)}
      {layer(-1.1, -1.2, hi)}
      {layer(0, 0, base)}
    </View>
  );
}

type HalfProps = {
  s: 1 | -1;
  R: number;
  label: string;
  hv: SharedValue<number[]>;
  halfOp: SharedValue<number>;
  ang: SharedValue<number>;
  base: string;
  hi: string;
  deep: string;
};

/** One half of the monogram, clipped by a straight edge along the crack. */
function HalfMono({ s, R, label, hv, halfOp, ang, base, hi, deep }: HalfProps) {
  const i = s > 0 ? 0 : 3;
  const L = R * 1.7;
  const outer = useAnimatedStyle(() => ({
    opacity: halfOp.value,
    transform: [{ translateX: hv.value[i] }, { translateY: hv.value[i + 1] }, { rotate: `${hv.value[i + 2]}rad` }],
  }));
  const along = useAnimatedStyle(() => ({ transform: [{ rotate: `${ang.value}rad` }] }));
  const back = useAnimatedStyle(() => ({ transform: [{ rotate: `${-ang.value}rad` }] }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }, outer]}>
      <Animated.View style={[{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }, along]}>
        <View style={{ position: "absolute", left: -L, width: L * 2, height: L, top: s > 0 ? 0 : -L, overflow: "hidden" }}>
          <Animated.View style={[{ position: "absolute", left: L, top: s > 0 ? 0 : L, width: 0, height: 0 }, back]}>
            <Mono label={label} R={R} base={base} hi={hi} deep={deep} />
          </Animated.View>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

type LetterProps = {
  left: number;
  top: number;
  w: number;
  h: number;
  u: number;
  label: string;
  heading: string;
  message: string;
  detail: string;
  signature: string;
  anim: object;
};

/** The letter card. Plain RN views and text, so it works everywhere. */
function Letter({ left, top, w, h, u, label, heading, message, detail, signature, anim }: LetterProps) {
  const ink = "#2a2418";
  const gold = "#9b7a32";
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          left,
          top,
          width: w,
          height: h,
          borderRadius: 3,
          backgroundColor: "#f8f1de",
          overflow: "hidden",
          elevation: 8,
          shadowColor: "#000",
          shadowOpacity: 0.45,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 8 },
        },
        anim,
      ]}
    >
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: h * 0.45, backgroundColor: "rgba(168,132,70,0.07)" }} />
      <View style={{ position: "absolute", left: 7 * u, top: 7 * u, right: 7 * u, bottom: 7 * u, borderWidth: 0.8, borderColor: "rgba(155,122,50,0.65)", borderRadius: 2 }} />
      <View style={{ position: "absolute", left: 10 * u, top: 10 * u, right: 10 * u, bottom: 10 * u, borderWidth: 0.5, borderColor: "rgba(155,122,50,0.35)", borderRadius: 1 }} />
      <View style={{ flex: 1, alignItems: "center", justifyContent: "space-evenly", paddingVertical: 16 * u, paddingHorizontal: 16 * u }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 * u }}>
          <View style={{ width: 34 * u, height: 0.8, backgroundColor: gold, opacity: 0.7 }} />
          <View style={{ width: 5 * u, height: 5 * u, backgroundColor: gold, transform: [{ rotate: "45deg" }] }} />
          <View style={{ width: 34 * u, height: 0.8, backgroundColor: gold, opacity: 0.7 }} />
        </View>
        <View style={{ width: 30 * u, height: 30 * u, borderRadius: 15 * u, borderWidth: 1, borderColor: gold, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: gold, fontSize: 12.5 * u, fontFamily: SERIF, fontStyle: "italic", fontWeight: "700" }}>{label}</Text>
        </View>
        <Text style={{ color: ink, fontSize: 17 * u, fontFamily: SERIF, fontStyle: "italic", textAlign: "center" }}>{heading}</Text>
        <Text style={{ color: "#40372a", fontSize: 14.5 * u, lineHeight: 18 * u, fontFamily: SCRIPT, textAlign: "center" }}>{message}</Text>
        <Text style={{ color: gold, fontSize: 8 * u, letterSpacing: 2 * u, fontFamily: SERIF, fontWeight: "600", textAlign: "center" }}>{detail}</Text>
        <View style={{ alignItems: "center" }}>
          <Text style={{ color: "#1f2c5a", fontSize: 24 * u, lineHeight: 26 * u, fontFamily: SCRIPT, transform: [{ rotate: "-4deg" }] }}>{signature}</Text>
          <View style={{ width: 74 * u, height: 7 * u, borderBottomWidth: 1.3, borderColor: "#1f2c5a", borderRadius: 40 * u, marginTop: -1, transform: [{ rotate: "-3deg" }] }} />
          <View style={{ width: 34 * u, height: 4 * u, borderBottomWidth: 0.9, borderColor: "#1f2c5a", borderRadius: 20 * u, marginTop: 1, marginLeft: 26 * u, transform: [{ rotate: "-3deg" }] }} />
        </View>
      </View>
    </Animated.View>
  );
}

const HINTS = ["Hold the flap to pour wax", "Release when the puddle is wide enough", "Press the seal", "", "Tap or drag across the seal to break it", ""];

export function WaxSeal({
  color = "#b3202a",
  label = "RW",
  onSealed,
  onOpen,
  autoReset = true,
  size = 280,
  paper = "#1d3160",
  heading = "You're invited",
  message = "to an evening of candlelight,\nmusic and good company",
  detail = "SATURDAY  ·  14 JUNE  ·  7 PM",
  signature = "Rhea",
  style,
}: WaxSealProps) {
  const W = size;
  const H = Math.round(size * 0.94);
  const PAD = 16;
  const EX = PAD;
  const EY = Math.round(H * 0.36);
  const R = Math.round(size * 0.17);
  const Rs = Math.round(R * 0.92);
  const CW = W + PAD * 2;
  const FH = Math.round(H * 0.55); // height of the flap
  const tipY = EY + FH;
  const aY = EY + Math.round(H * 0.47); // where the folded side and bottom flaps meet
  const cx = CW / 2;
  const cy = tipY - Math.round(R * 0.12);
  const tipTop = cy - Math.round(R * 2.05); // where the stick's tip hovers
  const zoneTop = EY + H;
  const restX = EX + W - Math.round(Rs * 1.5);
  const restY = zoneTop + 34 + Rs;
  const CH = restY + Math.round(Rs * 1.25) + PAD;
  const SLIDE = Math.round(Rs * 5);
  const LW = Math.round(W * 0.8);
  const LH = Math.round(H * 0.78);
  const LX = EX + Math.round((W - LW) / 2);
  const LTOP = EY + Math.round(H * 0.1);
  const RISE = H * 0.44;
  const DROPBACK = H * 0.2;
  const u = size / 280;
  const ARR = autoReset;
  const HA = -0.66; // direction the stamp's handle leans
  const hdx = Math.cos(HA);
  const hdy = Math.sin(HA);

  const cbs = useRef({ onSealed, onOpen });
  cbs.current = { onSealed, onOpen };
  const fireSealed = useCallback(() => cbs.current.onSealed?.(), []);
  const fireOpen = useCallback(() => cbs.current.onOpen?.(), []);
  const [hintPhase, setHintPhase] = useState(0);

  // --- state (UI thread owns it; the touch handlers only set the request flags) ---
  const phase = useSharedValue(0); // 0 idle, 1 pouring, 2 molten, 3 stamping, 4 sealed, 5 broken
  const down = useSharedValue(0);
  const releaseReq = useSharedValue(0);
  const breakReq = useSharedValue(0);
  const resetReq = useSharedValue(0);
  const holdT = useSharedValue(0);
  const pud = useSharedValue(0);
  const stT = useSharedValue(0);
  const sealS = useSharedValue(1);
  const sealV = useSharedValue(0);
  const fired = useSharedValue(0);
  const thump = useSharedValue(0);
  const frozen = useSharedValue(0);
  const crack = useSharedValue(0);
  const crackT = useSharedValue(0);
  const crackAng = useSharedValue(Math.PI / 2);
  const bt = useSharedValue(0);
  const ht = useSharedValue(0);
  const rev = useSharedValue(0);
  const stick = useSharedValue(0);
  const dc = useSharedValue(0);
  const bump = useSharedValue(0);
  const clk = useSharedValue(0);
  const wt = useSharedValue(0);
  const cool = useSharedValue(0);
  const sox = useSharedValue(0);
  const soy = useSharedValue(0);
  const soxv = useSharedValue(0);
  const soyv = useSharedValue(0);
  const sdx = useSharedValue(0);
  const sdy = useSharedValue(0);
  const lastRep = useSharedValue(0);
  // stamp
  const stampIn = useSharedValue(0);
  const stampX = useSharedValue(restX);
  const stampY = useSharedValue(restY);
  const stampLift = useSharedValue(0);
  const stampPress = useSharedValue(0);
  const stampGrab = useSharedValue(0);
  const stampAuto = useSharedValue(0);
  const dropReq = useSharedValue(0);
  const stampReq = useSharedValue(0);
  const stTX = useSharedValue(restX);
  const stTY = useSharedValue(restY);
  const stX0 = useSharedValue(restX);
  const stY0 = useSharedValue(restY);
  const srx = useSharedValue(restX + SLIDE);
  const sry = useSharedValue(restY);
  const stampSc = useSharedValue(1);
  const stampOp = useSharedValue(0);
  const stampTilt = useSharedValue(1);
  const ringOp = useSharedValue(0);
  // outputs
  const blob = useSharedValue<number[]>(useMemo(() => blobPts(R, 0.02, 0, 0, 0, 0, 0, 0), [R]));
  const drop = useSharedValue<number[]>([0, 0, 0, 0]); // y, radius, tail, visible
  const hv = useSharedValue<number[]>([0, 0, 0, 0, 0, 0]); // tx, ty, rot for each half
  const halfOp = useSharedValue(0);
  const wholeOp = useSharedValue(0);
  const artOp = useSharedValue(0);
  const flapS = useSharedValue(1); // vertical scale of the flap: 1 closed, negative lying back
  const letterTy = useSharedValue(0);
  const letterRot = useSharedValue(0);
  const letterSc = useSharedValue(1);
  const letterFront = useSharedValue(0);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    if (dt <= 0) return;
    clk.value += dt;
    const t = clk.value;
    let ph = phase.value;
    const isDown = down.value === 1;
    const rel = releaseReq.value === 1;
    if (rel) releaseReq.value = 0;

    if (resetReq.value === 1) {
      resetReq.value = 0;
      if (ph === 5 && bt.value > 2.4) rev.value = 1;
    }

    // --- step 1: pour ---
    if (ph === 1) {
      if (isDown) {
        holdT.value += dt;
        pud.value = 0.9 * (1 - Math.exp(-holdT.value * 0.85));
      } else if (rel && pud.value >= MIN_STAMP) {
        ph = 2;
        stampIn.value = 0;
        stampX.value = restX;
        stampY.value = restY;
        stampLift.value = 0;
        stampPress.value = 0;
        stampGrab.value = 0;
        stampAuto.value = 0;
        dropReq.value = 0;
        stampReq.value = 0;
      } else if (!isDown) {
        pud.value -= dt * 1.8;
        if (pud.value <= 0.02) {
          pud.value = 0;
          holdT.value = 0;
          ph = 0;
        }
      }
    }

    // --- step 2a: the stamp slides in and waits to be dragged ---
    if (ph === 2) {
      stampIn.value = Math.min(1, stampIn.value + dt / 0.7);
      cool.value = Math.min(0.25, cool.value + dt * 0.04);
      let tx = restX;
      let ty = restY;
      let lt = 0;
      if (stampGrab.value === 1) {
        tx = stTX.value;
        ty = stTY.value;
        lt = 1;
      } else if (stampAuto.value === 1) {
        tx = cx;
        ty = cy;
        lt = 1;
        if (Math.hypot(stampX.value - cx, stampY.value - cy) < 7) {
          stampAuto.value = 0;
          stampReq.value = 1;
        }
      }
      if (dropReq.value === 1) {
        dropReq.value = 0;
        if (Math.hypot(stampX.value - cx, stampY.value - cy) < R * 1.15) stampReq.value = 1;
      }
      const k = Math.min(1, dt * (stampGrab.value === 1 ? 26 : 9));
      stampX.value += (tx - stampX.value) * k;
      stampY.value += (ty - stampY.value) * k;
      stampLift.value += (lt - stampLift.value) * Math.min(1, dt * 10);
      if (stampReq.value === 1) {
        stampReq.value = 0;
        stampGrab.value = 0;
        stampAuto.value = 0;
        stX0.value = stampX.value;
        stY0.value = stampY.value;
        ph = 3;
        stT.value = 0;
        fired.value = 0;
        thump.value = 0;
        frozen.value = 0;
      }
    }

    // --- step 2b: the die comes down, squeezes the wax, lifts away ---
    if (ph === 3) {
      stT.value = Math.min(1, stT.value + dt / 1.8);
      const s = stT.value;
      const mv = smooth(0, 0.2, s);
      const out = smooth(0.62, 1, s);
      stampX.value = stX0.value + (cx - stX0.value) * mv + 46 * out;
      stampY.value = stY0.value + (cy - stY0.value) * mv - 64 * out;
      stampPress.value = smooth(0.12, 0.3, s) - smooth(0.56, 0.7, s);
      stampLift.value = clamp01(1 - smooth(0.12, 0.3, s) + smooth(0.56, 0.85, s));
      if (thump.value === 0 && s > 0.3) {
        thump.value = 1;
        sealV.value = -2.4;
      }
      if (s > 0.55) cool.value = Math.min(1, cool.value + dt * 0.4);
      if (fired.value === 0 && s > 0.84) {
        fired.value = 1;
        runOnJS(fireSealed)();
      }
      if (s >= 1) {
        ph = 4;
        frozen.value = 0;
      }
    }

    // --- sealed: break it ---
    if (ph === 4) {
      cool.value = Math.min(1, cool.value + dt * 0.4);
      if (breakReq.value === 1) {
        breakReq.value = 0;
        ph = 5;
        bt.value = 0;
        ht.value = 0;
        rev.value = 0;
        crack.value = 1;
        runOnJS(fireOpen)();
      } else {
        crack.value += (crackT.value - crack.value) * Math.min(1, dt * (crackT.value > crack.value ? 28 : 7));
      }
    } else {
      breakReq.value = 0;
    }

    // --- broken: flap opens, letter rises; reset plays it backwards ---
    if (ph === 5) {
      ht.value += dt;
      if (rev.value === 0) {
        bt.value += dt;
        if (ARR && bt.value > RESET_AT) rev.value = 1;
      } else {
        bt.value -= dt * 1.5;
        if (bt.value <= 0) {
          bt.value = 0;
          ph = 0;
          rev.value = 0;
          crack.value = 0;
          crackT.value = 0;
          pud.value = 0;
          holdT.value = 0;
          cool.value = 0;
          stT.value = 0;
          stampIn.value = 0;
          ht.value = 0;
        }
      }
    }
    phase.value = ph;
    if (ph !== lastRep.value) {
      lastRep.value = ph;
      runOnJS(setHintPhase)(ph);
    }

    // --- springs: seal thump and the shake while you drag ---
    sealV.value += (240 * (1 - sealS.value) - 13 * sealV.value) * dt;
    sealS.value += sealV.value * dt;
    const tgx = ph === 4 ? sdx.value : 0;
    const tgy = ph === 4 ? sdy.value : 0;
    soxv.value += (260 * (tgx - sox.value) - 14 * soxv.value) * dt;
    soyv.value += (260 * (tgy - soy.value) - 14 * soyv.value) * dt;
    sox.value += soxv.value * dt;
    soy.value += soyv.value * dt;

    stick.value += ((ph === 1 && (isDown || pud.value > 0.05) ? 1 : 0) - stick.value) * Math.min(1, dt * 7);
    bump.value *= Math.exp(-dt * 5);
    wt.value += dt * (ph <= 1 ? 1 : 0.35);

    // --- drops from the stick ---
    const landY = cy - pud.value * R * 0.8;
    const tipYs = tipTop - (1 - stick.value) * 140;
    if (ph === 1 && isDown && stick.value > 0.7) {
      dc.value += dt / 0.85;
      if (dc.value >= 1) {
        dc.value = 0;
        bump.value = 1;
      }
      const d = dc.value;
      if (d < 0.55) {
        const r = 2 + 3.6 * Math.pow(d / 0.55, 0.7);
        drop.value = [tipYs + r * 0.7, r, 3 * (d / 0.55), 1];
      } else {
        const uu = (d - 0.55) / 0.45;
        const r = 5.6 * (1 - 0.25 * uu);
        const y = tipYs + 4 + (landY - tipYs - 10) * uu * uu;
        drop.value = [y, r, Math.min(y - r - tipYs, 10 + 8 * uu), 1];
      }
    } else {
      dc.value = 0;
      if (drop.value[3] !== 0) drop.value = [0, 0, 0, 0];
    }

    // --- the wax ---
    const s3 = stT.value;
    let ease = 1;
    if (ph <= 3) ease = ph === 3 ? 1 - Math.pow(1 - Math.min(1, s3 / 0.3), 3) : 0;
    const rad = ph <= 2 ? pud.value : ph === 3 ? pud.value + (0.98 - pud.value) * ease : 0.98;
    const loose = ph <= 2 ? 1 : ph === 3 ? 1 - ease : 0;
    const lobe = 0.2 * (1 - pud.value / 0.9);
    const tongue = smooth(0.9, 2.4, holdT.value);
    let flash = 0;
    if (ph === 3) flash = s3 < 0.3 ? s3 / 0.3 : 0.55 + 0.45 * (1 - Math.min(1, (s3 - 0.3) / 0.5));
    else if (ph >= 4) flash = 0.55;
    if (ph >= 1 && ph <= 4 && !(ph === 4 && frozen.value === 1 && Math.abs(sealS.value - 1) < 0.001)) {
      blob.value = blobPts(R, Math.max(0.02, rad), wt.value, loose, lobe, tongue, flash, bump.value);
      if (ph === 4) frozen.value = 1;
    }
    wholeOp.value = ph >= 1 && ph <= 4 ? Math.min(1, pud.value * 10 + (ph > 1 ? 1 : 0)) : 0;
    artOp.value = ph <= 2 ? 0 : ph === 3 ? smooth(0.3, 0.38, s3) : 1;

    // --- the stamp ---
    const se = 1 - Math.pow(1 - stampIn.value, 3);
    srx.value = stampX.value + (1 - se) * SLIDE;
    sry.value = stampY.value;
    stampSc.value = 1 + 0.2 * stampLift.value - 0.03 * stampPress.value;
    stampTilt.value = 1 - 0.3 * stampLift.value - 0.55 * stampPress.value;
    stampOp.value = ph === 2 ? Math.min(1, stampIn.value * 2.2) : ph === 3 ? 1 - smooth(0.78, 1, s3) : 0;
    ringOp.value = ph === 2 ? stampIn.value * (0.28 + 0.2 * Math.sin(t * 4) + 0.3 * stampLift.value) : 0;

    // --- the flap and the letter (all functions of bt, so reset can run them backwards) ---
    const b = bt.value;
    const fo0 = clamp01((b - 0.12) / 1.0);
    const fo = fo0 * fo0 * (3 - 2 * fo0);
    flapS.value = Math.cos(fo * (Math.PI - 0.9));
    const u1 = clamp01((b - 0.7) / 1.25);
    const rise = 1 - Math.pow(1 - u1, 3);
    const u2 = clamp01((b - 1.75) / 0.95);
    const fr = u2 * u2 * (3 - 2 * u2);
    letterTy.value = -rise * RISE + fr * DROPBACK + Math.sin(b * 1.7) * 1.6 * fr;
    letterRot.value = -0.05 * rise * (1 - 0.35 * fr);
    letterSc.value = 1 + 0.09 * fr;
    letterFront.value = smooth(1.78, 2.05, b);

    // --- the two halves ---
    if (ph === 5) {
      const h = ht.value;
      const e = 1 - Math.exp(-h * 4.2);
      const D = R * 0.6;
      const ang = crackAng.value;
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);
      const fall = Math.pow(Math.max(0, h - 0.3), 2) * R * 3.4;
      const spin = 0.5 * e + 0.4 * Math.max(0, h - 0.3);
      hv.value = [
        cx + nx * D * e + sox.value,
        cy + ny * D * e + fall * 1.1 + soy.value,
        spin * 0.9,
        cx - nx * D * e - sox.value,
        cy - ny * D * e + fall,
        -spin,
      ];
      halfOp.value = 1 - smooth(1.5, 2.4, h);
    } else {
      halfOp.value = 0;
    }
  });

  const hint = HINTS[hintPhase] ?? "";
  const hintText = hintPhase === 5 && !ARR ? "Tap anywhere to close" : hint;

  // --- derived drawing values ---
  const blobPath = useDerivedValue(() => closedPath(blob.value));
  const wholeTf = useDerivedValue(() => [{ translateX: cx + sox.value }, { translateY: cy + soy.value }, { scale: sealS.value }]);
  const shadowTf = useDerivedValue(() => [{ translateX: cx + 3 + sox.value }, { translateY: cy + 5 + soy.value }, { scale: sealS.value }]);
  const shadowOp = useDerivedValue(() => 0.42 * Math.max(wholeOp.value, halfOp.value * 0.6));
  const half0Tf = useDerivedValue(() => [{ translateX: hv.value[0] }, { translateY: hv.value[1] }, { rotate: hv.value[2] }]);
  const half1Tf = useDerivedValue(() => [{ translateX: hv.value[3] }, { translateY: hv.value[4] }, { rotate: hv.value[5] }]);
  const clip0 = useDerivedValue(() => halfClip(1, R, hv.value[0], hv.value[1], hv.value[2], crackAng.value));
  const clip1 = useDerivedValue(() => halfClip(-1, R, hv.value[3], hv.value[4], hv.value[5], crackAng.value));
  const glossOp = useDerivedValue(() => 1 - cool.value);
  const sheenOp = useDerivedValue(() => 0.35 + 0.65 * (1 - cool.value));
  const hotOp = useDerivedValue(() => 0.17 * Math.max(0, 1 - cool.value * 3.5));
  const matteOp = useDerivedValue(() => 0.16 * cool.value);
  const crackPath = useDerivedValue(() => {
    const b = Skia.PathBuilder.Make();
    const c = crack.value;
    b.moveTo(0, 0);
    if (c > 0.02) {
      const ang = crackAng.value;
      const Lc = R * 1.5 * c;
      const K = 16;
      for (const sg of [1, -1]) {
        b.moveTo(0, 0);
        for (let k = 1; k <= K; k++) {
          const tt = (sg * Lc * k) / K;
          const j = jag(tt, R) * Math.min(1, k / 3);
          b.lineTo(Math.cos(ang) * tt - Math.sin(ang) * j, Math.sin(ang) * tt + Math.cos(ang) * j);
        }
      }
    }
    return b.build();
  });
  const wholeStyle = useAnimatedStyle(() => ({
    opacity: wholeOp.value * artOp.value,
    transform: [{ translateX: sox.value }, { translateY: soy.value }, { scale: sealS.value }],
  }));
  const dropPath = useDerivedValue(() => {
    const [y, r, tail] = drop.value;
    const k = 0.5523;
    const b = Skia.PathBuilder.Make();
    b.moveTo(cx, y - r - tail);
    b.cubicTo(cx - r * 0.12, y - r * 0.9, cx - r, y - r * 0.6, cx - r, y);
    b.cubicTo(cx - r, y + r * k, cx - r * k, y + r, cx, y + r);
    b.cubicTo(cx + r * k, y + r, cx + r, y + r * k, cx + r, y);
    b.cubicTo(cx + r, y - r * 0.6, cx + r * 0.12, y - r * 0.9, cx, y - r - tail);
    b.close();
    return b.build();
  });
  const dropOp = useDerivedValue(() => drop.value[3]);
  const stickTf = useDerivedValue(() => [{ translateY: -(1 - stick.value) * 140 }]);
  const emberOp = useDerivedValue(() => stick.value * (down.value === 1 ? 0.95 : 0.4));

  // flap
  const flapFrontOp = useDerivedValue(() => (flapS.value > 0.02 ? 1 : 0));
  const flapBackOp = useDerivedValue(() => (flapS.value > 0.02 ? 0 : 1));
  const flapPath = useDerivedValue(() => {
    const f = flapS.value;
    const ty = EY + FH * f;
    const hw = W / 2;
    const len = Math.hypot(hw, FH * f) || 1;
    const k = 13 / len;
    const b = Skia.PathBuilder.Make();
    b.moveTo(EX, EY);
    b.lineTo(EX + W, EY);
    b.lineTo(cx + hw * k, ty - FH * f * k);
    b.quadTo(cx, ty, cx - hw * k, ty - FH * f * k);
    b.close();
    return b.build();
  });
  const flapFoil = useDerivedValue(() => {
    const f = flapS.value;
    const q = insetPoly([EX, EY, EX + W, EY, cx, EY + FH * f], 7);
    const b = Skia.PathBuilder.Make();
    b.moveTo(EX + 7, q[1]);
    b.lineTo(q[0], q[1]);
    b.lineTo(q[4], q[5]);
    b.lineTo(q[2], q[3]);
    b.lineTo(EX + W - 7, q[3]);
    return b.build();
  });
  const flapFoilOp = useDerivedValue(() => smooth(0.15, 0.4, flapS.value));
  const flapFrontShade = useDerivedValue(() => 0.55 * (1 - Math.abs(flapS.value)) * (1 - Math.abs(flapS.value)));
  const flapBackShade = useDerivedValue(() => 0.5 * Math.pow(1 - Math.abs(flapS.value), 1.5) + 0.06);
  const ringPath = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    b.addCircle(cx, cy, R * 1.12);
    return b.build();
  }, [cx, cy, R]);
  const flapBackTf = useDerivedValue(() => [{ translateY: EY }, { scaleY: Math.abs(flapS.value) < 0.002 ? 0.002 : flapS.value }, { translateY: -EY }]);
  const innerShadeOp = useDerivedValue(() => smooth(0.95, 0.2, flapS.value));

  // letter
  const letterBack = useAnimatedStyle(() => ({
    opacity: bt.value > 0.02 ? 1 : 0,
    transform: [{ translateY: letterTy.value }, { rotate: `${letterRot.value}rad` }, { scale: letterSc.value }],
  }));
  const letterFrontStyle = useAnimatedStyle(() => ({
    opacity: letterFront.value,
    transform: [{ translateY: letterTy.value }, { rotate: `${letterRot.value}rad` }, { scale: letterSc.value }],
  }));

  // stamp
  const stampTf = useDerivedValue(() => [{ translateX: srx.value }, { translateY: sry.value }, { scale: stampSc.value }]);
  const stampShTf = useDerivedValue(() => [{ translateX: 3 + 14 * stampLift.value }, { translateY: 5 + 18 * stampLift.value }]);
  const stampShOp = useDerivedValue(() => 0.6 - 0.28 * stampLift.value);
  const stampShBlur = useDerivedValue(() => 2.5 + 7 * stampLift.value);
  const handlePath = useDerivedValue(() => {
    const L = Rs * 1.3 * stampTilt.value;
    const b = Skia.PathBuilder.Make();
    b.moveTo(0, 0);
    b.lineTo(hdx * L, hdy * L);
    return b.build();
  });
  const ringsPath = useDerivedValue(() => {
    const L = Rs * 1.3 * stampTilt.value;
    const b = Skia.PathBuilder.Make();
    for (const f of [0.34, 0.5, 0.66]) {
      const px = hdx * L * f;
      const py = hdy * L * f;
      b.moveTo(px - hdy * Rs * 0.26, py + hdx * Rs * 0.26);
      b.lineTo(px + hdy * Rs * 0.26, py - hdx * Rs * 0.26);
    }
    return b.build();
  });
  const knobTf = useDerivedValue(() => {
    const L = Rs * 1.3 * stampTilt.value;
    return [{ translateX: hdx * L }, { translateY: hdy * L }];
  });
  const stampTextStyle = useAnimatedStyle(() => ({
    opacity: stampOp.value,
    transform: [{ translateX: srx.value }, { translateY: sry.value }, { scale: stampSc.value }],
  }));

  // --- static geometry ---
  const geom = useMemo(() => {
    const ridges = Skia.PathBuilder.Make();
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      ridges.moveTo(Math.cos(a) * R * 0.8, Math.sin(a) * R * 0.8);
      ridges.lineTo(Math.cos(a) * R * 0.905, Math.sin(a) * R * 0.905);
    }
    const pearls = Array.from({ length: 14 }, (_, k) => {
      const a = (k / 14) * Math.PI * 2 + 0.1;
      return vec(Math.cos(a) * R * 0.645, Math.sin(a) * R * 0.645);
    });
    const poly = (pts: number[]) => {
      const b = Skia.PathBuilder.Make();
      b.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) b.lineTo(pts[i], pts[i + 1]);
      b.close();
      return b.build();
    };
    const left = poly([EX, EY, cx, aY, EX, EY + H]);
    const right = poly([EX + W, EY, cx, aY, EX + W, EY + H]);
    const bottom = poly([EX, EY + H, cx, aY, EX + W, EY + H]);
    const bEdge = Skia.PathBuilder.Make();
    bEdge.moveTo(EX - 4, EY + H + 4);
    bEdge.lineTo(cx, aY);
    bEdge.lineTo(EX + W + 4, EY + H + 4);
    const bHi = Skia.PathBuilder.Make();
    bHi.moveTo(EX, EY + H);
    bHi.lineTo(cx, aY);
    bHi.lineTo(EX + W, EY + H);
    const sideEdge = Skia.PathBuilder.Make();
    sideEdge.moveTo(EX, EY);
    sideEdge.lineTo(cx, aY);
    sideEdge.lineTo(EX + W, EY);
    const bd = 7;
    const rr = 9;
    const fb = Skia.PathBuilder.Make();
    fb.moveTo(EX + bd, EY + bd);
    fb.lineTo(EX + bd, EY + H - bd - rr);
    fb.quadTo(EX + bd, EY + H - bd, EX + bd + rr, EY + H - bd);
    fb.lineTo(EX + W - bd - rr, EY + H - bd);
    fb.quadTo(EX + W - bd, EY + H - bd, EX + W - bd, EY + H - bd - rr);
    fb.lineTo(EX + W - bd, EY + bd);
    return {
      ridges: ridges.build(),
      pearls,
      left,
      right,
      bottom,
      bEdge: bEdge.build(),
      bHi: bHi.build(),
      sideEdge: sideEdge.build(),
      foil: fb.build(),
      grain: makeGrain(EX, EY, W, H),
      latBack: makeLattice(EX, EY, W, H, 9),
      latFlap: makeLattice(EX, EY, W, FH, 9),
      clip: rrect(rect(EX, EY, W, H), 9, 9),
    };
  }, [R, EX, EY, H, W, FH, aY, cx]);

  // --- touch ---
  const root = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef({ x: 0, y: 0 });
  const g = useRef({ mode: 0, sx: 0, sy: 0, moved: 0, gx: 0, gy: 0 });
  const measure = useCallback(() => {
    root.current?.measureInWindow((x, y) => {
      origin.current = { x, y };
    });
  }, []);
  useEffect(() => {
    const id = setTimeout(measure, 60);
    return () => clearTimeout(id);
  }, [measure]);

  const onStart = (e: GestureResponderEvent) => {
    measure();
    const p = pt(e);
    const lx = p.x - origin.current.x;
    const ly = p.y - origin.current.y;
    const ph = phase.value;
    const d = g.current;
    d.moved = 0;
    d.sx = p.x;
    d.sy = p.y;
    d.mode = 0;
    if (ph === 0 || ph === 1) {
      if (lx < EX - 8 || lx > EX + W + 8 || ly < EY - 6 || ly > tipY + R * 1.4) return;
      d.mode = 1;
      if (ph === 0) holdT.value = 0;
      else holdT.value = pud.value > 0 ? -Math.log(1 - Math.min(0.89, pud.value) / 0.9) / 0.85 : 0;
      down.value = 1;
      phase.value = 1;
    } else if (ph === 2) {
      if (stampIn.value > 0.7 && Math.hypot(lx - srx.value, ly - sry.value) < Rs * 1.4) {
        d.mode = 3;
        d.gx = srx.value - lx;
        d.gy = sry.value - ly;
        stTX.value = srx.value;
        stTY.value = sry.value;
        stampAuto.value = 0;
        stampGrab.value = 1;
      }
    } else if (ph === 4 && Math.hypot(lx - cx, ly - cy) < R * 1.3) {
      d.mode = 2;
      crackT.value = 0;
    } else if (ph === 5 && bt.value > 2.4) {
      resetReq.value = 1;
    }
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (d.mode !== 2 && d.mode !== 3) return;
    const p = pt(e);
    const dx = p.x - d.sx;
    const dy = p.y - d.sy;
    const dist = Math.hypot(dx, dy);
    d.moved = Math.max(d.moved, dist);
    if (d.mode === 3) {
      stTX.value = p.x - origin.current.x + d.gx;
      stTY.value = p.y - origin.current.y + d.gy;
      return;
    }
    if (dist > 6) {
      crackAng.value = Math.atan2(dy, dx) + Math.PI / 2;
      crackT.value = Math.min(1, (dist - 6) / (R * 0.85));
      sdx.value = Math.max(-R * 0.25, Math.min(R * 0.25, dx * 0.15));
      sdy.value = Math.max(-R * 0.25, Math.min(R * 0.25, dy * 0.15));
      if (crackT.value >= 1) {
        d.mode = 0;
        sdx.value = 0;
        sdy.value = 0;
        breakReq.value = 1;
      }
    }
  };
  const onEnd = (e: GestureResponderEvent) => {
    const d = g.current;
    const cancelled = e.type === "touchcancel";
    if (d.mode === 1) {
      down.value = 0;
      releaseReq.value = 1;
    } else if (d.mode === 3) {
      stampGrab.value = 0;
      if (!cancelled) {
        if (d.moved < 8) stampAuto.value = 1;
        else dropReq.value = 1;
      }
    } else if (d.mode === 2) {
      sdx.value = 0;
      sdy.value = 0;
      if (d.moved < 8 && !cancelled) {
        crackAng.value = Math.PI / 2 + (Math.random() - 0.5) * 0.6;
        breakReq.value = 1;
      } else if (crackT.value > 0.6 && !cancelled) breakReq.value = 1;
      else crackT.value = 0;
    }
    d.mode = 0;
  };

  // --- colours ---
  const wax = color;
  const hi = mix(color, "#ffffff", 0.4);
  const light = mix(color, "#ffffff", 0.2);
  const mid = mix(color, "#ffffff", 0.08);
  const dark = mix(color, "#000000", 0.4);
  const deep = mix(color, "#000000", 0.62);
  const p0 = mix(paper, "#000000", 0.38);
  const p1 = mix(paper, "#000000", 0.2);
  const p3 = mix(paper, "#ffffff", 0.09);
  const p4 = mix(paper, "#ffffff", 0.18);
  const rd = R * 0.74;
  const B1 = "#f8e5a6";
  const B2 = "#dcae48";
  const B3 = "#a77a26";
  const B4 = "#6b4813";
  const flat = StyleSheet.flatten([{ width: CW, height: CH }, style]) as ViewStyle;
  const foilColors = ["#f6e2a0", "#b88a30", "#f9ebb5", "#9a6f1e", "#ecd07c", "#b88a30", "#f3dc92"];

  const grain = (
    <>
      <Points points={geom.grain.light} mode="points" style="stroke" strokeWidth={1.1} strokeCap="round" color="rgba(255,255,255,0.14)" />
      <Points points={geom.grain.dark} mode="points" style="stroke" strokeWidth={1.2} strokeCap="round" color="rgba(0,0,0,0.2)" />
      <Path path={geom.grain.fib} style="stroke" strokeWidth={0.6} color="rgba(255,255,255,0.075)" />
    </>
  );

  const body = (
    <>
      <Path path={blobPath}>
        <RadialGradient c={vec(-R * 0.3, -R * 0.35)} r={R * 1.6} colors={[light, wax, dark]} positions={[0, 0.5, 1]} />
      </Path>
      <Path path={blobPath} style="stroke" strokeWidth={1.6} color={deep} opacity={0.55} />
      {/* molten glow, gone once it cools */}
      <Path path={blobPath} color="rgb(255,120,50)" opacity={hotOp} />
      <Group opacity={artOp}>
        {/* ridged edge */}
        <Group transform={[{ translateX: 1 }, { translateY: 1.2 }]}>
          <Path path={geom.ridges} style="stroke" strokeWidth={2.7} strokeCap="round" color={deep} opacity={0.85} />
        </Group>
        <Group transform={[{ translateX: -1 }, { translateY: -1.2 }]}>
          <Path path={geom.ridges} style="stroke" strokeWidth={2.7} strokeCap="round" color={hi} opacity={0.75} />
        </Group>
        <Path path={geom.ridges} style="stroke" strokeWidth={2.4} strokeCap="round" color={wax} />
        {/* sunken field */}
        <Group clip={rrect(rect(-rd, -rd, rd * 2, rd * 2), rd, rd)}>
          <Circle cx={0} cy={0} r={rd} color={deep} />
          <Circle cx={2.2} cy={2.6} r={rd}>
            <RadialGradient c={vec(R * 0.1, R * 0.1)} r={rd * 1.2} colors={[mid, wax, dark]} positions={[0, 0.65, 1]} />
          </Circle>
        </Group>
        <Circle cx={0} cy={0} r={rd + 0.5} style="stroke" strokeWidth={1.8}>
          <LinearGradient start={vec(-rd, -rd)} end={vec(rd, rd)} colors={["rgba(255,255,255,0)", "rgba(255,255,255,0)", hi]} positions={[0, 0.45, 1]} />
        </Circle>
        {/* raised ring */}
        <Circle cx={1.1} cy={1.3} r={R * 0.55} style="stroke" strokeWidth={2.6} color={deep} opacity={0.85} />
        <Circle cx={-1} cy={-1.1} r={R * 0.55} style="stroke" strokeWidth={2.6} color={hi} opacity={0.8} />
        <Circle cx={0} cy={0} r={R * 0.55} style="stroke" strokeWidth={2.4} color={mid} />
        {/* pearls */}
        <Group transform={[{ translateX: 1 }, { translateY: 1.2 }]}>
          <Points points={geom.pearls} mode="points" style="stroke" strokeWidth={4.2} strokeCap="round" color={deep} opacity={0.85} />
        </Group>
        <Group transform={[{ translateX: -0.9 }, { translateY: -1 }]}>
          <Points points={geom.pearls} mode="points" style="stroke" strokeWidth={4.2} strokeCap="round" color={hi} opacity={0.8} />
        </Group>
        <Points points={geom.pearls} mode="points" style="stroke" strokeWidth={3.8} strokeCap="round" color={mid} />
      </Group>
      {/* wet shine while it is liquid, fading to matte as it cools */}
      <Group opacity={glossOp}>
        <Oval x={-R * 0.58} y={-R * 0.6} width={R * 0.6} height={R * 0.3} color="rgba(255,255,255,0.6)">
          <Blur blur={2.5} />
        </Oval>
        <Oval x={R * 0.2} y={R * 0.35} width={R * 0.35} height={R * 0.12} color="rgba(255,255,255,0.28)">
          <Blur blur={2} />
        </Oval>
      </Group>
      <Path path={blobPath} color="#000000" opacity={matteOp} />
      <Group opacity={sheenOp}>
        <Path path={blobPath}>
          <LinearGradient start={vec(-R, -R)} end={vec(R, R)} colors={["rgba(255,255,255,0.22)", "rgba(255,255,255,0)", "rgba(0,0,0,0.2)"]} positions={[0, 0.5, 1]} />
        </Path>
      </Group>
      {/* cracks */}
      <Path path={crackPath} style="stroke" strokeWidth={2.4} strokeJoin="round" strokeCap="round" color="rgba(20,0,0,0.85)" />
      <Group transform={[{ translateX: -0.9 }, { translateY: -0.9 }]}>
        <Path path={crackPath} style="stroke" strokeWidth={1} strokeJoin="round" color="rgba(255,200,190,0.45)" />
      </Group>
    </>
  );

  return (
    <View
      ref={root}
      style={flat}
      onLayout={measure}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      {/* ---------- back of the envelope: shadows, patterned lining, flap lying back ---------- */}
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <RoundedRect x={EX + 2} y={EY + 22} width={W - 4} height={H} r={14} color="rgba(0,0,0,0.5)">
          <Blur blur={24} />
        </RoundedRect>
        <RoundedRect x={EX} y={EY + 9} width={W} height={H} r={10} color="rgba(0,0,0,0.42)">
          <Blur blur={9} />
        </RoundedRect>
        <RoundedRect x={EX} y={EY + 2} width={W} height={H} r={9} color="rgba(0,0,0,0.5)">
          <Blur blur={2.5} />
        </RoundedRect>
        <Group clip={geom.clip}>
          <RoundedRect x={EX} y={EY} width={W} height={H} r={9}>
            <LinearGradient start={vec(0, EY)} end={vec(0, EY + H)} colors={["#d4c398", "#ece0c2", "#e2d2aa"]} />
          </RoundedRect>
          <Path path={geom.latBack} style="stroke" strokeWidth={0.7} color="rgba(140,108,48,0.34)" />
          <Path path={geom.latBack} style="stroke" strokeWidth={0.4} color="rgba(255,250,230,0.5)" transform={[{ translateX: 4.5 }]} />
          <Path path={geom.grain.fib} style="stroke" strokeWidth={0.6} color="rgba(120,90,40,0.12)" />
          <RoundedRect x={EX} y={EY} width={W} height={H * 0.5}>
            <LinearGradient start={vec(0, EY)} end={vec(0, EY + H * 0.5)} colors={["rgba(35,24,6,0.55)", "rgba(35,24,6,0)"]} />
          </RoundedRect>
          <RoundedRect x={EX} y={EY} width={W} height={H}>
            <LinearGradient start={vec(EX, 0)} end={vec(EX + W, 0)} colors={["rgba(35,24,6,0.35)", "rgba(35,24,6,0)", "rgba(35,24,6,0)", "rgba(35,24,6,0.35)"]} positions={[0, 0.14, 0.86, 1]} />
          </RoundedRect>
        </Group>
        {/* the flap, once it has gone past vertical: its lining side faces us */}
        <Group opacity={flapBackOp}>
          <Group clip={flapPath}>
            <Group transform={flapBackTf}>
              <RoundedRect x={EX} y={EY} width={W} height={FH}>
                <LinearGradient start={vec(0, EY)} end={vec(0, EY + FH)} colors={["#e6d8b4", "#d3c196"]} />
              </RoundedRect>
              <Path path={geom.latFlap} style="stroke" strokeWidth={0.7} color="rgba(140,108,48,0.38)" />
            </Group>
            <Path path={flapPath} color="#1c1004" opacity={flapBackShade} />
          </Group>
          <Path path={flapPath} style="stroke" strokeWidth={1.6} strokeJoin="round" color={p1} />
          <Path path={flapPath} style="stroke" strokeWidth={0.7} strokeJoin="round" color="rgba(255,255,255,0.22)" />
        </Group>
      </Canvas>

      {/* ---------- the letter, inside the pocket ---------- */}
      <Letter left={LX} top={LTOP} w={LW} h={LH} u={u} label={label} heading={heading} message={message} detail={detail} signature={signature} anim={letterBack} />

      {/* ---------- front of the envelope, flap, seal, stick, stamp ---------- */}
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Group clip={geom.clip}>
          {/* the two side flaps */}
          <Path path={geom.left}>
            <LinearGradient start={vec(EX, 0)} end={vec(cx, 0)} colors={[p3, paper, p1]} positions={[0, 0.55, 1]} />
          </Path>
          <Path path={geom.right}>
            <LinearGradient start={vec(EX + W, 0)} end={vec(cx, 0)} colors={[paper, p1, p0]} positions={[0, 0.55, 1]} />
          </Path>
          <Path path={geom.sideEdge} style="stroke" strokeWidth={0.8} color="rgba(0,0,0,0.35)" />
          {/* bottom flap lies over them: soft contact shadow, then paper, then a crisp edge */}
          <Path path={geom.bEdge} style="stroke" strokeWidth={7} strokeJoin="round" color="rgba(0,0,0,0.5)">
            <Blur blur={4} />
          </Path>
          <Path path={geom.bottom}>
            <LinearGradient start={vec(0, aY)} end={vec(0, EY + H)} colors={[paper, p3, p4]} positions={[0, 0.6, 1]} />
          </Path>
          <Path path={geom.bHi} style="stroke" strokeWidth={1.1} strokeJoin="round" color="rgba(255,255,255,0.28)" transform={[{ translateY: -0.8 }]} />
          <Path path={geom.bHi} style="stroke" strokeWidth={0.7} strokeJoin="round" color="rgba(0,0,0,0.5)" transform={[{ translateY: 0.6 }]} />
          {grain}
          {/* paper rolls off at the sides, catches light at the top */}
          <RoundedRect x={EX} y={EY} width={W} height={H}>
            <LinearGradient start={vec(EX, 0)} end={vec(EX + W, 0)} colors={["rgba(0,0,0,0.3)", "rgba(0,0,0,0)", "rgba(0,0,0,0)", "rgba(0,0,0,0.34)"]} positions={[0, 0.12, 0.88, 1]} />
          </RoundedRect>
          <RoundedRect x={EX} y={EY + H * 0.5} width={W} height={H * 0.5}>
            <LinearGradient start={vec(0, EY + H * 0.5)} end={vec(0, EY + H)} colors={["rgba(0,0,0,0)", "rgba(0,0,0,0.26)"]} />
          </RoundedRect>
          {/* gold foil frame */}
          <Path path={geom.foil} style="stroke" strokeWidth={1.3} strokeJoin="round" strokeCap="round">
            <LinearGradient start={vec(EX, EY)} end={vec(EX + W, EY + H)} colors={foilColors} />
          </Path>

          {/* the flap, front face */}
          <Group opacity={flapFrontOp}>
            <Path path={flapPath} color="rgba(0,0,0,0.42)" transform={[{ translateY: 9 }]}>
              <Blur blur={8} />
            </Path>
            <Path path={flapPath} color="rgba(0,0,0,0.6)" transform={[{ translateY: 2 }]}>
              <Blur blur={2} />
            </Path>
            <Path path={flapPath}>
              <LinearGradient start={vec(0, EY)} end={vec(0, tipY)} colors={[p4, p3, paper]} positions={[0, 0.45, 1]} />
            </Path>
            <Group clip={flapPath}>
              {grain}
              <Path path={flapPath}>
                <LinearGradient start={vec(EX, EY)} end={vec(EX + W, tipY)} colors={["rgba(255,255,255,0.1)", "rgba(255,255,255,0)", "rgba(0,0,0,0.18)"]} positions={[0, 0.5, 1]} />
              </Path>
              {/* fold crease at the top edge: shadow below it */}
              <RoundedRect x={EX} y={EY} width={W} height={9}>
                <LinearGradient start={vec(0, EY)} end={vec(0, EY + 9)} colors={["rgba(0,0,0,0.42)", "rgba(0,0,0,0)"]} />
              </RoundedRect>
              <RoundedRect x={EX} y={EY} width={W} height={1.4} color="rgba(255,255,255,0.3)" />
            </Group>
            <Group opacity={flapFoilOp}>
              <Path path={flapFoil} style="stroke" strokeWidth={1.3} strokeJoin="round" strokeCap="round">
                <LinearGradient start={vec(EX, EY)} end={vec(EX + W, EY + H)} colors={foilColors} />
              </Path>
            </Group>
            {/* paper edge catching light along the V */}
            <Path path={flapPath} style="stroke" strokeWidth={1} strokeJoin="round">
              <LinearGradient start={vec(EX, EY)} end={vec(EX + W, tipY)} colors={["rgba(255,255,255,0.34)", "rgba(255,255,255,0.1)", "rgba(0,0,0,0.5)"]} positions={[0, 0.5, 1]} />
            </Path>
            <Path path={flapPath} color="#050912" opacity={flapFrontShade} />
          </Group>
        </Group>
        {/* soft rim around the whole envelope */}
        <RoundedRect x={EX + 0.5} y={EY + 0.5} width={W - 1} height={H - 1} r={9} style="stroke" strokeWidth={1}>
          <LinearGradient start={vec(0, EY)} end={vec(0, EY + H)} colors={["rgba(255,255,255,0.22)", "rgba(255,255,255,0.03)", "rgba(0,0,0,0.5)"]} />
        </RoundedRect>

        {/* where the stamp has to go */}
        <Path path={ringPath} style="stroke" strokeWidth={1.4} color="#ecd27e" opacity={ringOp}>
          <DashPathEffect intervals={[5, 6]} />
        </Path>

        {/* seal shadow */}
        <Group transform={shadowTf} opacity={shadowOp}>
          <Path path={blobPath} color="#000000">
            <Blur blur={4} />
          </Path>
        </Group>
        {/* the seal, whole */}
        <Group transform={wholeTf} opacity={wholeOp}>
          {body}
        </Group>
        {/* the seal, in halves */}
        <Group clip={clip0} opacity={halfOp}>
          <Group transform={half0Tf}>{body}</Group>
        </Group>
        <Group clip={clip1} opacity={halfOp}>
          <Group transform={half1Tf}>{body}</Group>
        </Group>

        {/* the stick of wax, its glowing tip, a drip */}
        <Group transform={stickTf}>
          <RoundedRect x={cx - 11} y={tipTop - 150} width={22} height={150} r={11}>
            <LinearGradient start={vec(cx - 11, 0)} end={vec(cx + 11, 0)} colors={[dark, wax, hi, wax, deep]} positions={[0, 0.3, 0.45, 0.7, 1]} />
          </RoundedRect>
        </Group>
        <Group opacity={emberOp}>
          <Circle cx={cx} cy={tipTop - 2} r={16}>
            <RadialGradient c={vec(cx, tipTop - 2)} r={16} colors={["rgba(255,200,120,0.95)", "rgba(255,110,40,0.45)", "rgba(255,80,20,0)"]} positions={[0, 0.45, 1]} />
          </Circle>
        </Group>
        <Group opacity={dropOp}>
          <Path path={dropPath}>
            <LinearGradient start={vec(cx - 6, 0)} end={vec(cx + 6, 0)} colors={[mid, wax, dark]} />
          </Path>
        </Group>

        {/* the brass signet */}
        <Group transform={stampTf} opacity={stampOp}>
          <Group transform={stampShTf} opacity={stampShOp}>
            <Circle cx={0} cy={0} r={Rs} color="#000000">
              <Blur blur={stampShBlur} />
            </Circle>
            <Path path={handlePath} style="stroke" strokeWidth={Rs * 0.5} strokeCap="round" color="#000000">
              <Blur blur={stampShBlur} />
            </Path>
          </Group>
          {/* handle */}
          <Path path={handlePath} style="stroke" strokeWidth={Rs * 0.52} strokeCap="round" color={B4} />
          <Path path={handlePath} style="stroke" strokeWidth={Rs * 0.4} strokeCap="round" color={B3} transform={[{ translateX: -Rs * 0.03 }, { translateY: -Rs * 0.04 }]} />
          <Path path={handlePath} style="stroke" strokeWidth={Rs * 0.16} strokeCap="round" color={B1} opacity={0.9} transform={[{ translateX: -Rs * 0.09 }, { translateY: -Rs * 0.11 }]} />
          <Path path={ringsPath} style="stroke" strokeWidth={2.6} strokeCap="round" color="#4a3109" />
          <Path path={ringsPath} style="stroke" strokeWidth={1} strokeCap="round" color={B1} transform={[{ translateX: -1 }, { translateY: -1 }]} />
          <Group transform={knobTf}>
            <Circle cx={0} cy={0} r={Rs * 0.31} color={B4} />
            <Circle cx={0} cy={0} r={Rs * 0.29}>
              <RadialGradient c={vec(-Rs * 0.1, -Rs * 0.12)} r={Rs * 0.4} colors={[B1, B2, B3]} positions={[0, 0.5, 1]} />
            </Circle>
          </Group>
          {/* the face of the die */}
          <Circle cx={0} cy={0} r={Rs}>
            <RadialGradient c={vec(-Rs * 0.35, -Rs * 0.4)} r={Rs * 1.7} colors={[B1, B2, B3, B4]} positions={[0, 0.38, 0.78, 1]} />
          </Circle>
          <Circle cx={0} cy={0} r={Rs - 1.2} style="stroke" strokeWidth={2}>
            <LinearGradient start={vec(-Rs, -Rs)} end={vec(Rs, Rs)} colors={["rgba(255,248,210,0.95)", "rgba(255,248,210,0)", "rgba(40,22,0,0.75)"]} positions={[0, 0.5, 1]} />
          </Circle>
          <Group transform={[{ scale: Rs / R }]}>
            <Path path={geom.ridges} style="stroke" strokeWidth={2.2} strokeCap="round" color="#5a3b0c" opacity={0.75} transform={[{ translateX: 0.9 }, { translateY: 1 }]} />
            <Path path={geom.ridges} style="stroke" strokeWidth={1.8} strokeCap="round" color={B1} opacity={0.65} transform={[{ translateX: -0.6 }, { translateY: -0.7 }]} />
          </Group>
          <Circle cx={0} cy={0} r={Rs * 0.78}>
            <LinearGradient start={vec(-Rs * 0.6, -Rs * 0.6)} end={vec(Rs * 0.6, Rs * 0.6)} colors={["#6e4c14", "#a97d2c", "#c79a3e"]} />
          </Circle>
          <Circle cx={0} cy={0} r={Rs * 0.78} style="stroke" strokeWidth={1.6}>
            <LinearGradient start={vec(-Rs, -Rs)} end={vec(Rs, Rs)} colors={["rgba(40,22,0,0.85)", "rgba(40,22,0,0)", "rgba(255,240,190,0.85)"]} positions={[0, 0.5, 1]} />
          </Circle>
          <Circle cx={0.8} cy={0.9} r={Rs * 0.55} style="stroke" strokeWidth={2} color={B1} opacity={0.7} />
          <Circle cx={-0.5} cy={-0.6} r={Rs * 0.55} style="stroke" strokeWidth={2} color="#4a3109" opacity={0.9} />
          <Group transform={[{ scale: Rs / R }]}>
            <Points points={geom.pearls} mode="points" style="stroke" strokeWidth={3.6} strokeCap="round" color={B1} opacity={0.7} transform={[{ translateX: 0.8 }, { translateY: 0.9 }]} />
            <Points points={geom.pearls} mode="points" style="stroke" strokeWidth={3.4} strokeCap="round" color="#4a3109" />
          </Group>
          <Oval x={-Rs * 0.75} y={-Rs * 0.82} width={Rs * 0.9} height={Rs * 0.34} color="rgba(255,250,215,0.4)">
            <Blur blur={3.5} />
          </Oval>
        </Group>
      </Canvas>

      {/* the monogram, embossed (text can't live in the canvas on every platform) */}
      <View pointerEvents="none" style={{ position: "absolute", left: cx, top: cy, width: 0, height: 0 }}>
        <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }, wholeStyle]}>
          <Mono label={label} R={R} base={mid} hi={hi} deep={deep} />
        </Animated.View>
      </View>
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }}>
        <HalfMono s={1} R={R} label={label} hv={hv} halfOp={halfOp} ang={crackAng} base={mid} hi={hi} deep={deep} />
        <HalfMono s={-1} R={R} label={label} hv={hv} halfOp={halfOp} ang={crackAng} base={mid} hi={hi} deep={deep} />
      </View>
      {/* the monogram engraved (mirrored, as on a real die) on the stamp */}
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }}>
        <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }, stampTextStyle]}>
          <Mono label={label} R={Rs} base="#4a3109" hi="#f3d98c" deep="#2e1d05" mirror />
        </Animated.View>
      </View>

      {/* the letter, brought to the front once it has cleared the pocket */}
      <Letter left={LX} top={LTOP} w={LW} h={LH} u={u} label={label} heading={heading} message={message} detail={detail} signature={signature} anim={letterFrontStyle} />

      <View pointerEvents="none" style={[styles.hintWrap, { top: zoneTop + 8, left: PAD, width: W }]}>
        <Text style={styles.hint}>{hintText}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  hintWrap: { position: "absolute", alignItems: "center" },
  hint: { color: "#a8956a", fontSize: 11, letterSpacing: 1.2, textTransform: "uppercase", fontWeight: "600" },
});
