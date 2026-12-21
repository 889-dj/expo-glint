import { useCallback, useEffect, useMemo, useRef } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Circle, Group, LinearGradient, Oval, Path, Points, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import Animated, { useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";

/**
 * TestTubeRack — a wooden rack holding glass test tubes of coloured liquid,
 * for multi-step progress. Each tube fills with a springy rise; the liquid
 * surface is a wavy line that levels with gravity and sloshes when the rack
 * tilts (phone motion via expo-sensors if it is installed, or drag sideways).
 * Bubbles rise through the liquid. When a tube is full its glass glows and its
 * label lights up.
 *
 * `progress` is either an array (0..1 per tube) or one number that fills the
 * tubes in sequence. Leave it out and it auto-demos.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 * Optional: expo-sensors (tilt)
 */

export type TestTubeRackProps = {
  /** Array of 0..1 per tube, or a single 0..1 that fills the tubes in sequence. Omit to auto-demo. */
  progress?: number | number[];
  /** Liquid colour per tube (cycled). */
  colors?: string[];
  /** Number of tubes (1..5). */
  tubes?: number;
  /** Slosh with the phone's motion, or by dragging sideways. */
  tilt?: boolean;
  /** Label under each tube. */
  labels?: string[];
  /** Wood colour of the rack. */
  woodColor?: string;
  /** Width of the rack in px (it is 0.93x as tall). */
  size?: number;
  style?: StyleProp<ViewStyle>;
};

const PALETTE = ["#34d399", "#38bdf8", "#f472b6", "#fbbf24", "#a78bfa"];

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, t: number) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const r = (i: number) => {
    const v = Math.round(x[i] + (y[i] - x[i]) * t);
    return Number.isFinite(v) ? v : 0;
  };
  return `rgb(${r(0)},${r(1)},${r(2)})`;
}
function seeded(n: number) {
  "worklet";
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}
type TouchBits = { pageX?: number; clientX?: number };
function ptX(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0;
}

type Geo = {
  s: number;
  W: number;
  H: number;
  rimTop: number;
  boardTop: number;
  baseTop: number;
  yFull: number;
  yBot: number;
  hw: number;
  iw: number;
};

function tubePath(cx: number, hw: number, top: number, bot: number) {
  const k = 0.5523 * hw;
  const cyB = bot - hw;
  const b = Skia.PathBuilder.Make();
  b.moveTo(cx - hw, top);
  b.lineTo(cx - hw, cyB);
  b.cubicTo(cx - hw, cyB + k, cx - k, bot, cx, bot);
  b.cubicTo(cx + k, bot, cx + hw, cyB + k, cx + hw, cyB);
  b.lineTo(cx + hw, top);
  return b;
}

