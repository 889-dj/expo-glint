import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Paint,
  Path,
  Points,
  RadialGradient,
  Rect,
  RoundedRect,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import {
  Easing,
  cancelAnimation,
  runOnJS,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * RubberStamp — a wooden-handled rubber stamp and a page to stamp. Pick the
 * stamp up (it lifts, gets bigger, its shadow slides away), drag it over the
 * document and let go: it drops with a thump, the page takes the imprint, then
 * it lifts away. Every imprint is a rounded double border around a word, drawn
 * with a built in block lettering so it is real vector ink: rotated a little
 * differently each time, with patchy ink (speckled gaps, uneven pressure, a
 * soft bleed at the edges) that is glossy and wet when fresh and dries a
 * little darker. Each stamp uses up ink, so the imprints get fainter and more
 * broken; drop the stamp on the ink pad to re-ink it.
 *
 * Imprints accumulate on the page, `stamps` of them at most (the oldest goes).
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type RubberStampProps = {
  /** The word on the stamp. Letters A-Z, digits, space and ! . - / are drawn. */
  label?: string;
  /** Ink colour. */
  color?: string;
  /** Called after each imprint with how many have been made in total. */
  onStamp?: (count: number) => void;
  /** How many imprints stay on the page at once (the oldest is replaced). */
  stamps?: number;
  /** Width of the whole scene in px. */
  width?: number;
  /** Height of the whole scene in px. */
  height?: number;
  /** Thump felt when the stamp lands on the page or ink pad. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

// A little stroke font on a 4 x 6 grid, so the stamp text is real vector ink.
const GLYPHS: Record<string, [number, string]> = {
  A: [4, "M0 6L2 0L4 6M0.8 4H3.2"],
  B: [4, "M0 0V6M0 0H2.3Q3.7 0 3.7 1.5Q3.7 3 2.3 3H0M2.3 3Q4 3 4 4.5Q4 6 2.3 6H0"],
  C: [4, "M4 1Q3.2 0 2 0Q0 0 0 3Q0 6 2 6Q3.2 6 4 5"],
  D: [4, "M0 0V6H1.8Q4 6 4 3Q4 0 1.8 0H0"],
  E: [4, "M4 0H0V6H4M0 3H3"],
  F: [4, "M4 0H0V6M0 3H3"],
  G: [4, "M4 1Q3.2 0 2 0Q0 0 0 3Q0 6 2 6Q4 6 4 3.5H2.2"],
  H: [4, "M0 0V6M4 0V6M0 3H4"],
  I: [2, "M0 0H2M1 0V6M0 6H2"],
  J: [3, "M3 0V4.5Q3 6 1.5 6Q0 6 0 4.5"],
  K: [4, "M0 0V6M4 0L0 3.4M1.2 2.5L4 6"],
  L: [3.6, "M0 0V6H3.6"],
  M: [4, "M0 6V0L2 3.8L4 0V6"],
  N: [4, "M0 6V0L4 6V0"],
  O: [4, "M2 0Q0 0 0 3Q0 6 2 6Q4 6 4 3Q4 0 2 0"],
  P: [4, "M0 6V0H2.3Q4 0 4 1.8Q4 3.6 2.3 3.6H0"],
  Q: [4, "M2 0Q0 0 0 3Q0 6 2 6Q4 6 4 3Q4 0 2 0M2.6 4.4L4 6.2"],
  R: [4, "M0 6V0H2.3Q4 0 4 1.8Q4 3.6 2.3 3.6H0M2 3.6L4 6"],
  S: [4, "M3.8 1Q3 0 2 0Q0.2 0 0.2 1.6Q0.2 2.8 2 3Q3.8 3.2 3.8 4.4Q3.8 6 2 6Q0.9 6 0 5"],
  T: [4, "M0 0H4M2 0V6"],
  U: [4, "M0 0V4Q0 6 2 6Q4 6 4 4V0"],
  V: [4, "M0 0L2 6L4 0"],
  W: [4.4, "M0 0L1.1 6L2.2 2L3.3 6L4.4 0"],
  X: [4, "M0 0L4 6M4 0L0 6"],
  Y: [4, "M0 0L2 3L4 0M2 3V6"],
  Z: [4, "M0 0H4L0 6H4"],
  "0": [4, "M2 0Q0 0 0 3Q0 6 2 6Q4 6 4 3Q4 0 2 0M0.8 4.6L3.2 1.4"],
  "1": [3.5, "M0.5 1.2L2 0V6M0.5 6H3.5"],
  "2": [4, "M0 1.2Q0.4 0 2 0Q3.8 0 3.8 1.6Q3.8 2.8 2 3.8L0 6H4"],
  "3": [4, "M0 0.6Q0.8 0 2 0Q3.8 0 3.8 1.5Q3.8 2.8 1.8 3Q4 3.2 4 4.5Q4 6 2 6Q0.7 6 0 5.4"],
  "4": [4, "M3 6V0L0 4.3H4"],
  "5": [4, "M3.8 0H0.5L0.2 2.8Q1 2.4 2 2.4Q4 2.4 4 4.2Q4 6 2 6Q0.8 6 0 5.2"],
  "6": [4, "M3.6 0.8Q3 0 2 0Q0 0 0 3.5Q0 6 2 6Q4 6 4 4.2Q4 2.4 2 2.4Q0.6 2.4 0 3.6"],
  "7": [4, "M0 0H4L1.5 6"],
  "8": [4, "M2 3Q0.2 3 0.2 1.5Q0.2 0 2 0Q3.8 0 3.8 1.5Q3.8 3 2 3Q0 3 0 4.5Q0 6 2 6Q4 6 4 4.5Q4 3 2 3"],
  "9": [4, "M0.4 5.2Q1 6 2 6Q4 6 4 2.5Q4 0 2 0Q0 0 0 1.8Q0 3.6 2 3.6Q3.4 3.6 4 2.4"],
  "!": [2, "M1 0V4M1 5.5V6"],
  ".": [2, "M1 5.5V6"],
  "-": [3, "M0 3H3"],
  "/": [3, "M3 0L0 6"],
};

function buildLabel(label: string) {
  const b = Skia.PathBuilder.Make();
  let x = 0;
  for (const ch of label.toUpperCase()) {
    if (ch === " ") {
      x += 2.4;
      continue;
    }
    const g = GLYPHS[ch];
    if (!g) continue;
    const p = Skia.Path.MakeFromSVGString(g[1]);
    if (p) b.addPath(p, Skia.Matrix().translate(x, 0));
    x += g[0] + 1.3;
  }
  return { path: b.build(), width: Math.max(1, x - 1.3) };
}

function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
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

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number; locationX?: number; locationY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  const x = n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0;
  const y = n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0;
  const lx = n.locationX ?? t?.locationX;
  const ly = n.locationY ?? t?.locationY;
  return { x, y, lx, ly };
}

type Mark = { id: number; x: number; y: number; rot: number; seed: number; strength: number };
type Face = { fw: number; fh: number; u: number; tw: number; glyph: ReturnType<typeof buildLabel>["path"] };

const INK_PER_STAMP = 0.17;

/** One imprint: ink shapes with patchy gaps, a bleed halo, wet shine that dries. */
function Imprint({ m, face, color }: { m: Mark; face: Face; color: string }) {
  const { fw, fh, u, tw, glyph } = face;
  const wet = useSharedValue(1);
  useEffect(() => {
    wet.value = withTiming(0, { duration: 8000, easing: Easing.out(Easing.quad) });
  }, [wet]);
  const op = useDerivedValue(() => (0.74 + 0.26 * (1 - wet.value)) * (0.55 + 0.45 * m.strength));
  const bleed = useDerivedValue(() => 0.45 + 1.1 * wet.value);
  const shine = useDerivedValue(() => 0.5 * wet.value);

  const spots = useMemo(() => {
    const r = rng(m.seed);
    const d = 0.5 + (1 - m.strength) * 1.6;
    const gen = (n: number) => Array.from({ length: Math.round(n * d) }, () => vec((r() - 0.5) * fw, (r() - 0.5) * fh));
    const blobs = Array.from({ length: 3 + Math.round((1 - m.strength) * 4) }, () => ({
      x: (r() - 0.5) * fw,
      y: (r() - 0.5) * fh,
      r: 10 + r() * 24,
    }));
    const ang = r() * Math.PI * 2;
    return { a: gen(200), b: gen(80), c: gen(26), blobs, ang };
  }, [m.seed, m.strength, fw, fh]);

  const hw = fw / 2;
  const hh = fh / 2;
  const ca = Math.cos(spots.ang);
  const sa = Math.sin(spots.ang);
  const press = 0.25 + (1 - m.strength) * 0.55; // how much is rubbed away on the light side

  const shapes = (
    <>
      <Group transform={[{ translateX: -(tw * u) / 2 }, { translateY: -3 * u }, { scale: u }]}>
        <Path path={glyph} style="stroke" strokeWidth={1.18} strokeCap="round" strokeJoin="round" color={color} />
      </Group>
      <RoundedRect x={-hw + 1.8} y={-hh + 1.8} width={fw - 3.6} height={fh - 3.6} r={14} style="stroke" strokeWidth={3.6} color={color} />
      <RoundedRect x={-hw + 8} y={-hh + 8} width={fw - 16} height={fh - 16} r={9} style="stroke" strokeWidth={1.7} color={color} />
    </>
  );

  return (
    <Group transform={[{ translateX: m.x }, { translateY: m.y }, { rotate: m.rot }]}>
      {/* soft bleed halo */}
      <Group opacity={0.28} layer={<Paint><Blur blur={2.6} /></Paint>}>
        {shapes}
      </Group>
      <Group opacity={op} layer={<Paint><Blur blur={bleed} /></Paint>}>
        {shapes}
        {/* fresh ink shine, only where there is ink */}
        <Group opacity={shine}>
          <Group transform={[{ translateX: -(tw * u) / 2 - 0.6 }, { translateY: -3 * u - 0.6 }, { scale: u }]}>
            <Path path={glyph} style="stroke" strokeWidth={0.32} strokeCap="round" color="white" blendMode="srcATop" />
          </Group>
        </Group>
        {/* patchy ink: speckled gaps, big soft starved areas, one light side */}
        <Points points={spots.a} mode="points" style="stroke" strokeWidth={1.4} strokeCap="round" color="rgba(0,0,0,0.75)" blendMode="dstOut" />
        <Points points={spots.b} mode="points" style="stroke" strokeWidth={2.8} strokeCap="round" color="rgba(0,0,0,0.6)" blendMode="dstOut" />
        <Points points={spots.c} mode="points" style="stroke" strokeWidth={5} strokeCap="round" color="rgba(0,0,0,0.5)" blendMode="dstOut" />
        {spots.blobs.map((b, i) => (
          <Circle key={i} cx={b.x} cy={b.y} r={b.r} color="rgba(0,0,0,0.42)" blendMode="dstOut">
            <Blur blur={7} />
          </Circle>
        ))}
        <Rect x={-hw} y={-hh} width={fw} height={fh} blendMode="dstOut">
          <LinearGradient
            start={vec(-ca * hw, -sa * hh)}
            end={vec(ca * hw, sa * hh)}
            colors={[`rgba(0,0,0,${press})`, "rgba(0,0,0,0)"]}
          />
        </Rect>
      </Group>
    </Group>
  );
}

export function RubberStamp({
  label = "APPROVED",
  color = "#c2261f",
  onStamp,
  stamps = 8,
  width = 320,
  height = 440,
  haptics = true,
  style,
}: RubberStampProps) {
  const buzz = useHaptics(haptics);
  const W = width;
  const H = height;

  const lab = useMemo(() => buildLabel(label || " "), [label]);
  const face: Face = useMemo(() => {
    const fh = 64;
    const maxFw = Math.max(110, W - 32 - 30);
    let u = 3.5;
    let fw = Math.max(124, lab.width * u + 50);
    if (fw > maxFw) {
      fw = maxFw;
      u = (fw - 50) / lab.width;
    }
    return { fw, fh, u, tw: lab.width, glyph: lab.path };
  }, [lab, W]);

  const bw = face.fw + 14;
  const bh = face.fh + 14;
  const padW = Math.min(W - 24, bw + 40);
  const padH = bh + 26;
  const padX = (W - padW) / 2;
  const padY = H - padH - 12;
  const paper = { x: 16, y: 12, w: W - 32, h: Math.max(120, padY - 36) };

  const [marks, setMarks] = useState<Mark[]>([]);
  const idRef = useRef(0);
  const totalRef = useRef(0);

  const sx = useSharedValue(W / 2);
  const sy = useSharedValue(padY + padH / 2 - 2);
  const L = useSharedValue(0); // 1 = held high in the air, 0 = pressed down
  const rot = useSharedValue(0);
  const sway = useSharedValue(0);
  const thump = useSharedValue(0);
  const ink = useSharedValue(1);
  const padMark = useSharedValue(0);

  const posRef = useRef({ x: W / 2, y: padY + padH / 2 - 2 });
  const rotRef = useRef(0);
  const origin = useRef({ x: 0, y: 0 });
  const grab = useRef<{ dx: number; dy: number; lastX: number } | null>(null);
  const busy = useRef(false);
  const boxRef = useRef<ComponentRef<typeof View>>(null);

  const commit = useCallback(
    (x: number, y: number, r: number, inkAt: number) => {
      totalRef.current += 1;
      const mark: Mark = {
        id: ++idRef.current,
        x: x - paper.x,
        y: y - paper.y,
        rot: r,
        seed: Math.floor(Math.random() * 1e9),
        strength: Math.max(0.3, 0.38 + 0.62 * inkAt),
      };
      setMarks((prev) => [...prev, mark].slice(-Math.max(1, stamps)));
      onStamp?.(totalRef.current);
    },
    [onStamp, paper.x, paper.y, stamps],
  );
  const free = useCallback(() => {
    busy.current = false;
  }, []);

  const onStart = (e: GestureResponderEvent) => {
    if (busy.current) return;
    const p = pt(e);
    if (p.lx != null && p.ly != null) origin.current = { x: p.x - p.lx, y: p.y - p.ly };
    else boxRef.current?.measureInWindow((x, y) => (origin.current = { x, y }));
    const lx = p.x - origin.current.x;
    const ly = p.y - origin.current.y;
    const c = posRef.current;
    const hit = Math.abs(lx - c.x) < bw / 2 + 18 && ly > c.y - bh / 2 - 84 && ly < c.y + bh / 2 + 18;
    if (!hit) return;
    grab.current = { dx: lx - c.x, dy: ly - c.y, lastX: lx };
    const r = (Math.random() - 0.5) * 0.2;
    rotRef.current = r;
    cancelAnimation(L);
    rot.value = withSpring(r, { damping: 14, stiffness: 160 });
    L.value = withSpring(1, { damping: 13, stiffness: 190 });
  };
  const onMove = (e: GestureResponderEvent) => {
    const g = grab.current;
    if (!g) return;
    const p = pt(e);
    const lx = p.x - origin.current.x;
    const ly = p.y - origin.current.y;
    const nx = Math.max(bw / 2 - 20, Math.min(W - bw / 2 + 20, lx - g.dx));
    const ny = Math.max(bh / 2 - 10, Math.min(H - bh / 2 + 6, ly - g.dy));
    posRef.current = { x: nx, y: ny };
    sx.value = nx;
    sy.value = ny;
    sway.value = withSpring(Math.max(-0.16, Math.min(0.16, (lx - g.lastX) * 0.014)), { damping: 12, stiffness: 200 });
    g.lastX = lx;
  };
  const onEnd = () => {
    const g = grab.current;
    if (!g) return;
    grab.current = null;
    sway.value = withTiming(0, { duration: 140 });
    const { x, y } = posRef.current;
    const r = rotRef.current;
    const onPaper = x > paper.x && x < paper.x + paper.w && y > paper.y && y < paper.y + paper.h;
    const onPad = x > padX - 10 && x < padX + padW + 10 && y > padY - 6 && y < padY + padH + 10;
    if (!onPaper && !onPad) {
      L.value = withSpring(0.3, { damping: 14, stiffness: 150 });
      return;
    }
    busy.current = true;
    const dropT = 150;
    L.value = withTiming(0, { duration: dropT, easing: Easing.in(Easing.quad) }, (fin) => {
      "worklet";
      if (!fin) return;
      runOnJS(buzz)(onPaper ? "heavy" : "medium");
      thump.value = withSequence(withTiming(1, { duration: 45 }), withSpring(0, { damping: 7, stiffness: 240 }));
      if (onPaper) {
        runOnJS(commit)(x, y, r, ink.value);
        ink.value = withTiming(Math.max(0, ink.value - INK_PER_STAMP), { duration: 320 });
      } else {
        ink.value = withTiming(1, { duration: 650 });
        padMark.value = withSequence(withTiming(1, { duration: 60 }), withTiming(0, { duration: 1100 }));
      }
      L.value = withDelay(
        onPaper ? 120 : 220,
        withTiming(0.38, { duration: 430, easing: Easing.out(Easing.cubic) }, (f) => {
          "worklet";
          if (f) runOnJS(free)();
        }),
      );
    });
  };

  // ---- derived drawing values -------------------------------------------
  const blockT = useDerivedValue(() => [
    { translateX: sx.value },
    { translateY: sy.value - L.value * 14 + thump.value * 1.5 },
    { rotate: rot.value + sway.value },
    { scale: 1 + L.value * 0.16 - thump.value * 0.028 },
  ]);
  const shadowT = useDerivedValue(() => [
    { translateX: sx.value + L.value * 8 },
    { translateY: sy.value + 4 + L.value * 24 },
    { rotate: rot.value + sway.value },
    { scale: 1 + L.value * 0.1 },
  ]);
  const shadowOp = useDerivedValue(() => 0.55 - 0.25 * L.value);
  const shadowBlur = useDerivedValue(() => 2.5 + L.value * 10);
  const edgeOp = useDerivedValue(() => 0.35 + 0.65 * ink.value);
  const padOp = useDerivedValue(() => 0.5 + 0.5 * ink.value);
  const dentOp = useDerivedValue(() => padMark.value * 0.4);
  const gaugeW = useDerivedValue(() => Math.max(0.01, (padW - 28) * ink.value));
  const hintOp = marks.length > 0 ? 0 : 1;

  const padHi = mix(color, "#ffffff", 0.22);
  const padLo = mix(color, "#000000", 0.5);

  const canvasStyle = StyleSheet.flatten([StyleSheet.absoluteFill]);
  const blendStyle = StyleSheet.flatten([StyleSheet.absoluteFill, { mixBlendMode: "multiply" as const }]);

  return (
    <View
      ref={boxRef}
      style={[{ width: W, height: H }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* the document */}
        <View
          style={[
            styles.paper,
            { left: paper.x, top: paper.y, width: paper.w, height: paper.h },
          ]}
        >
          <View style={styles.docInner}>
            <View style={styles.docHead}>
              <Text style={styles.docTitle}>INVOICE</Text>
              <Text style={styles.docNo}>No. 2046</Text>
            </View>
            <View style={styles.rule} />
            {[0.86, 0.62, 0.74, 0.5, 0.68].map((w, i) => (
              <View key={i} style={styles.row}>
                <View style={[styles.bar, { width: `${w * 62}%` }]} />
                <View style={[styles.bar, { width: 38 }]} />
              </View>
            ))}
            <View style={[styles.rule, { marginTop: 14 }]} />
            <View style={styles.row}>
              <Text style={styles.total}>TOTAL DUE</Text>
              <Text style={styles.total}>318.00</Text>
            </View>
          </View>
          <Canvas style={blendStyle} pointerEvents="none">
            {marks.map((m) => (
              <Imprint key={m.id} m={m} face={face} color={color} />
            ))}
          </Canvas>
        </View>

        <Text style={[styles.hint, { top: padY - 20, opacity: hintOp }]}>drag the stamp onto the page, release to press</Text>

        {/* pad and stamp */}
        <Canvas style={canvasStyle} pointerEvents="none">
          <RoundedRect x={padX} y={padY + 4} width={padW} height={padH} r={16} color="rgba(0,0,0,0.5)">
            <Blur blur={6} />
          </RoundedRect>
          <RoundedRect x={padX} y={padY} width={padW} height={padH} r={16}>
            <LinearGradient start={vec(0, padY)} end={vec(0, padY + padH)} colors={["#3a3a40", "#1c1c20"]} />
          </RoundedRect>
          <Group opacity={padOp}>
            <RoundedRect x={padX + 9} y={padY + 9} width={padW - 18} height={padH - 24} r={10}>
              <LinearGradient start={vec(0, padY)} end={vec(0, padY + padH)} colors={[padHi, color, padLo]} />
            </RoundedRect>
            <RoundedRect x={padX + 14} y={padY + 13} width={padW - 40} height={10} r={5} color="rgba(255,255,255,0.22)">
              <Blur blur={3} />
            </RoundedRect>
          </Group>
          <Group opacity={dentOp}>
            <RoundedRect x={padX + 14} y={padY + 14} width={padW - 28} height={padH - 34} r={8} color="rgba(0,0,0,1)" />
          </Group>
          <RoundedRect x={padX + 14} y={padY + padH - 11} width={padW - 28} height={4} r={2} color="rgba(255,255,255,0.1)" />
          <RoundedRect x={padX + 14} y={padY + padH - 11} width={gaugeW} height={4} r={2} color={color} />

          {/* the stamp */}
          <Group transform={shadowT} opacity={shadowOp}>
            <RoundedRect x={-bw / 2} y={-bh / 2} width={bw} height={bh} r={10} color="black">
              <Blur blur={shadowBlur} />
            </RoundedRect>
          </Group>
          <Group transform={blockT}>
            {/* neck and knob */}
            <RoundedRect x={-13} y={-bh / 2 - 38} width={26} height={44} r={7}>
              <LinearGradient start={vec(-13, 0)} end={vec(13, 0)} colors={["#7a4a22", "#c08a52", "#6c4020"]} />
            </RoundedRect>
            {/* block */}
            <RoundedRect x={-bw / 2} y={-bh / 2} width={bw} height={bh} r={10}>
              <LinearGradient start={vec(0, -bh / 2)} end={vec(0, bh / 2)} colors={["#c9965c", "#a2713b", "#7d522a"]} />
            </RoundedRect>
            <Path
              path={`M${-bw / 2 + 8} ${-bh / 4} Q0 ${-bh / 4 - 5} ${bw / 2 - 8} ${-bh / 4} M${-bw / 2 + 8} 0 Q0 5 ${bw / 2 - 8} 0 M${-bw / 2 + 8} ${bh / 4} Q0 ${bh / 4 - 4} ${bw / 2 - 8} ${bh / 4}`}
              style="stroke"
              strokeWidth={1}
              color="rgba(60,30,10,0.22)"
            />
            <RoundedRect x={-bw / 2 + 1.5} y={-bh / 2 + 1.5} width={bw - 3} height={bh - 3} r={9} style="stroke" strokeWidth={1.2} color="rgba(255,235,200,0.35)" />
            {/* inked rubber peeking out underneath */}
            <Group opacity={edgeOp}>
              <RoundedRect x={-bw / 2 + 5} y={bh / 2 - 3} width={bw - 10} height={8} r={3} color={color} />
            </Group>
            {/* knob */}
            <Circle cx={0} cy={-bh / 2 - 42} r={27} color="rgba(0,0,0,0.25)">
              <Blur blur={3} />
            </Circle>
            <Circle cx={0} cy={-bh / 2 - 44} r={26}>
              <RadialGradient c={vec(-8, -bh / 2 - 54)} r={36} colors={["#e0b27a", "#a8743c", "#6a4020"]} />
            </Circle>
            <Circle cx={0} cy={-bh / 2 - 44} r={26} style="stroke" strokeWidth={1.4} color="rgba(60,30,10,0.4)" />
            <Circle cx={0} cy={-bh / 2 - 44} r={15} style="stroke" strokeWidth={1} color="rgba(60,30,10,0.25)" />
            <Circle cx={-8} cy={-bh / 2 - 54} r={6} color="rgba(255,240,210,0.35)">
              <Blur blur={3} />
            </Circle>
          </Group>
        </Canvas>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  paper: {
    position: "absolute",
    backgroundColor: "#f3eedf",
    borderRadius: 5,
    overflow: "hidden",
    isolation: "isolate",
    boxShadow: "0px 6px 16px rgba(0,0,0,0.45)",
  },
  docInner: { padding: 18 },
  docHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  docTitle: { fontSize: 20, fontWeight: "800", letterSpacing: 3, color: "#3b3a36" },
  docNo: { fontSize: 11, color: "#77746b" },
  rule: { height: 1.5, backgroundColor: "#cfc9b8", marginVertical: 10 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginVertical: 6 },
  bar: { height: 7, borderRadius: 3.5, backgroundColor: "#d6d0be" },
  total: { fontSize: 13, fontWeight: "700", color: "#4a4840", letterSpacing: 1 },
  hint: { position: "absolute", left: 0, right: 0, textAlign: "center", fontSize: 11, color: "#71717a" },
});
