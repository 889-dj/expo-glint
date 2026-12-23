import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, Text, TextInput, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Circle,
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
import { useHaptics } from "./use-haptics";

/**
 * WaxSeal — an envelope you seal with real wax. Press and hold: a stick of
 * sealing wax comes down, glows at the tip and drips; a puddle spreads on the
 * flap with a ragged, gooey edge and a tongue that creeps downhill. Let go and
 * the die stamps: the puddle squashes flat, the wax squeezes out past the rim,
 * and the imprint comes up in relief (ridged edge, sunken field, raised ring,
 * pearls and monogram, each lit from the top left). Then it just sits there.
 * Tap it, or drag across it, to break it: a crack runs through the wax, the
 * two halves come apart, tumble away, and the flap opens.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type WaxSealProps = {
  /** Wax colour. */
  color?: string;
  /** Initials stamped into the seal (1 to 3 characters). */
  label?: string;
  /** Called when the seal is stamped. */
  onSealed?: () => void;
  /** Called when the seal is broken. */
  onOpen?: () => void;
  /** Close the envelope again a few seconds after it opens. */
  autoReset?: boolean;
  /** Width of the envelope in px. */
  size?: number;
  /** The message written on the letter inside. */
  message?: string;
  /** Heading on the letter. */
  heading?: string;
  /** Signature at the bottom of the letter. */
  signature?: string;
  /** Show the little prompt under the envelope where people type the message and seal initials. */
  editable?: boolean;
  /** Feel the drips, the stamp and the seal cracking. */
  haptics?: boolean;
  onMessageChange?: (text: string) => void;
  onLabelChange?: (text: string) => void;
  style?: StyleProp<ViewStyle>;
};

const M = 44; // points on the wax outline
const MIN_STAMP = 0.42; // smallest puddle that can still be stamped
const RESET_AT = 9; // seconds after breaking before the envelope closes again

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

const SERIF = Platform.select({ ios: "Georgia", android: "serif", default: "Georgia, 'Times New Roman', serif" });

function Mono({ label, R, base, hi, deep }: { label: string; R: number; base: string; hi: string; deep: string }) {
  const len = Math.max(1, Math.min(3, label.length));
  const fs = R * (len === 1 ? 0.8 : len === 2 ? 0.62 : 0.46);
  const layer = (dx: number, dy: number, c: string) => (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { transform: [{ translateX: dx }, { translateY: dy }] }]}>
      <Text style={{ color: c, fontSize: fs, fontFamily: SERIF, fontWeight: "700", fontStyle: "italic", letterSpacing: len > 1 ? -0.5 : 0 }}>{label}</Text>
    </View>
  );
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: -R, top: -R, width: R * 2, height: R * 2 }}>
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

const SCRIPT = Platform.select({ ios: "Snell Roundhand", android: "cursive", default: "'Snell Roundhand', 'Segoe Script', 'Brush Script MT', cursive" });

function LetterCard({ w, h, label, heading, message, signature }: { w: number; h: number; label: string; heading: string; message: string; signature: string }) {
  const u = w / 240;
  const gold = "rgba(160,124,48,0.75)";
  return (
    <View
      style={{
        width: w,
        height: h,
        borderRadius: 5 * u,
        backgroundColor: "#f8f0dc",
        overflow: "hidden",
        alignItems: "center",
        elevation: 6,
        shadowColor: "#000",
        shadowOpacity: 0.4,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 6 },
      }}
    >
      <View style={{ position: "absolute", left: 7 * u, top: 7 * u, right: 7 * u, bottom: 7 * u, borderWidth: 0.9, borderColor: gold, borderRadius: 3 * u }} />
      <View style={{ position: "absolute", left: 10 * u, top: 10 * u, right: 10 * u, bottom: 10 * u, borderWidth: 0.5, borderColor: "rgba(160,124,48,0.4)", borderRadius: 2 * u }} />
      <View style={{ marginTop: 17 * u, width: 26 * u, height: 26 * u, borderRadius: 13 * u, borderWidth: 1, borderColor: gold, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: "#9a7426", fontSize: 10 * u, fontFamily: SERIF, fontStyle: "italic", fontWeight: "700" }}>{label}</Text>
      </View>
      <Text style={{ marginTop: 7 * u, color: "#2a2012", fontSize: 16 * u, fontFamily: SERIF, fontWeight: "700" }}>{heading}</Text>
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 5 * u }}>
        <View style={{ width: 34 * u, height: 1, backgroundColor: gold }} />
        <View style={{ width: 5 * u, height: 5 * u, marginHorizontal: 5 * u, backgroundColor: "#a07c30", transform: [{ rotate: "45deg" }] }} />
        <View style={{ width: 34 * u, height: 1, backgroundColor: gold }} />
      </View>
      <Text
        numberOfLines={5}
        style={{ marginTop: 8 * u, paddingHorizontal: 22 * u, color: "#3a2d14", fontSize: 14.5 * u, lineHeight: 19 * u, fontFamily: SCRIPT, fontStyle: "italic", textAlign: "center" }}
      >
        {message}
      </Text>
      <View style={{ position: "absolute", bottom: 14 * u, alignItems: "center" }}>
        <Text style={{ color: "#1d3166", fontSize: 18 * u, fontFamily: SCRIPT, fontStyle: "italic" }}>{signature}</Text>
        <View style={{ width: 70 * u, height: 1, backgroundColor: "rgba(29,49,102,0.45)", marginTop: 1 }} />
      </View>
    </View>
  );
}