function Tube({
  i,
  cx,
  geo,
  color,
  lv,
  psi,
  rip,
  clk,
}: {
  i: number;
  cx: number;
  geo: Geo;
  color: string;
  lv: SharedValue<number[]>;
  psi: SharedValue<number[]>;
  rip: SharedValue<number[]>;
  clk: SharedValue<number>;
}) {
  const { s, rimTop, yFull, yBot, hw, iw } = geo;
  const paths = useMemo(() => {
    const outer = tubePath(cx, hw, rimTop, yBot).build();
    const inner = tubePath(cx, iw, rimTop, yBot - 1.6 * s);
    inner.close();
    return { outer, inner: inner.build() };
  }, [cx, hw, iw, rimTop, yBot, s]);

  const dark = mix(color, "#000000", 0.4);
  const light = mix(color, "#ffffff", 0.45);
  const yEmpty = yBot - 1.6 * s;

  const surf = useDerivedValue(() => {
    const f = Math.max(0, Math.min(1.05, lv.value[i] ?? 0));
    const ys = yEmpty - f * (yEmpty - yFull);
    const slope = Math.max(-0.9, Math.min(0.9, Math.tan(Math.max(-1, Math.min(1, psi.value[i] ?? 0)))));
    const rp = (rip.value[i] ?? 0) * 1.7 * s;
    const ph = clk.value * 11 + i * 1.7;
    const fill = Skia.PathBuilder.Make();
    const line = Skia.PathBuilder.Make();
    const N = 10;
    for (let k = 0; k <= N; k++) {
      const u = (k / N) * 2 - 1;
      const x = cx + u * iw;
      const y = ys + slope * u * iw - 1.8 * s * Math.pow(Math.abs(u), 4) + Math.sin(ph + u * 2.8) * rp;
      if (k === 0) {
        fill.moveTo(x, y);
        line.moveTo(x, y);
      } else {
        fill.lineTo(x, y);
        line.lineTo(x, y);
      }
    }
    fill.lineTo(cx + iw, yBot + 4 * s);
    fill.lineTo(cx - iw, yBot + 4 * s);
    fill.close();
    return { fill: fill.build(), line: line.build() };
  });
  const fillPath = useDerivedValue(() => surf.value.fill);
  const linePath = useDerivedValue(() => surf.value.line);
  const shown = useDerivedValue(() => ((lv.value[i] ?? 0) < 0.004 ? 0 : 1));
  const glow = useDerivedValue(() => {
    const g = Math.max(0, Math.min(1, ((lv.value[i] ?? 0) - 0.97) / 0.03));
    return g * (0.65 + 0.35 * Math.sin(clk.value * 3.5));
  });

  const bubblesBig = useDerivedValue(() => {
    const f = Math.max(0, Math.min(1, lv.value[i] ?? 0));
    const h = f * (yEmpty - yFull);
    const out: { x: number; y: number }[] = [];
    for (let k = 0; k < 2; k++) {
      const p = (clk.value * (0.28 + k * 0.07) + seeded(i * 7 + k)) % 1;
      out.push({ x: cx + Math.sin(clk.value * 1.6 + k * 2.4 + i) * iw * 0.45, y: yEmpty - 3 * s - p * Math.max(0, h - 8 * s) });
    }
    return out;
  });
  const bubblesSmall = useDerivedValue(() => {
    const f = Math.max(0, Math.min(1, lv.value[i] ?? 0));
    const h = f * (yEmpty - yFull);
    const out: { x: number; y: number }[] = [];
    for (let k = 0; k < 4; k++) {
      const p = (clk.value * (0.4 + k * 0.05) + seeded(i * 13 + k + 5)) % 1;
      out.push({ x: cx + Math.sin(clk.value * 2.2 + k * 1.3 + i * 2) * iw * 0.5, y: yEmpty - 2 * s - p * Math.max(0, h - 8 * s) });
    }
    return out;
  });
  const bubO = useDerivedValue(() => ((lv.value[i] ?? 0) > 0.05 ? 0.75 : 0));

  return (
    <>
      <RoundedRect x={cx - iw} y={rimTop} width={Math.max(0, 2 * iw)} height={Math.max(0, yBot - rimTop)} r={iw} color="rgba(190,225,255,0.07)" />
      <Group clip={paths.inner}>
        <Group opacity={shown}>
          <Path path={fillPath}>
            <LinearGradient start={vec(cx - iw, 0)} end={vec(cx + iw, 0)} colors={[dark, color, light, color, dark]} positions={[0, 0.3, 0.42, 0.7, 1]} />
          </Path>
          <Path path={linePath} color="rgba(255,255,255,0.6)" style="stroke" strokeWidth={Math.max(0.8, 1.3 * s)} />
          <Group opacity={bubO}>
            <Points points={bubblesBig} mode="points" color="rgba(255,255,255,0.55)" style="stroke" strokeWidth={Math.max(1, 3.2 * s)} strokeCap="round" />
            <Points points={bubblesSmall} mode="points" color="rgba(255,255,255,0.5)" style="stroke" strokeWidth={Math.max(1, 1.8 * s)} strokeCap="round" />
          </Group>
        </Group>
      </Group>
      <Group opacity={glow}>
        <Group>
          <Blur blur={5} />
          <Path path={paths.outer} color={color} style="stroke" strokeWidth={Math.max(2, 4 * s)} />
        </Group>
      </Group>
      <Path path={paths.outer} color="rgba(220,240,255,0.55)" style="stroke" strokeWidth={Math.max(0.8, 1.4 * s)} />
      <RoundedRect x={cx - hw - 1.8 * s} y={rimTop - 2 * s} width={2 * hw + 3.6 * s} height={Math.max(0, 4.4 * s)} r={2.2 * s} color="rgba(225,242,255,0.6)" style="stroke" strokeWidth={Math.max(0.8, 1.2 * s)} />
      <RoundedRect x={cx - hw + 3 * s} y={rimTop + 10 * s} width={2.4 * s} height={Math.max(0, yBot - rimTop - 40 * s)} r={1.2 * s} color="rgba(255,255,255,0.32)" />
      <RoundedRect x={cx + hw - 5 * s} y={rimTop + 20 * s} width={1.4 * s} height={Math.max(0, yBot - rimTop - 80 * s)} r={0.7 * s} color="rgba(255,255,255,0.14)" />
    </>
  );
}

