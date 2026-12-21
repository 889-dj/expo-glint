import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Path,
  Points,
  RadialGradient,
  Rect,
  RoundedRect,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";

/**
 * VenetianBlinds — a window with horizontal slats. Each slat is a thin cream
 * blade that rotates in pseudo-3D: flat and bright when it faces you, darker
 * and thinner as it turns edge-on, until only a sliver is left and the view
 * behind shows through. The slats do not move in unison: each one follows the
 * tilt with a little lag (and a little overshoot), so a wave runs down the
 * blind, and when you let go the whole thing swings and settles. Ladder
 * strings run down both sides, a heavy rail sits at the bottom, a draw-cord
 * with a tassel hangs on the right, and shafts of light fall through the gaps
 * as they open.
 *
 * Drag up and down anywhere to tilt (like pulling the cord). Pass `open`
 * (0..1) to control it yourself. When nobody touches it, it slowly opens and
 * closes by itself.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type VenetianBlindsProps = {
  /** 0 = closed, 1 = fully tilted open. Controlled. Leave out to drag. */
  open?: number;
  /** What is behind the blinds. Defaults to a sunset. */
  children?: ReactNode;
  /** Number of slats. */
  slats?: number;
  /** Slat colour. */
  color?: string;
  width?: number;
  height?: number;
  /** Slowly open and close when idle (only when `open` is not given). */
  demo?: boolean;
  style?: StyleProp<ViewStyle>;
};

const MAX_SLATS = 40;
const HEAD = 14;
const RAIL = 12;
const PAD_R = 34;
const PAD_B = 56;
const MAX_ANG = 1.42;

function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pageY(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as { pageY?: number; clientY?: number; touches?: { pageY?: number; clientY?: number }[] };
  const t = n.touches?.[0];
  return n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0;
}

function SunsetScene({ w, h }: { w: number; h: number }) {
  const s = useMemo(() => {
    const r = rng(42);
    const stars = Array.from({ length: 26 }, () => vec(r() * w, r() * h * 0.36));
    const hill = (base: number, amp: number, ph: number) => {
      let d = `M0 ${h}L0 ${base}`;
      for (let x = 0; x <= w + 10; x += 10) d += `L${x} ${(base + Math.sin(x * 0.018 + ph) * amp + Math.sin(x * 0.047 + ph * 2) * amp * 0.4).toFixed(1)}`;
      return d + `L${w} ${h}Z`;
    };
    let birds = "";
    [
      [0.3, 0.3, 1],
      [0.38, 0.26, 0.8],
      [0.46, 0.33, 0.7],
    ].forEach(([bx, by, k]) => {
      const x = bx * w;
      const y = by * h;
      birds += `M${x - 9 * k} ${y}Q${x - 4 * k} ${y - 6 * k} ${x} ${y}Q${x + 4 * k} ${y - 6 * k} ${x + 9 * k} ${y}`;
    });
    return { stars, h1: hill(h * 0.68, 12, 0.5), h2: hill(h * 0.77, 14, 2.4), h3: hill(h * 0.87, 10, 4.1), birds };
  }, [w, h]);
  const sx = w * 0.62;
  const sy = h * 0.58;
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Rect x={0} y={0} width={w} height={h}>
        <LinearGradient
          start={vec(0, 0)}
          end={vec(0, h * 0.75)}
          colors={["#1b1648", "#5b2a86", "#d1478b", "#ff8a5c", "#ffd37a"]}
          positions={[0, 0.3, 0.58, 0.82, 1]}
        />
      </Rect>
      <Points points={s.stars} mode="points" style="stroke" strokeWidth={1.6} strokeCap="round" color="rgba(255,255,255,0.7)" />
      <Circle cx={sx} cy={sy} r={w * 0.62}>
        <RadialGradient c={vec(sx, sy)} r={w * 0.62} colors={["rgba(255,196,110,0.55)", "rgba(255,120,120,0)"]} />
      </Circle>
      <Circle cx={sx} cy={sy} r={w * 0.13} color="#fff1b8" />
      <Circle cx={sx} cy={sy} r={w * 0.1} color="#ffe27a" />
      <Path path={s.birds} style="stroke" strokeWidth={1.5} strokeCap="round" color="rgba(40,16,60,0.8)" />
      <Path path={s.h1} color="#6d2a74" />
      <Path path={s.h2} color="#43195f" />
      <Path path={s.h3} color="#230d3c" />
    </Canvas>
  );
}