const HINTS = ["Press and hold to pour wax", "Keep holding to pour more", "", "Tap or drag the seal to open", "Opened", "Opened", "Drag the stamp onto the wax"];

export function WaxSeal({
  color = "#b3202a",
  label = "RW",
  onSealed,
  onOpen,
  autoReset = true,
  size = 280,
  message = "Join us for an evening of candlelight, music and good company.",
  heading = "You're invited",
  signature = "With love",
  editable = true,
  haptics = true,
  onMessageChange,
  onLabelChange,
  style,
}: WaxSealProps) {
  const buzz = useHaptics(haptics);
  const [msg, setMsg] = useState(message);
  const [ini, setIni] = useState(label);
  useEffect(() => setMsg(message), [message]);
  useEffect(() => setIni(label), [label]);
  const W = size;
  const H = Math.round(size * 0.7);
  const PAD = 16;
  const OY = Math.round(H * 0.5 + 10); // room above the envelope for the wax stick and the open flap
  const CW = W + PAD * 2;
  const CH = OY + H + PAD * 2 + 26;
  const R = Math.round(size * 0.15);
  const cx = CW / 2;
  const cy = PAD + Math.round(H * 0.5);
  const tipTop = cy - Math.round(R * 2.05); // where the stick's tip hovers
  const restX = PAD + W * 0.78; // where the stamp waits
  const restY = PAD + H * 0.72;
  const rs = R * 0.86; // stamp radius
  const ARR = autoReset;

  const cbs = useRef({ onSealed, onOpen });
  cbs.current = { onSealed, onOpen };
  const fireSealed = useCallback(() => cbs.current.onSealed?.(), []);
  const fireOpen = useCallback(() => cbs.current.onOpen?.(), []);
  const [hintPhase, setHintPhase] = useState(0);

  // --- state (UI thread owns it; the touch handlers only set the request flags) ---
  const phase = useSharedValue(0); // 0 idle, 1 melting, 2 stamping, 3 sealed, 4 broken
  const down = useSharedValue(0);
  const releaseReq = useSharedValue(0);
  const breakReq = useSharedValue(0);
  const resetReq = useSharedValue(0);
  const holdT = useSharedValue(0);
  const pud = useSharedValue(0);
  const enough = useSharedValue(false); // puddle is big enough to stamp
  const stT = useSharedValue(0);
  const sealS = useSharedValue(1);
  const sealV = useSharedValue(0);
  const fired = useSharedValue(0);
  const frozen = useSharedValue(0);
  const crack = useSharedValue(0);
  const crackT = useSharedValue(0);
  const crackAng = useSharedValue(Math.PI / 2);
  const bt = useSharedValue(0);
  const open = useSharedValue(0);
  const stick = useSharedValue(0);
  const dc = useSharedValue(0);
  const bump = useSharedValue(0);
  const clk = useSharedValue(0);
  const sox = useSharedValue(0);
  const soy = useSharedValue(0);
  const soxv = useSharedValue(0);
  const soyv = useSharedValue(0);
  const sdx = useSharedValue(0);
  const sdy = useSharedValue(0);
  const lastRep = useSharedValue(0);
  const molten = useSharedValue(0);
  const lt = useSharedValue(0);
  const stX = useSharedValue(0);
  const stY = useSharedValue(0);
  const stIn = useSharedValue(0);
  const stLift = useSharedValue(0);
  const stGrab = useSharedValue(0);
  const stTX = useSharedValue(0);
  const stTY = useSharedValue(0);
  const pressReq = useSharedValue(0);
  const stOp = useSharedValue(0);
  // outputs
  const blob = useSharedValue<number[]>(useMemo(() => blobPts(R, 0.02, 0, 0, 0, 0, 0, 0), [R]));
  const drop = useSharedValue<number[]>([0, 0, 0, 0]); // y, radius, tail, visible
  const hv = useSharedValue<number[]>([0, 0, 0, 0, 0, 0]); // tx, ty, rot for each half
  const halfOp = useSharedValue(0);
  const wholeOp = useSharedValue(0);
  const artOp = useSharedValue(0);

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
      if (ph >= 4) {
        ph = 0;
        crack.value = 0;
        crackT.value = 0;
        pud.value = 0;
        holdT.value = 0;
        molten.value = 0;
      }
    }

    // --- phase logic ---
    if (ph === 1) {
      if (isDown) {
        holdT.value += dt;
        pud.value = 0.9 * (1 - Math.exp(-holdT.value * 0.85));
        if (!enough.value && pud.value >= MIN_STAMP) runOnJS(buzz)("light");
      } else if (rel && pud.value >= MIN_STAMP && molten.value === 0) {
        // step 1 is done: the wax stays molten and the stamp comes in
        molten.value = 1;
        stIn.value = 0;
        stX.value = restX + 70;
        stY.value = restY;
        stTX.value = restX;
        stTY.value = restY;
        stGrab.value = 0;
        stLift.value = 0;
        pressReq.value = 0;
      } else if (!isDown && molten.value === 0) {
        pud.value -= dt * 1.8;
        if (pud.value <= 0.02) {
          pud.value = 0;
          holdT.value = 0;
          ph = 0;
        }
      }
      if (molten.value === 1 && pressReq.value === 1) {
        // step 2: the stamp was pressed onto the wax
        pressReq.value = 0;
        molten.value = 0;
        stX.value = cx;
        stY.value = cy;
        ph = 2;
        stT.value = 0;
        fired.value = 0;
        sealS.value = 1;
        sealV.value = -2.6;
        frozen.value = 0;
      }
    }
    if (ph === 2) {
      stT.value = Math.min(1, stT.value + dt / 0.6);
      if (fired.value === 0 && stT.value > 0.3) {
        fired.value = 1;
        runOnJS(buzz)("heavy");
        runOnJS(fireSealed)();
      }
      if (stT.value >= 1) ph = 3;
    }
    if (ph === 3) {
      if (breakReq.value === 1) {
        breakReq.value = 0;
        ph = 4;
        bt.value = 0;
        crack.value = 1;
        runOnJS(buzz)("medium");
        runOnJS(fireOpen)();
      } else {
        crack.value += (crackT.value - crack.value) * Math.min(1, dt * (crackT.value > crack.value ? 28 : 7));
      }
    } else {
      breakReq.value = 0;
    }
    if (ph === 4) {
      bt.value += dt;
      if (ARR && bt.value > RESET_AT) {
        ph = 0;
        crack.value = 0;
        crackT.value = 0;
        pud.value = 0;
        holdT.value = 0;
        molten.value = 0;
      }
    }
    enough.value = pud.value >= MIN_STAMP;
    // --- the stamp ---
    if (ph === 1 && molten.value === 1) {
      stIn.value = Math.min(1, stIn.value + dt / 0.55);
      const tx = stGrab.value === 1 ? stTX.value : restX;
      const ty = stGrab.value === 1 ? stTY.value : restY;
      const kk = Math.min(1, dt * (stGrab.value === 1 ? 24 : 8));
      stX.value += (tx - stX.value) * kk;
      stY.value += (ty - stY.value) * kk;
      stLift.value += ((stGrab.value === 1 ? 1 : 0) - stLift.value) * Math.min(1, dt * 10);
      stOp.value = stIn.value;
    } else if (ph === 2) {
      stX.value = cx;
      stY.value = cy;
      stLift.value += ((stT.value > 0.35 ? 1 : 0) - stLift.value) * Math.min(1, dt * 12);
      stOp.value = 1 - smooth(0.4, 0.7, stT.value);
    } else {
      stOp.value = 0;
    }
    phase.value = ph;
    const code = ph === 1 && molten.value === 1 ? 6 : ph;
    if (code !== lastRep.value) {
      lastRep.value = code;
      runOnJS(setHintPhase)(code);
    }

    // --- springs: seal thump and the shake while you drag ---
    sealV.value += (240 * (1 - sealS.value) - 13 * sealV.value) * dt;
    sealS.value += sealV.value * dt;
    const tgx = ph === 3 ? sdx.value : 0;
    const tgy = ph === 3 ? sdy.value : 0;
    soxv.value += (260 * (tgx - sox.value) - 14 * soxv.value) * dt;
    soyv.value += (260 * (tgy - soy.value) - 14 * soyv.value) * dt;
    sox.value += soxv.value * dt;
    soy.value += soyv.value * dt;

    open.value += ((ph >= 4 ? 1 : 0) - open.value) * Math.min(1, dt * 3.6);
    if (ph >= 4) lt.value = Math.min(1, lt.value + dt / 2.1);
    else lt.value = Math.max(0, lt.value - dt / 0.5);
    stick.value += ((ph === 1 && molten.value === 0 && (isDown || pud.value > 0.05) ? 1 : 0) - stick.value) * Math.min(1, dt * 7);
    bump.value *= Math.exp(-dt * 5);

    // --- drops from the stick ---
    const landY = cy - pud.value * R * 0.8;
    const tipY = tipTop - (1 - stick.value) * 140;
    if (ph === 1 && isDown && stick.value > 0.7) {
      dc.value += dt / 0.85;
      if (dc.value >= 1) {
        dc.value = 0;
        bump.value = 1;
        runOnJS(buzz)("tick");
      }
      const d = dc.value;
      if (d < 0.55) {
        const r = 2 + 3.6 * Math.pow(d / 0.55, 0.7);
        drop.value = [tipY + r * 0.7, r, 3 * (d / 0.55), 1];
      } else {
        const u = (d - 0.55) / 0.45;
        const r = 5.6 * (1 - 0.25 * u);
        const y = tipY + 4 + (landY - tipY - 10) * u * u;
        drop.value = [y, r, Math.min(y - r - tipY, 10 + 8 * u), 1];
      }
    } else {
      dc.value = 0;
      if (drop.value[3] !== 0) drop.value = [0, 0, 0, 0];
    }

    // --- the wax ---
    let ease = 1;
    if (ph <= 2) ease = ph === 2 ? 1 - Math.pow(1 - Math.min(1, stT.value / 0.55), 3) : 0;
    const rad = ph === 1 ? pud.value : ph === 2 ? pud.value + (0.98 - pud.value) * ease : 0.98;
    const loose = ph === 1 ? 1 : ph === 2 ? 1 - ease : 0;
    const lobe = 0.2 * (1 - pud.value / 0.9);
    const tongue = smooth(0.9, 2.4, holdT.value);
    let flash = 0;
    if (ph === 2) {
      const s = stT.value;
      flash = s < 0.3 ? s / 0.3 : 0.55 + 0.45 * (1 - Math.min(1, (s - 0.3) / 0.5));
    } else if (ph >= 3) flash = 0.55;
    if (ph >= 1 && ph <= 3 && !(ph === 3 && frozen.value === 1 && Math.abs(sealS.value - 1) < 0.001)) {
      blob.value = blobPts(R, Math.max(0.02, rad), t, loose, lobe, tongue, flash, bump.value);
      if (ph === 3) frozen.value = 1;
    }
    wholeOp.value = ph >= 1 && ph <= 3 ? Math.min(1, pud.value * 10 + (ph > 1 ? 1 : 0)) : 0;
    artOp.value = ph <= 1 ? 0 : ph === 2 ? smooth(0.2, 0.6, stT.value) : ph === 3 ? 1 : 1;

    // --- the two halves ---
    if (ph === 4) {
      const b = bt.value;
      const e = 1 - Math.exp(-b * 4.2);
      const D = R * 0.6;
      const ang = crackAng.value;
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);
      const fall = Math.pow(Math.max(0, b - 0.3), 2) * R * 3.4;
      const spin = 0.5 * e + 0.4 * Math.max(0, b - 0.3);
      hv.value = [
        cx + nx * D * e + sox.value,
        cy + ny * D * e + fall * 1.1 + soy.value,
        spin * 0.9,
        cx - nx * D * e - sox.value,
        cy - ny * D * e + fall,
        -spin,
      ];
      halfOp.value = 1 - smooth(1.5, 2.4, b);
    } else {
      halfOp.value = 0;
    }
  });

  const hint = HINTS[hintPhase] ?? "";

  // --- derived drawing values ---
  const blobPath = useDerivedValue(() => closedPath(blob.value));
  const wholeTf = useDerivedValue(() => [{ translateX: cx + sox.value }, { translateY: cy + soy.value }, { scale: sealS.value }]);
  const shadowTf = useDerivedValue(() => [{ translateX: cx + 3 + sox.value }, { translateY: cy + 5 + soy.value }, { scale: sealS.value }]);
  const shadowOp = useDerivedValue(() => 0.42 * Math.max(wholeOp.value, halfOp.value * 0.6));
  const half0Tf = useDerivedValue(() => [{ translateX: hv.value[0] }, { translateY: hv.value[1] }, { rotate: hv.value[2] }]);
  const half1Tf = useDerivedValue(() => [{ translateX: hv.value[3] }, { translateY: hv.value[4] }, { rotate: hv.value[5] }]);
  const clip0 = useDerivedValue(() => halfClip(1, R, hv.value[0], hv.value[1], hv.value[2], crackAng.value));
  const clip1 = useDerivedValue(() => halfClip(-1, R, hv.value[3], hv.value[4], hv.value[5], crackAng.value));
  const wetOp = useDerivedValue(() => 1 - artOp.value);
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
  const stTf = useDerivedValue(() => [{ translateX: stX.value }, { translateY: stY.value }, { scale: 1 + 0.14 * stLift.value }]);
  const stShadowTf = useDerivedValue(() => [{ translateX: 3 + 9 * stLift.value }, { translateY: 5 + 14 * stLift.value }]);
  const stShadowOp = useDerivedValue(() => 0.5 - 0.15 * stLift.value);
  const stampStyle = useAnimatedStyle(() => ({
    opacity: stOp.value,
    transform: [{ translateX: stX.value }, { translateY: stY.value }, { scale: 1 + 0.14 * stLift.value }],
  }));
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
  const flapFront = useDerivedValue(() => (open.value < 0.5 ? 1 : 0));
  const flapBack = useDerivedValue(() => (open.value < 0.5 ? 0 : 1));
  const flapPath = useDerivedValue(() => {
    const fs = 1 - 2 * open.value;
    const b = Skia.PathBuilder.Make();
    b.moveTo(PAD + 8, PAD + 1);
    b.lineTo(PAD + W - 8, PAD + 1);
    b.lineTo(PAD + W / 2, PAD + (cy - PAD) * fs);
    b.close();
    return b.build();
  });
  const lw = W * 0.84;
  const lh = H * 0.84;
  const lTop = PAD + H * 0.12;
  const lShift = H * 0.12 + OY * 0.75;
  const letterBehind = useAnimatedStyle(() => {
    const p1 = smooth(0, 0.5, lt.value);
    const p2 = smooth(0.45, 1, lt.value);
    return {
      opacity: smooth(0, 0.06, lt.value) * (1 - smooth(0.5, 0.58, lt.value)),
      transform: [{ translateY: -lShift * (0.55 * p1 + 0.45 * p2) }, { scale: 1 + 0.16 * p2 }, { rotate: `${-0.035 * (1 - p2)}rad` }],
    };
  });
  const letterFront = useAnimatedStyle(() => {
    const p1 = smooth(0, 0.5, lt.value);
    const p2 = smooth(0.45, 1, lt.value);
    return {
      opacity: smooth(0.5, 0.58, lt.value),
      transform: [{ translateY: -lShift * (0.55 * p1 + 0.45 * p2) }, { scale: 1 + 0.16 * p2 }, { rotate: `${-0.035 * (1 - p2)}rad` }],
    };
  });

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
    const crease = Skia.PathBuilder.Make();
    crease.moveTo(PAD, PAD + H);
    crease.lineTo(PAD + W / 2, cy + 6);
    crease.lineTo(PAD + W, PAD + H);
    const tri = Skia.PathBuilder.Make();
    tri.moveTo(PAD, PAD);
    tri.lineTo(PAD + W, PAD);
    tri.lineTo(PAD + W / 2, cy);
    tri.close();
    const mx = PAD + W / 2;
    const my = cy + 6;
    const left = Skia.PathBuilder.Make();
    left.moveTo(PAD + 2, PAD + 2);
    left.lineTo(mx, my);
    left.lineTo(PAD + 2, PAD + H - 2);
    left.close();
    const right = Skia.PathBuilder.Make();
    right.moveTo(PAD + W - 2, PAD + 2);
    right.lineTo(mx, my);
    right.lineTo(PAD + W - 2, PAD + H - 2);
    right.close();
    const bottom = Skia.PathBuilder.Make();
    bottom.moveTo(PAD + 2, PAD + H - 2);
    bottom.lineTo(mx, my);
    bottom.lineTo(PAD + W - 2, PAD + H - 2);
    bottom.close();
    let seed = 4242;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const grainLight = Array.from({ length: 260 }, () => vec(PAD + 6 + rnd() * (W - 12), PAD + 6 + rnd() * (H - 12)));
    const grainDark = Array.from({ length: 200 }, () => vec(PAD + 6 + rnd() * (W - 12), PAD + 6 + rnd() * (H - 12)));
    const lattice = Skia.PathBuilder.Make();
    const step = 12;
    for (let k = -H; k <= W; k += step) {
      lattice.moveTo(PAD + k, PAD + H);
      lattice.lineTo(PAD + k + H, PAD);
    }
    for (let k = 0; k <= W + H; k += step) {
      lattice.moveTo(PAD + k, PAD + H);
      lattice.lineTo(PAD + k - H, PAD);
    }
    const ticks = Skia.PathBuilder.Make();
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      ticks.moveTo(Math.cos(a) * rs * 0.9, Math.sin(a) * rs * 0.9);
      ticks.lineTo(Math.cos(a) * rs * 0.99, Math.sin(a) * rs * 0.99);
    }
    return {
      ticks: ticks.build(),
      ridges: ridges.build(),
      pearls,
      crease: crease.build(),
      tri: tri.build(),
      left: left.build(),
      right: right.build(),
      bottom: bottom.build(),
      grainLight,
      grainDark,
      lattice: lattice.build(),
    };
  }, [R, PAD, H, W, cy, rs]);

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
    const lx = p.x - origin.current.x - cx;
    const ly = p.y - origin.current.y - OY - cy;
    const ph = phase.value;
    const d = g.current;
    d.moved = 0;
    d.sx = p.x;
    d.sy = p.y;
    if (ph === 1 && molten.value === 1) {
      // step 2: pick up the stamp
      const tx = lx + cx;
      const ty = ly + cy;
      if (Math.hypot(tx - stX.value, ty - stY.value) < R * 1.3) {
        d.mode = 3;
        d.gx = stX.value - tx;
        d.gy = stY.value - ty;
        stTX.value = stX.value;
        stTY.value = stY.value;
        stGrab.value = 1;
      } else d.mode = 0;
    } else if (ph === 0 || ph === 1) {
      d.mode = 1;
      if (ph === 0) holdT.value = 0;
      else holdT.value = pud.value > 0 ? -Math.log(1 - Math.min(0.89, pud.value) / 0.9) / 0.85 : 0;
      down.value = 1;
      phase.value = 1;
    } else if (ph === 3 && Math.hypot(lx, ly) < R * 1.3) {
      d.mode = 2;
      crackT.value = 0;
    } else if (ph >= 4 && bt.value > 2.5) {
      resetReq.value = 1;
      d.mode = 0;
    } else d.mode = 0;
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (d.mode === 3) {
      const q = pt(e);
      stTX.value = q.x - origin.current.x + d.gx;
      stTY.value = q.y - origin.current.y - OY + d.gy;
      return;
    }
    if (d.mode !== 2) return;
    const p = pt(e);
    const dx = p.x - d.sx;
    const dy = p.y - d.sy;
    const dist = Math.hypot(dx, dy);
    d.moved = Math.max(d.moved, dist);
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
    if (d.mode === 3) {
      stGrab.value = 0;
      if (e.type !== "touchcancel" && Math.hypot(stX.value - cx, stY.value - cy) < R * 1.15) pressReq.value = 1;
    } else if (d.mode === 1) {
      down.value = 0;
      releaseReq.value = 1;
    } else if (d.mode === 2) {
      sdx.value = 0;
      sdy.value = 0;
      if (d.moved < 8 && e.type !== "touchcancel") {
        crackAng.value = Math.PI / 2 + (Math.random() - 0.5) * 0.6;
        breakReq.value = 1;
      } else if (crackT.value > 0.6 && e.type !== "touchcancel") breakReq.value = 1;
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
  const paperA = "#243a66";
  const paperB = "#0f1c3a";
  const flapA = "#2d4676";
  const flapB = "#16264b";
  const inner = "#0c1631";
  const gold = "#d8b96a";
  const rd = R * 0.74;
  const flat = StyleSheet.flatten([{ width: CW }, style]) as ViewStyle;

  const body = (
    <>
      <Path path={blobPath}>
        <RadialGradient c={vec(-R * 0.3, -R * 0.35)} r={R * 1.6} colors={[light, wax, dark]} positions={[0, 0.5, 1]} />
      </Path>
      <Path path={blobPath} style="stroke" strokeWidth={1.6} color={deep} opacity={0.55} />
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
      {/* wet shine while it is still liquid */}
      <Group opacity={wetOp}>
        <Oval x={-R * 0.55} y={-R * 0.55} width={R * 0.55} height={R * 0.3} color="rgba(255,255,255,0.55)">
          <Blur blur={2.5} />
        </Oval>
      </Group>
      <Path path={blobPath}>
        <LinearGradient start={vec(-R, -R)} end={vec(R, R)} colors={["rgba(255,255,255,0.22)", "rgba(255,255,255,0)", "rgba(0,0,0,0.2)"]} positions={[0, 0.5, 1]} />
      </Path>
      {/* cracks */}
      <Path path={crackPath} style="stroke" strokeWidth={2.4} strokeJoin="round" strokeCap="round" color="rgba(20,0,0,0.85)" />
      <Group transform={[{ translateX: -0.9 }, { translateY: -0.9 }]}>
        <Path path={crackPath} style="stroke" strokeWidth={1} strokeJoin="round" color="rgba(255,200,190,0.45)" />
      </Group>
    </>
  );

  return (
    <View style={flat}>
      <View
        ref={root}
        style={{ width: CW, height: CH }}
        onLayout={measure}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
      >
        {/* back layer: the envelope body and the open flap */}
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Group transform={[{ translateY: OY }]}>
        {/* envelope */}
        <RoundedRect x={PAD} y={PAD + 10} width={W} height={H} r={14} color="rgba(0,0,0,0.6)">
          <Blur blur={14} />
        </RoundedRect>
        <RoundedRect x={PAD} y={PAD + 3} width={W} height={H} r={14} color="rgba(0,0,0,0.35)">
          <Blur blur={3} />
        </RoundedRect>
        <RoundedRect x={PAD} y={PAD} width={W} height={H} r={14}>
          <LinearGradient start={vec(0, PAD)} end={vec(0, PAD + H)} colors={[paperA, paperB]} />
        </RoundedRect>
        <Path path={geom.tri} color={inner} />

        <Group opacity={flapBack}>
          <Path path={flapPath} color={inner} />
          <Group clip={flapPath}>
            <Path path={geom.lattice} style="stroke" strokeWidth={0.8} color={gold} opacity={0.22} />
          </Group>
          <Path path={flapPath} style="stroke" strokeWidth={1.4} strokeJoin="round" color="rgba(0,0,0,0.55)" />
        </Group>

          </Group>
        </Canvas>

        {/* the letter, still tucked behind the pocket */}
      <Animated.View pointerEvents="none" style={[{ position: "absolute", left: PAD + (W - lw) / 2, top: OY + lTop, width: lw, height: lh }, letterBehind]}>
        <LetterCard w={lw} h={lh} label={ini} heading={heading} message={msg} signature={signature} />
      </Animated.View>

        {/* front layer: pocket, closed flap, seal, stamp, wax */}
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Group transform={[{ translateY: OY }]}>
        {/* the pocket: two side flaps and the bottom flap, folded over the letter */}
        <Path path={geom.left}>
          <LinearGradient start={vec(PAD, 0)} end={vec(PAD + W / 2, 0)} colors={["#1c3059", "#2a4272"]} />
        </Path>
        <Path path={geom.right}>
          <LinearGradient start={vec(PAD + W, 0)} end={vec(PAD + W / 2, 0)} colors={["#0f1c3a", "#1b2f58"]} />
        </Path>
        <Path path={geom.bottom}>
          <LinearGradient start={vec(0, PAD + H)} end={vec(0, cy)} colors={["#16264b", "#263e6c"]} />
        </Path>
        <Path path={geom.left} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.12)" />
        <Path path={geom.right} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.45)" />
        <Path path={geom.bottom} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.16)" />
        {/* paper grain */}
        <Points points={geom.grainLight} mode="points" style="stroke" strokeWidth={1} strokeCap="round" color="rgba(255,255,255,0.10)" />
        <Points points={geom.grainDark} mode="points" style="stroke" strokeWidth={1} strokeCap="round" color="rgba(0,0,0,0.18)" />
        {/* thin gold foil border */}
        <RoundedRect x={PAD + 5} y={PAD + 5} width={W - 10} height={H - 10} r={10} style="stroke" strokeWidth={1} color={gold} opacity={0.75} />
        {/* diagonal sheen across the paper */}
        <RoundedRect x={PAD} y={PAD} width={W} height={H} r={14}>
          <LinearGradient start={vec(PAD, PAD)} end={vec(PAD + W, PAD + H)} colors={["rgba(255,255,255,0.12)", "rgba(255,255,255,0)", "rgba(0,0,0,0.22)"]} positions={[0, 0.5, 1]} />
        </RoundedRect>
        {/* soft rim light */}
        <RoundedRect x={PAD + 0.5} y={PAD + 0.5} width={W - 1} height={H - 1} r={14} style="stroke" strokeWidth={1}>
          <LinearGradient start={vec(0, PAD)} end={vec(0, PAD + H)} colors={["rgba(255,255,255,0.3)", "rgba(255,255,255,0.03)", "rgba(0,0,0,0.5)"]} />
        </RoundedRect>
        {/* flap */}
        <Group opacity={flapFront}>
          <Path path={flapPath} color="rgba(0,0,0,0.35)" transform={[{ translateY: 5 }]}>
            <Blur blur={6} />
          </Path>
          <Path path={flapPath}>
            <LinearGradient start={vec(0, PAD)} end={vec(0, cy)} colors={[flapA, flapB]} />
          </Path>
          <Path path={flapPath} style="stroke" strokeWidth={1.4} strokeJoin="round" color="rgba(0,0,0,0.5)" />
          <Path path={flapPath} style="stroke" strokeWidth={1} strokeJoin="round" color={gold} opacity={0.7} />
        </Group>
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

        {/* the brass stamp (step 2) */}
        <Group transform={stTf} opacity={stOp}>
          <Group transform={stShadowTf} opacity={stShadowOp}>
            <Circle cx={0} cy={0} r={rs} color="#000000">
              <Blur blur={7} />
            </Circle>
          </Group>
          {/* turned wooden handle, rising up and to the right */}
          <Group transform={[{ rotate: Math.PI / 4 }]}>
            <RoundedRect x={-rs * 0.2} y={-rs * 1.62} width={rs * 0.4} height={rs * 1.1} r={rs * 0.18}>
              <LinearGradient start={vec(-rs * 0.2, 0)} end={vec(rs * 0.2, 0)} colors={["#2a140a", "#8a4f2a", "#c07a44", "#6a3a1c", "#241008"]} positions={[0, 0.3, 0.45, 0.75, 1]} />
            </RoundedRect>
            <Circle cx={0} cy={-rs * 1.66} r={rs * 0.3}>
              <RadialGradient c={vec(-rs * 0.09, -rs * 1.76)} r={rs * 0.5} colors={["#d79a64", "#8a4f2a", "#2a140a"]} positions={[0, 0.5, 1]} />
            </Circle>
            <RoundedRect x={-rs * 0.26} y={-rs * 0.62} width={rs * 0.52} height={rs * 0.16} r={rs * 0.06}>
              <LinearGradient start={vec(-rs * 0.26, 0)} end={vec(rs * 0.26, 0)} colors={["#7a5516", "#f3d98a", "#7a5516"]} />
            </RoundedRect>
          </Group>
          <Circle cx={0} cy={0} r={rs}>
            <RadialGradient c={vec(-rs * 0.3, -rs * 0.35)} r={rs * 1.55} colors={["#fbeeb0", "#d3a640", "#7a5516"]} positions={[0, 0.55, 1]} />
          </Circle>
          <Path path={geom.ticks} style="stroke" strokeWidth={1.1} color="rgba(70,42,6,0.75)" />
          <Circle cx={0} cy={0} r={rs} style="stroke" strokeWidth={1.6} color="rgba(70,42,6,0.8)" />
          <Circle cx={-0.8} cy={-0.8} r={rs * 0.88} style="stroke" strokeWidth={2.2} color="rgba(255,240,190,0.6)" />
          <Circle cx={0} cy={0} r={rs * 0.8} style="stroke" strokeWidth={1.2} color="rgba(70,42,6,0.7)" />
          <Circle cx={0} cy={0} r={rs * 0.72}>
            <RadialGradient c={vec(rs * 0.2, rs * 0.25)} r={rs * 0.95} colors={["#b98a30", "#8a6420", "#5f4010"]} positions={[0, 0.6, 1]} />
          </Circle>
          <Circle cx={0} cy={0} r={rs * 0.72} style="stroke" strokeWidth={1.2}>
            <LinearGradient start={vec(-rs, -rs)} end={vec(rs, rs)} colors={["rgba(0,0,0,0.55)", "rgba(255,235,170,0.5)"]} />
          </Circle>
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
          </Group>
        </Canvas>

        <View pointerEvents="none" style={{ position: "absolute", left: 0, top: OY, width: CW, height: CH }}>
      {/* the monogram, embossed (text can't live in the canvas on every platform) */}
      <View pointerEvents="none" style={{ position: "absolute", left: cx, top: cy, width: 0, height: 0 }}>
        <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }, wholeStyle]}>
          <Mono label={ini} R={R} base={mid} hi={hi} deep={deep} />
        </Animated.View>
      </View>
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }}>
        <HalfMono s={1} R={R} label={ini} hv={hv} halfOp={halfOp} ang={crackAng} base={mid} hi={hi} deep={deep} />
        <HalfMono s={-1} R={R} label={ini} hv={hv} halfOp={halfOp} ang={crackAng} base={mid} hi={hi} deep={deep} />
      </View>

          <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }, stampStyle]}>
            <View pointerEvents="none" style={{ position: "absolute", left: -rs, top: -rs, width: rs * 2, height: rs * 2, alignItems: "center", justifyContent: "center", transform: [{ scaleX: -1 }] }}>
              <Text style={{ position: "absolute", color: "#f3d98a", fontSize: R * (ini.length <= 1 ? 0.75 : ini.length === 2 ? 0.58 : 0.43), fontFamily: SERIF, fontWeight: "700", fontStyle: "italic", transform: [{ translateX: -1 }, { translateY: -1.1 }] }}>{ini}</Text>
              <Text style={{ color: "#3f2806", fontSize: R * (ini.length <= 1 ? 0.75 : ini.length === 2 ? 0.58 : 0.43), fontFamily: SERIF, fontWeight: "700", fontStyle: "italic" }}>{ini}</Text>
            </View>
          </Animated.View>
        </View>

        {/* the letter, once it has come out in front */}
      <Animated.View pointerEvents="none" style={[{ position: "absolute", left: PAD + (W - lw) / 2, top: OY + lTop, width: lw, height: lh }, letterFront]}>
        <LetterCard w={lw} h={lh} label={ini} heading={heading} message={msg} signature={signature} />
      </Animated.View>

        <View pointerEvents="none" style={[styles.hintWrap, { top: OY + PAD + H + 8, left: PAD, width: W }]}>
          <Text style={styles.hint}>{hint}</Text>
        </View>
      </View>

      {editable ? (
        <View style={{ width: W, marginLeft: PAD, marginTop: 2 }}>
          <TextInput
            value={msg}
            onChangeText={(t) => {
              setMsg(t);
              onMessageChange?.(t);
            }}
            editable={hintPhase === 0}
            multiline
            maxLength={110}
            placeholder="Write your message…"
            placeholderTextColor="rgba(216,185,106,0.45)"
            style={[styles.input, { minHeight: 54, textAlignVertical: "top", opacity: hintPhase === 0 ? 1 : 0.45 }]}
          />
          <View style={{ flexDirection: "row", alignItems: "center", marginTop: 8 }}>
            <Text style={styles.inputLabel}>Seal initials</Text>
            <TextInput
              value={ini}
              onChangeText={(t) => {
                const v = t.slice(0, 3).toUpperCase();
                setIni(v);
                onLabelChange?.(v);
              }}
              editable={hintPhase === 0}
              maxLength={3}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="RW"
              placeholderTextColor="rgba(216,185,106,0.45)"
              style={[styles.input, { width: 78, textAlign: "center", marginLeft: 10, opacity: hintPhase === 0 ? 1 : 0.45 }]}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  hintWrap: { position: "absolute", alignItems: "center" },
  input: {
    backgroundColor: "rgba(255,255,255,0.05)",
    borderWidth: 1,
    borderColor: "rgba(216,185,106,0.35)",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: "#f3e6c4",
    fontSize: 14,
  },
  inputLabel: { color: "#c9a85a", fontSize: 11.5, letterSpacing: 1.2, textTransform: "uppercase", fontWeight: "600" },
  hint: { color: "#c9a85a", fontSize: 11.5, letterSpacing: 1.2, textTransform: "uppercase", fontWeight: "600" },
});