function TubeLabel({ i, text, color, lv, clk, x, y, w, s }: { i: number; text: string; color: string; lv: SharedValue<number[]>; clk: SharedValue<number>; x: number; y: number; w: number; s: number }) {
  const st = useAnimatedStyle(() => {
    const g = Math.max(0, Math.min(1, ((lv.value[i] ?? 0) - 0.97) / 0.03));
    return { opacity: g * (0.7 + 0.3 * Math.sin(clk.value * 3.5)) };
  });
  const base = { fontSize: 9 * s, fontWeight: "700" as const, letterSpacing: 0.8, textAlign: "center" as const };
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: x - w / 2, top: y, width: w, height: 16 * s, alignItems: "center", justifyContent: "center" }}>
      <Text style={[base, { color: "rgba(60,30,10,0.75)" }]}>{text}</Text>
      <Animated.View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", borderRadius: 4 * s, backgroundColor: mix(color, "#000000", 0.55) }, st]}>
        <Text style={[base, { color, textShadowColor: color, textShadowRadius: 8, textShadowOffset: { width: 0, height: 0 } }]}>{text}</Text>
      </Animated.View>
    </View>
  );
}

export function TestTubeRack({
  progress,
  colors = PALETTE,
  tubes = 4,
  tilt = true,
  labels,
  woodColor = "#b07a45",
  size = 300,
  style,
}: TestTubeRackProps) {
  const n = Math.max(1, Math.min(5, Math.round(Number.isFinite(tubes) ? tubes : 4)));
  const s = Math.max(60, size) / 300;
  const W = 300 * s;
  const H = 280 * s;
  const pad = 22 * s;
  const slot = (W - 2 * pad) / n;
  const tw = Math.min(slot * 0.62, 46 * s);
  const geo: Geo = {
    s,
    W,
    H,
    rimTop: 26 * s,
    boardTop: 150 * s,
    baseTop: 232 * s,
    yFull: 40 * s,
    yBot: 231 * s,
    hw: tw / 2,
    iw: tw / 2 - 2.2 * s,
  };
  const palette = colors.length ? colors : PALETTE;
  const colOf = (i: number) => palette[i % palette.length];

  // targets
  const targets = useMemo(() => {
    if (progress == null) return [] as number[];
    const arr: number[] = [];
    for (let i = 0; i < n; i++) {
      let v = 0;
      if (Array.isArray(progress)) v = progress[i] ?? 0;
      else v = (Number.isFinite(progress) ? progress : 0) * n - i;
      arr.push(Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0)));
    }
    return arr;
  }, [progress, n]);

  const clk = useSharedValue(0);
  const targ = useSharedValue<number[]>(targets);
  const lv = useSharedValue<number[]>(new Array(n).fill(0));
  const lvV = useSharedValue<number[]>(new Array(n).fill(0));
  const psi = useSharedValue<number[]>(new Array(n).fill(0));
  const psiV = useSharedValue<number[]>(new Array(n).fill(0));
  const rip = useSharedValue<number[]>(new Array(n).fill(0));
  const grav = useSharedValue(0);
  const sensorG = useSharedValue(0);
  const dragG = useSharedValue(0);
  const touching = useSharedValue(0);

  useEffect(() => {
    targ.value = targets;
    const fit = (a: number[]) => Array.from({ length: n }, (_, i) => a[i] ?? 0);
    lv.value = fit(lv.value);
    lvV.value = fit(lvV.value);
    psi.value = fit(psi.value);
    psiV.value = fit(psiV.value);
    rip.value = fit(rip.value);
  }, [targets, n, targ, lv, lvV, psi, psiV, rip]);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    if (dt <= 0) return;
    clk.value += dt;
    const tg = targ.value;
    let p = 0;
    if (tg.length === 0) {
      const u = (clk.value / 15) % 1;
      p = u < 0.8 ? u / 0.8 : u < 0.9 ? 1 : 1 - (u - 0.9) / 0.1;
    }
    const gt = touching.value > 0.5 ? dragG.value : sensorG.value;
    grav.value += (gt - grav.value) * Math.min(1, dt * 10);
    const L = lv.value.slice();
    const LV = lvV.value.slice();
    const P = psi.value.slice();
    const PV = psiV.value.slice();
    const R = rip.value.slice();
    for (let i = 0; i < L.length; i++) {
      const t = tg.length === 0 ? Math.max(0, Math.min(1, p * L.length - i)) : (tg[i] ?? 0);
      LV[i] += ((t - L[i]) * 34 - LV[i] * 9) * dt;
      L[i] += LV[i] * dt;
      if (!Number.isFinite(L[i])) {
        L[i] = t;
        LV[i] = 0;
      }
      // the surface chases gravity: a loose, underdamped spring so it sloshes
      PV[i] += ((grav.value - P[i]) * (46 + i * 8) - PV[i] * (2.3 + i * 0.25)) * dt;
      P[i] += PV[i] * dt;
      if (!Number.isFinite(P[i])) {
        P[i] = 0;
        PV[i] = 0;
      }
      R[i] = Math.max(R[i] * Math.exp(-dt * 2.2), Math.min(1.3, Math.abs(PV[i]) * 0.3 + Math.abs(LV[i]) * 2.2));
    }
    lv.value = L;
    lvV.value = LV;
    psi.value = P;
    psiV.value = PV;
    rip.value = R;
  });

  // motion sensor, guarded
  useEffect(() => {
    if (!tilt) return;
    let live = true;
    let sub: { remove: () => void } | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Acc = require("expo-sensors")?.Accelerometer;
      if (Acc) {
        Promise.resolve(Acc.isAvailableAsync())
          .then((ok: boolean) => {
            if (!live || !ok) return;
            Acc.setUpdateInterval(40);
            sub = Acc.addListener(({ x }: { x: number }) => {
              const v = Number.isFinite(x) ? x : 0;
              sensorG.value = Math.max(-0.7, Math.min(0.7, v * 0.9));
            });
          })
          .catch(() => {});
      }
    } catch {
      // no sensor here: dragging still works
    }
    return () => {
      live = false;
      try {
        sub?.remove();
      } catch {
        // ignore
      }
      sensorG.value = 0;
    };
  }, [tilt, sensorG]);

  // drag to tilt
  const g = useRef({ on: false, sx: 0 });
  const onStart = (e: GestureResponderEvent) => {
    if (!tilt) return;
    g.current.on = true;
    g.current.sx = ptX(e);
    dragG.value = 0;
    touching.value = 1;
  };
  const onMove = (e: GestureResponderEvent) => {
    if (!tilt || !g.current.on) return;
    const d = (ptX(e) - g.current.sx) / (W * 0.4);
    dragG.value = Math.max(-0.75, Math.min(0.75, Number.isFinite(d) ? d : 0));
  };
  const onEnd = useCallback(() => {
    g.current.on = false;
    touching.value = 0;
  }, [touching]);

  // static wood
  const wood = useMemo(() => {
    const grain = Skia.PathBuilder.Make();
    const strips: [number, number, number, number][] = [
      [14 * s, geo.boardTop + 9 * s, W - 14 * s, 12 * s],
      [4 * s, geo.baseTop + 8 * s, W - 4 * s, 28 * s],
    ];
    strips.forEach(([x0, y0, x1, h], si) => {
      for (let k = 0; k < 6; k++) {
        const y = y0 + (h * (k + 0.5 + (seeded(si * 9 + k) - 0.5) * 0.5)) / 6;
        const xa = x0 + 6 * s + seeded(k + si * 31) * 20 * s;
        grain.moveTo(xa, y);
        grain.quadTo((xa + x1) / 2, y + (seeded(k + 7 + si) - 0.5) * 3 * s, x1 - 6 * s - seeded(k + si * 17) * 30 * s, y);
      }
    });
    return grain.build();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, W]);

  const sway = useDerivedValue(() => [{ rotate: grav.value * 0.05 }]);
  const lightWood = mix(woodColor, "#ffffff", 0.18);
  const darkWood = mix(woodColor, "#000000", 0.3);
  const darkerWood = mix(woodColor, "#000000", 0.5);
  const flat = StyleSheet.flatten([{ width: W, height: H }, style]) as ViewStyle;
  const cxs = Array.from({ length: n }, (_, i) => pad + slot * (i + 0.5));
  const bFront = geo.boardTop + 8 * s;
  const baseFront = geo.baseTop + 8 * s;

  return (
    <View style={flat} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Group transform={sway} origin={vec(W / 2, H - 6 * s)}>
          {/* contact shadow */}
          <Group>
            <Blur blur={6} />
            <Oval x={6 * s} y={H - 14 * s} width={Math.max(0, W - 12 * s)} height={12 * s} color="rgba(0,0,0,0.45)" />
          </Group>
          {/* side posts */}
          {[10 * s, W - 18 * s].map((x, k) => (
            <RoundedRect key={k} x={x} y={geo.boardTop} width={8 * s} height={Math.max(0, geo.baseTop - geo.boardTop + 4 * s)} r={2 * s} color={darkWood}>
              <LinearGradient start={vec(x, 0)} end={vec(x + 8 * s, 0)} colors={[mix(woodColor, "#000000", 0.2), darkWood, darkerWood]} />
            </RoundedRect>
          ))}
          {/* base: top face, front face */}
          <RoundedRect x={4 * s} y={geo.baseTop} width={Math.max(0, W - 8 * s)} height={Math.max(0, 8 * s)} r={3 * s} color={lightWood} />
          {/* board top face, with holes */}
          <RoundedRect x={14 * s} y={geo.boardTop} width={Math.max(0, W - 28 * s)} height={Math.max(0, 9 * s)} r={2 * s} color={lightWood} />
          {cxs.map((cx, i) => (
            <Oval key={i} x={cx - geo.hw - 2 * s} y={geo.boardTop + 1.2 * s} width={Math.max(0, 2 * geo.hw + 4 * s)} height={Math.max(0, 7 * s)} color="rgba(30,15,5,0.85)" />
          ))}

          {/* tubes */}
          {cxs.map((cx, i) => (
            <Tube key={i} i={i} cx={cx} geo={geo} color={colOf(i)} lv={lv} psi={psi} rip={rip} clk={clk} />
          ))}

          {/* board front */}
          <RoundedRect x={14 * s} y={bFront} width={Math.max(0, W - 28 * s)} height={Math.max(0, 13 * s)} r={2 * s}>
            <LinearGradient start={vec(0, bFront)} end={vec(0, bFront + 13 * s)} colors={[woodColor, darkWood]} />
          </RoundedRect>
          {/* base front */}
          <RoundedRect x={4 * s} y={baseFront} width={Math.max(0, W - 8 * s)} height={Math.max(0, 30 * s)} r={4 * s}>
            <LinearGradient start={vec(0, baseFront)} end={vec(0, baseFront + 30 * s)} colors={[woodColor, darkWood]} />
          </RoundedRect>
          <Path path={wood} color="rgba(50,25,8,0.3)" style="stroke" strokeWidth={Math.max(0.5, 0.8 * s)} />
          <RoundedRect x={4 * s} y={baseFront} width={Math.max(0, W - 8 * s)} height={Math.max(0, 1.6 * s)} r={0.8 * s} color="rgba(255,235,200,0.4)" />
        </Group>
      </Canvas>
      {cxs.map((cx, i) => (
        <TubeLabel key={i} i={i} text={labels?.[i] ?? `STEP ${i + 1}`} color={colOf(i)} lv={lv} clk={clk} x={cx} y={baseFront + 7 * s} w={Math.max(20, slot - 4 * s)} s={s} />
      ))}
    </View>
  );
}