function Slat({
  i,
  n,
  pitch,
  w,
  ang,
  color,
}: {
  i: number;
  n: number;
  pitch: number;
  w: number;
  ang: SharedValue<number[]>;
  color: string;
}) {
  const cy = HEAD + pitch * (i + 0.5);
  const c = useDerivedValue(() => Math.abs(Math.cos(ang.value[i] ?? 0)));
  const h = useDerivedValue(() => Math.max(1.6, pitch * 1.14 * c.value));
  const y = useDerivedValue(() => cy - h.value / 2);
  const shade = useDerivedValue(() => 0.04 + (1 - c.value) * 0.62);
  const hi = useDerivedValue(() => 0.3 * c.value * c.value);
  const hiH = useDerivedValue(() => Math.max(0.6, h.value * 0.42));
  const lowY = useDerivedValue(() => y.value + h.value - 1.4);
  const lowOp = useDerivedValue(() => 0.35 + 0.4 * c.value);
  const castY = useDerivedValue(() => y.value + h.value);
  const cast = useDerivedValue(() => 0.05 + 0.2 * (1 - c.value) * (1 - c.value) + 0.05 * c.value);
  void n;
  return (
    <>
      <Rect x={2} y={castY} width={w - 4} height={3.5} color="black" opacity={cast} />
      <Rect x={0} y={y} width={w} height={h} color={color} />
      <Rect x={0} y={y} width={w} height={hiH} color="white" opacity={hi} />
      <Rect x={0} y={y} width={w} height={h} color="#1a1020" opacity={shade} />
      <Rect x={0} y={lowY} width={w} height={1.4} color="white" opacity={lowOp} />
    </>
  );
}

export function VenetianBlinds({
  open,
  children,
  slats = 12,
  color = "#efe8da",
  width = 300,
  height = 380,
  demo = true,
  style,
}: VenetianBlindsProps) {
  const w = Math.max(80, width);
  const h = Math.max(140, height);
  const n = Math.max(3, Math.min(MAX_SLATS, Math.round(slats)));
  const pitch = (h - HEAD - RAIL) / n;

  const controlled = open !== undefined;
  const openProp = useSharedValue(open ?? 0);
  const isCtl = useSharedValue(controlled ? 1 : 0);
  const demoOn = useSharedValue(demo ? 1 : 0);
  const nSV = useSharedValue(n);
  const user = useSharedValue(0); // drag-driven tilt 0..1
  const down = useSharedValue(0);
  const lastTouch = useSharedValue(-100);
  const clock = useSharedValue(0);
  const demoW = useSharedValue(0);
  const tgt = useSharedValue(0);
  const ang = useSharedValue<number[]>(new Array(MAX_SLATS).fill(0));
  const vel = useSharedValue<number[]>(new Array(MAX_SLATS).fill(0));
  const sway = useSharedValue(0);
  const swayV = useSharedValue(0);
  const avg = useSharedValue(0);

  useEffect(() => {
    openProp.value = Math.max(0, Math.min(1, open ?? 0));
    isCtl.value = open !== undefined ? 1 : 0;
  }, [open, openProp, isCtl]);
  useEffect(() => {
    nSV.value = n;
    demoOn.value = demo ? 1 : 0;
  }, [n, demo, nSV, demoOn]);

  const wasDown = useRef(false);
  const startRef = useRef({ y: 0, open: 0 });
  const prevT = useRef({ y: 0, t: 0, v: 0 });

  useFrameCallback((info) => {
    const dt = Math.min(0.04, (info.timeSincePreviousFrame ?? 16) / 1000);
    clock.value += dt;
    const now = clock.value;

    // where the blind wants to be
    let target = user.value;
    if (isCtl.value === 1) {
      target = openProp.value;
    } else if (demoOn.value === 1 && down.value === 0 && now - lastTouch.value > 3.2) {
      demoW.value = Math.min(1, demoW.value + dt * 0.7);
      const ph = now - Math.max(0, lastTouch.value + 3.2);
      const dem = 0.5 - 0.5 * Math.cos(ph * 0.55);
      target = user.value + (dem - user.value) * demoW.value;
      // keep the user value following so that a new drag continues from here
      user.value = target;
    } else {
      demoW.value = 0;
    }
    tgt.value = target;

    const count = nSV.value;
    const goal = target * MAX_ANG;
    vel.modify((v) => {
      "worklet";
      const a = ang.value;
      for (let i = 0; i < count; i++) {
        const f = count > 1 ? i / (count - 1) : 0;
        const k = 150 - 95 * f; // lower slats are lazier
        const damp = 2 * Math.sqrt(k) * 0.42;
        v[i] += (k * (goal - a[i]) - damp * v[i]) * dt;
      }
      return v;
    });
    ang.modify((a) => {
      "worklet";
      const v = vel.value;
      for (let i = 0; i < count; i++) {
        a[i] += v[i] * dt;
        if (a[i] > MAX_ANG + 0.12) {
          a[i] = MAX_ANG + 0.12;
          v[i] *= -0.3;
        }
        if (a[i] < -0.1) {
          a[i] = -0.1;
          v[i] *= -0.3;
        }
      }
      return a;
    });
    let sum = 0;
    const aa = ang.value;
    for (let i = 0; i < count; i++) sum += aa[i];
    const mean = count > 0 ? sum / count / MAX_ANG : 0;
    avg.value = Math.max(0, Math.min(1, mean));

    // cord sway: driven by how fast the tilt is changing
    const pull = (goal - mean * MAX_ANG) * 1.2;
    swayV.value += (-80 * sway.value - 3.2 * swayV.value + pull * 40) * dt;
    sway.value += swayV.value * dt;
  });

  const onStart = (e: GestureResponderEvent) => {
    const y = pageY(e);
    startRef.current = { y, open: controlled ? openProp.value : user.value };
    prevT.current = { y, t: Date.now(), v: 0 };
    wasDown.current = true;
    down.value = 1;
    lastTouch.value = clock.value;
  };
  const onMove = (e: GestureResponderEvent) => {
    if (!wasDown.current) return;
    const y = pageY(e);
    const v = Math.max(0, Math.min(1, startRef.current.open + (y - startRef.current.y) / (h * 0.5)));
    if (!controlled) user.value = v;
    lastTouch.value = clock.value;
    const nowMs = Date.now();
    const p = prevT.current;
    const dtm = Math.max(1, nowMs - p.t);
    prevT.current = { y, t: nowMs, v: (y - p.y) / dtm };
  };
  const onEnd = () => {
    if (!wasDown.current) return;
    wasDown.current = false;
    down.value = 0;
    lastTouch.value = clock.value;
    // a tiny kick so it swings when you let go
    const kick = Math.max(-1, Math.min(1, prevT.current.v * 2));
    swayV.value += kick * 60;
    vel.modify((v) => {
      "worklet";
      for (let i = 0; i < MAX_SLATS; i++) v[i] += kick * 1.4 * (1 - (i / MAX_SLATS) * 0.5);
      return v;
    });
  };

  // ---- static decoration ---------------------------------------------------
  const deco = useMemo(() => {
    let cords = "";
    let rungs = "";
    const xs = [w * 0.17, w * 0.83];
    xs.forEach((x) => {
      cords += `M${x} ${HEAD - 2}V${h - RAIL + 2}`;
      cords += `M${x + 3.2} ${HEAD - 2}V${h - RAIL + 2}`;
      for (let i = 0; i < n; i++) {
        const cy = HEAD + pitch * (i + 0.5);
        rungs += `M${x - 0.5} ${cy.toFixed(1)}H${x + 3.7}`;
      }
    });
    let beams = "";
    const bw = w * 0.2;
    [0.04, 0.3, 0.56].forEach((f) => {
      const x = f * w;
      beams += `M${x} ${HEAD}L${x + bw} ${HEAD}L${x + bw - h * 0.42} ${h}L${x - h * 0.42} ${h}Z`;
    });
    return { cords, rungs, beams };
  }, [w, h, n, pitch]);

  const beamOp = useDerivedValue(() => 0.34 * Math.pow(avg.value, 1.2));
  const cordKnobY = useDerivedValue(() => HEAD + h * 0.56 + avg.value * h * 0.12);
  const cordPath = useDerivedValue(() => {
    const b = Skia.PathBuilder.Make();
    const x0 = w + 14;
    const sw = Math.max(-12, Math.min(12, sway.value * 7));
    b.moveTo(x0, 4);
    b.quadTo(x0 + sw * 0.15, cordKnobY.value * 0.5, x0 + sw, cordKnobY.value);
    return b.build();
  });
  const knobT = useDerivedValue(() => {
    const sw = Math.max(-12, Math.min(12, sway.value * 7));
    return [{ translateX: w + 14 + sw }, { translateY: cordKnobY.value }, { rotate: -sw * 0.012 }];
  });
  const glow = useDerivedValue(() => avg.value * 0.5);

  const rail = Math.min(RAIL, 12);
  const wrapStyle = StyleSheet.flatten([{ width: w + PAD_R, height: h + PAD_B }, style]);
  const canvasStyle = StyleSheet.flatten([{ position: "absolute" as const, left: 0, top: 0, width: w + PAD_R, height: h + PAD_B }]);
  const slatIdx = useMemo(() => Array.from({ length: n }, (_, i) => i), [n]);

  return (
    <View style={wrapStyle} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      <View style={[styles.window, { width: w, height: h }]} pointerEvents="none">
        {children ?? <SunsetScene w={w} h={h} />}
      </View>
      <Canvas style={canvasStyle} pointerEvents="none">
        {/* light through the gaps */}
        <Group opacity={beamOp}>
          <Path path={deco.beams}>
            <LinearGradient start={vec(0, HEAD)} end={vec(0, h)} colors={["rgba(255,236,190,0.9)", "rgba(255,236,190,0)"]} />
          </Path>
        </Group>
        <Group opacity={glow}>
          <Rect x={0} y={0} width={w} height={h}>
            <RadialGradient c={vec(w * 0.5, h * 0.4)} r={w * 0.8} colors={["rgba(255,230,180,0.25)", "rgba(255,230,180,0)"]} />
          </Rect>
        </Group>

        {/* slats */}
        {slatIdx.map((i) => (
          <Slat key={i} i={i} n={n} pitch={pitch} w={w} ang={ang} color={color} />
        ))}

        {/* ladder strings */}
        <Path path={deco.cords} style="stroke" strokeWidth={0.9} color="rgba(120,108,92,0.85)" />
        <Path path={deco.rungs} style="stroke" strokeWidth={1.1} color="rgba(120,108,92,0.7)" />

        {/* head rail */}
        <RoundedRect x={-3} y={0} width={w + 6} height={HEAD - 1} r={3}>
          <LinearGradient start={vec(0, 0)} end={vec(0, HEAD)} colors={["#f6f2ea", "#bdb5a4", "#8f8777"]} />
        </RoundedRect>
        <Rect x={-3} y={HEAD - 2} width={w + 6} height={1.2} color="rgba(0,0,0,0.3)" />

        {/* bottom rail */}
        <RoundedRect x={-2} y={h - rail} width={w + 4} height={rail} r={3}>
          <LinearGradient start={vec(0, h - rail)} end={vec(0, h)} colors={["#d8d0be", "#a39a86", "#6f6757"]} />
        </RoundedRect>
        <Rect x={0} y={h - rail + 1} width={w} height={1.2} color="rgba(255,255,255,0.55)" />
        <Rect x={-2} y={h} width={w + 4} height={5} color="rgba(0,0,0,0.18)" />

        {/* window frame */}
        <RoundedRect x={-6} y={-6} width={w + 12} height={h + 12} r={8} style="stroke" strokeWidth={12} color="#2b2620" />
        <RoundedRect x={0} y={0} width={w} height={h} r={3} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.18)" />

        {/* draw cord */}
        <Path path={cordPath} style="stroke" strokeWidth={2} strokeCap="round" color="#d9cfb8" />
        <Group transform={knobT}>
          <Rect x={-1.2} y={0} width={2.4} height={10} color="#d9cfb8" />
          <RoundedRect x={-4} y={8} width={8} height={18} r={3.5}>
            <LinearGradient start={vec(-4, 0)} end={vec(4, 0)} colors={["#a8967a", "#f0e4c8", "#8d7c62"]} />
          </RoundedRect>
          <Rect x={-3} y={26} width={6} height={9} color="#d9cfb8" />
          <Rect x={-3} y={26} width={1.2} height={9} color="rgba(0,0,0,0.15)" />
          <Rect x={0} y={26} width={1} height={9} color="rgba(0,0,0,0.15)" />
        </Group>
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({
  window: { position: "absolute", left: 0, top: 0, overflow: "hidden", borderRadius: 3, backgroundColor: "#1b1648" },
});
