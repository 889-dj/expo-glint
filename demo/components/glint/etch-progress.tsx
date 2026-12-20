import { useCallback, useEffect, useMemo, useRef } from "react";
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Circle,
  DashPathEffect,
  Group,
  LinearGradient,
  Path,
  Points,
  RadialGradient,
  RoundedRect,
  Skia,
  type SkPath,
  rect,
  rrect,
  vec,
} from "@shopify/react-native-skia";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  type SharedValue,
} from "react-native-reanimated";

/**
 * EtchProgress — an Etch A Sketch as a progress indicator. A red plastic frame,
 * a grey aluminium-dust screen and two white knobs. `progress` (0..1) draws one
 * continuous line made only of right angles, zigzagging across the screen, with
 * the stylus dot at its tip. The knobs turn with the stylus: the left one with
 * its x, the right one with its y.
 *
 * Shake it and the picture goes: drag quickly back and forth across the frame
 * (or tap SHAKE) and the frame rattles, the line breaks into dust that falls
 * away, and the screen starts again. An etch can't be un-drawn, so lowering
 * `progress` clears the screen too and the line redraws up to the new value.
 *
 * With no `progress` it runs a demo that fills itself, shakes itself, and
 * repeats (`autoPlay`).
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type EtchProgressProps = {
  /** 0..1, as a number or a Reanimated shared value. Leave out for the self-filling demo. */
  progress?: number | SharedValue<number>;
  /** Fill itself, shake itself, repeat. Only applies when `progress` is not passed. */
  autoPlay?: boolean;
  /** Frame colour. */
  color?: string;
  /** Called when the screen is shaken clear (by hand, by the SHAKE button, or by the demo). */
  onShake?: () => void;
  /** Width in px. Height is 0.8 of it. */
  width?: number;
  /** Demo only: ms to fill the screen. */
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

type Dust = { x: number[]; y: number[]; vx: number[]; vy: number[] };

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
function ptX(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0;
}

export function EtchProgress({
  progress,
  autoPlay = true,
  color = "#d4262c",
  onShake,
  width = 300,
  duration = 10000,
  style,
}: EtchProgressProps) {
  const W = width;
  const H = width * 0.8;
  const sx0 = W * 0.075;
  const sy0 = H * 0.075;
  const sw = W - sx0 * 2;
  const sh = H * 0.58;
  const kr = Math.min(W * 0.095, (H - sy0 - sh) / 2 - 6);
  const kcy = sy0 + sh + (H - sy0 - sh) / 2;
  const kcxL = W * 0.17;
  const kcxR = W * 0.83;

  // The route: serpentine rows, each broken into a staircase of small jogs.
  const route = useMemo(() => {
    let seed = 11;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const m = Math.max(9, sw * 0.055);
    const rows = 5;
    const gap = (sh - m * 2) / (rows - 1);
    const px: number[] = [m];
    const py: number[] = [m];
    const push = (x: number, y: number) => {
      if (Math.abs(x - px[px.length - 1]) + Math.abs(y - py[py.length - 1]) > 0.01) {
        px.push(x);
        py.push(y);
      }
    };
    let x = m;
    let y = m;
    for (let r = 0; r < rows; r++) {
      const dir = r % 2 === 0 ? 1 : -1;
      const base = m + r * gap;
      const xEnd = dir === 1 ? sw - m : m;
      const steps = 4 + (r % 2);
      const x0 = x;
      for (let k = 0; k < steps; k++) {
        const t = (k + 1) / steps;
        const nx = k === steps - 1 ? xEnd : x0 + (xEnd - x0) * (t + (rnd() - 0.5) * (0.5 / steps));
        if (k === steps - 1) {
          y = base;
          push(x, y);
        }
        push(nx, y);
        x = nx;
        if (k < steps - 2) {
          y = base + (rnd() - 0.5) * gap * 0.6;
          push(x, y);
        }
      }
      if (r < rows - 1) {
        y = m + (r + 1) * gap;
        push(x, y);
      }
    }
    const cum: number[] = [0];
    for (let i = 1; i < px.length; i++) cum.push(cum[i - 1] + Math.abs(px[i] - px[i - 1]) + Math.abs(py[i] - py[i - 1]));
    const b = Skia.PathBuilder.Make();
    b.moveTo(px[0], py[0]);
    for (let i = 1; i < px.length; i++) b.lineTo(px[i], py[i]);
    return { px, py, cum, total: cum[cum.length - 1], path: b.build() };
  }, [sw, sh]);

  const ticks = useMemo(() => {
    const mk = (cx: number) => {
      const b = Skia.PathBuilder.Make();
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        b.moveTo(cx + Math.cos(a) * kr * 0.84, kcy + Math.sin(a) * kr * 0.84);
        b.lineTo(cx + Math.cos(a) * kr * 0.97, kcy + Math.sin(a) * kr * 0.97);
      }
      return b.build();
    };
    return { l: mk(kcxL), r: mk(kcxR) };
  }, [kr, kcy, kcxL, kcxR]);

  const screenClip = useMemo(() => rrect(rect(0, 0, sw, sh), 5, 5), [sw, sh]);

  // State (UI thread).
  const shown = useSharedValue(0); // drawn share of the route
  const phase = useSharedValue(0); // 0 drawing, 1 dusting
  const dustT = useSharedValue(0);
  const dust = useSharedValue<Dust>({ x: [], y: [], vx: [], vy: [] });
  const autoT = useSharedValue(0);
  const hold = useSharedValue(0);
  const clk = useSharedValue(0);
  const stX = useSharedValue(route.px[0]);
  const stY = useSharedValue(route.py[0]);
  const kL = useSharedValue(0);
  const kR = useSharedValue(0);
  const wobAmp = useSharedValue(0);
  const dragX = useSharedValue(0);
  const dragS = useSharedValue(0);
  const offX = useSharedValue(0);
  const shakeReq = useSharedValue(0);
  const progSV = useSharedValue(0);
  const autoSV = useSharedValue(0);
  const ctlSV = useSharedValue(0);
  const durSV = useSharedValue(duration);

  const progSrc: SharedValue<number> = typeof progress === "object" ? progress : progSV;
  const ctl = progress !== undefined;
  useEffect(() => {
    if (typeof progress === "number") progSV.value = Math.min(1, Math.max(0, progress));
  }, [progress, progSV]);
  useEffect(() => {
    ctlSV.value = ctl ? 1 : 0;
    autoSV.value = !ctl && autoPlay ? 1 : 0;
  }, [ctl, autoPlay, ctlSV, autoSV]);
  useEffect(() => {
    durSV.value = Math.max(1500, duration);
  }, [duration, durSV]);

  const shakeRef = useRef(onShake);
  shakeRef.current = onShake;
  const fireShake = useCallback(() => {
    shakeRef.current?.();
  }, []);

  const { px, py, cum, total } = route;
  const scl = W / 300;

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    if (dt <= 0) return;
    clk.value += dt;

    const at = (d: number) => {
      "worklet";
      let i = 1;
      const n = cum.length;
      while (i < n - 1 && cum[i] < d) i++;
      const seg = cum[i] - cum[i - 1] || 1;
      const f = Math.min(1, Math.max(0, (d - cum[i - 1]) / seg));
      return { x: px[i - 1] + (px[i] - px[i - 1]) * f, y: py[i - 1] + (py[i] - py[i - 1]) * f };
    };
    const startDust = (fire: boolean) => {
      "worklet";
      if (shown.value > 0.004 && phase.value === 0) {
        const len = shown.value * total;
        const n = Math.min(120, Math.max(24, Math.round(shown.value * 120)));
        const d: Dust = { x: [], y: [], vx: [], vy: [] };
        for (let i = 0; i < n; i++) {
          const p = at(Math.random() * len);
          d.x.push(p.x + (Math.random() - 0.5) * 2);
          d.y.push(p.y + (Math.random() - 0.5) * 2);
          d.vx.push((Math.random() - 0.5) * 70 * scl);
          d.vy.push((Math.random() - 0.3) * 40 * scl);
        }
        dust.value = d;
        dustT.value = 0;
        phase.value = 1;
      }
      wobAmp.value = 1;
      if (fire) runOnJS(fireShake)();
    };

    if (shakeReq.value === 1) {
      shakeReq.value = 0;
      startDust(true);
    }

    if (phase.value === 1) {
      dustT.value += dt / 1.15;
      if (dustT.value >= 1) {
        dustT.value = 0;
        phase.value = 0;
        shown.value = 0;
        if (autoSV.value === 1) {
          autoT.value = 0;
          hold.value = -0.35;
        }
      }
    } else {
      let tgt = 0;
      if (autoSV.value === 1 && ctlSV.value === 0) {
        if (autoT.value < 1) {
          hold.value = Math.min(hold.value + dt, 0);
          if (hold.value >= 0) autoT.value = Math.min(1, autoT.value + (dt * 1000) / durSV.value);
        } else {
          hold.value += dt;
          if (hold.value > 1.5) {
            hold.value = 0;
            startDust(true);
          }
        }
        tgt = autoT.value;
      } else {
        tgt = Math.min(1, Math.max(0, progSrc.value));
      }
      const delta = tgt - shown.value;
      if (delta < -0.03 && ctlSV.value === 1) {
        startDust(false); // can't un-draw an etch
      } else if (delta > 0) {
        shown.value += Math.min(delta, dt * (0.22 + delta * 3));
      } else {
        shown.value = tgt;
      }
    }

    const p = at(shown.value * total);
    stX.value = p.x;
    stY.value = p.y;
    const kc = Math.min(1, dt * 18);
    kL.value += (((p.x / sw) * 3 * Math.PI) - kL.value) * kc;
    kR.value += (((p.y / sh) * 4 * Math.PI) - kR.value) * kc;

    // Frame wobble: follows a hard drag, rattles after a shake.
    wobAmp.value *= Math.exp(-dt * 4.2);
    dragS.value += (dragX.value * 0.18 - dragS.value) * Math.min(1, dt * 20);
    offX.value = dragS.value + Math.sin(clk.value * 52) * wobAmp.value * 7 * scl;
  });

  // Quick back-and-forth drag detection (JS side: refs and a shared flag only).
  const sk = useRef({ last: 0, start: 0, dir: 0, leg: 0, hits: [] as number[] });
  const onStart = (e: GestureResponderEvent) => {
    const x = ptX(e);
    sk.current = { last: x, start: x, dir: 0, leg: 0, hits: [] };
  };
  const onMove = (e: GestureResponderEvent) => {
    const x = ptX(e);
    const s = sk.current;
    const dx = x - s.last;
    s.last = x;
    dragX.value = Math.max(-80, Math.min(80, x - s.start));
    if (Math.abs(dx) < 0.5) return;
    const d = dx > 0 ? 1 : -1;
    if (s.dir === 0 || d === s.dir) {
      s.leg += Math.abs(dx);
    } else {
      if (s.leg > 22 * scl) {
        const now = Date.now();
        s.hits.push(now);
        s.hits = s.hits.filter((t) => now - t < 900);
        if (s.hits.length >= 3) {
          shakeReq.value = 1;
          s.hits = [];
        }
      }
      s.leg = Math.abs(dx);
    }
    s.dir = d;
  };
  const onEnd = () => {
    dragX.value = 0;
  };

  const frameStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offX.value }, { rotate: `${offX.value * 0.12}deg` }],
  }));

  const endSV = shown;
  const lineOp = useDerivedValue(() => (phase.value === 1 ? Math.max(0, 1 - dustT.value * 1.8) : 1));
  const dustOp = useDerivedValue(() => (phase.value === 1 ? Math.max(0, 1 - Math.pow(dustT.value, 1.4)) : 0));
  const dustPts = useDerivedValue(() => {
    const d = dust.value;
    const t = dustT.value;
    const out: { x: number; y: number }[] = [];
    if (phase.value !== 1) return out;
    for (let i = 0; i < d.x.length; i++) out.push({ x: d.x[i] + d.vx[i] * t, y: d.y[i] + d.vy[i] * t + 150 * scl * t * t });
    return out;
  });
  const dustPtsHi = useDerivedValue(() => dustPts.value.map((p) => ({ x: p.x - 0.7, y: p.y - 0.7 })));
  const stylusOp = useDerivedValue(() => (phase.value === 1 ? Math.max(0, 1 - dustT.value * 4) : 1));
  const tfL = useDerivedValue(() => [{ rotate: kL.value }]);
  const tfR = useDerivedValue(() => [{ rotate: kR.value }]);

  const flat = StyleSheet.flatten([{ width: W, height: H }, style]) as ViewStyle;
  const dark = mix(color, "#000000", 0.42);
  const lw = 2.6 * scl;

  const knob = (cx: number, tf: SharedValue<{ rotate: number }[]>, tk: SkPath) => (
    <Group>
      <Circle cx={cx + 1.5} cy={kcy + 3.5} r={kr + 2} color="rgba(0,0,0,0.38)">
        <Blur blur={3.5} />
      </Circle>
      <Circle cx={cx} cy={kcy} r={kr + 3} color={dark} />
      <Circle cx={cx} cy={kcy} r={kr + 3} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.12)" />
      <Group transform={tf} origin={vec(cx, kcy)}>
        <Circle cx={cx} cy={kcy} r={kr}>
          <RadialGradient c={vec(cx - kr * 0.3, kcy - kr * 0.35)} r={kr * 1.4} colors={["#ffffff", "#f1f1f2", "#cfcfd3"]} positions={[0, 0.55, 1]} />
        </Circle>
        <Path path={tk} style="stroke" strokeWidth={1.5 * scl} color="rgba(120,120,128,0.45)" />
        <Circle cx={cx} cy={kcy} r={kr * 0.66} style="stroke" strokeWidth={1.2} color="rgba(120,120,128,0.35)" />
        <Circle cx={cx + kr * 0.46} cy={kcy} r={kr * 0.15} color="rgba(110,110,118,0.75)" />
        <Circle cx={cx + kr * 0.46 - 0.6} cy={kcy - 0.6} r={kr * 0.11} color="rgba(255,255,255,0.6)" />
        <Path path={`M ${cx} ${kcy} L ${cx + kr * 0.3} ${kcy}`} style="stroke" strokeWidth={2} color="rgba(120,120,128,0.4)" />
      </Group>
      <Circle cx={cx} cy={kcy} r={kr}>
        <RadialGradient c={vec(cx - kr * 0.4, kcy - kr * 0.5)} r={kr * 0.9} colors={["rgba(255,255,255,0.55)", "rgba(255,255,255,0)"]} />
      </Circle>
    </Group>
  );

  return (
    <View style={flat} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      <Animated.View style={[StyleSheet.absoluteFill, frameStyle]}>
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <RoundedRect x={0} y={0} width={W} height={H} r={14 * scl}>
            <LinearGradient start={vec(0, 0)} end={vec(W * 0.3, H)} colors={[mix(color, "#ffffff", 0.2), color, mix(color, "#000000", 0.28)]} positions={[0, 0.45, 1]} />
          </RoundedRect>
          <RoundedRect x={1} y={1} width={W - 2} height={H - 2} r={14 * scl} style="stroke" strokeWidth={1.5} color="rgba(255,255,255,0.22)" />
          {/* bezel */}
          <RoundedRect x={sx0 - 5} y={sy0 - 5} width={sw + 10} height={sh + 10} r={8 * scl}>
            <LinearGradient start={vec(0, sy0)} end={vec(0, sy0 + sh + 10)} colors={[mix(color, "#000000", 0.55), dark, mix(color, "#ffffff", 0.12)]} />
          </RoundedRect>
          <RoundedRect x={sx0} y={sy0} width={sw} height={sh} r={5 * scl}>
            <LinearGradient start={vec(0, sy0)} end={vec(sw * 0.4, sy0 + sh)} colors={["#c9cccf", "#b4b8bb", "#a3a7ab"]} />
          </RoundedRect>
          <Group transform={[{ translateX: sx0 }, { translateY: sy0 }]} clip={screenClip}>
            <RoundedRect x={0} y={0} width={sw} height={16} r={0}>
              <LinearGradient start={vec(0, 0)} end={vec(0, 16)} colors={["rgba(0,0,0,0.22)", "rgba(0,0,0,0)"]} />
            </RoundedRect>
            <RoundedRect x={0} y={0} width={14} height={sh} r={0}>
              <LinearGradient start={vec(0, 0)} end={vec(14, 0)} colors={["rgba(0,0,0,0.14)", "rgba(0,0,0,0)"]} />
            </RoundedRect>
            <Group opacity={lineOp}>
              {/* shadow, body, grain and highlight of the etched line */}
              <Group transform={[{ translateX: 0.9 }, { translateY: 1.3 }]}>
                <Path path={route.path} style="stroke" strokeWidth={lw * 1.5} strokeJoin="miter" strokeCap="butt" color="rgba(0,0,0,0.28)" start={0} end={endSV}>
                  <Blur blur={1.1} />
                </Path>
              </Group>
              <Path path={route.path} style="stroke" strokeWidth={lw} strokeJoin="miter" strokeCap="butt" color="#4b4e53" start={0} end={endSV} />
              <Path path={route.path} style="stroke" strokeWidth={lw * 0.85} strokeJoin="miter" strokeCap="butt" color="rgba(214,218,222,0.4)" start={0} end={endSV}>
                <DashPathEffect intervals={[1, 2.6]} />
              </Path>
              <Group transform={[{ translateX: -0.5 }, { translateY: -0.6 }]}>
                <Path path={route.path} style="stroke" strokeWidth={lw * 0.32} strokeJoin="miter" strokeCap="butt" color="rgba(190,195,200,0.85)" start={0} end={endSV} />
              </Group>
            </Group>
            <Group opacity={dustOp}>
              <Points points={dustPts} mode="points" strokeWidth={2.3 * scl} strokeCap="round" color="#5a5e63" />
              <Points points={dustPtsHi} mode="points" strokeWidth={1.4 * scl} strokeCap="round" color="#d9dcdf" />
            </Group>
            <Group opacity={stylusOp}>
              <Circle cx={stX} cy={stY} r={4.4 * scl} color="rgba(0,0,0,0.25)">
                <Blur blur={1.5} />
              </Circle>
              <Circle cx={stX} cy={stY} r={3 * scl} color="#25272a" />
              <Circle cx={stX} cy={stY} r={1.2 * scl} color="rgba(255,255,255,0.7)" />
            </Group>
          </Group>
          <RoundedRect x={sx0} y={sy0} width={sw} height={sh} r={5 * scl} style="stroke" strokeWidth={1.2} color="rgba(0,0,0,0.35)" />
          {knob(kcxL, tfL, ticks.l)}
          {knob(kcxR, tfR, ticks.r)}
        </Canvas>
        <View style={[styles.plate, { bottom: H * 0.05 }]} pointerEvents="box-none">
          <Pressable
            onPress={() => {
              shakeReq.value = 1;
            }}
            hitSlop={8}
            style={({ pressed }) => [styles.shake, { borderColor: "rgba(255,255,255,0.5)", opacity: pressed ? 0.6 : 1 }]}
          >
            <Text style={[styles.shakeText, { fontSize: 9 * scl + 1 }]}>SHAKE</Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  plate: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  shake: { paddingHorizontal: 12, paddingVertical: 4, borderRadius: 99, borderWidth: 1, backgroundColor: "rgba(0,0,0,0.12)" },
  shakeText: { color: "rgba(255,255,255,0.9)", fontWeight: "800", letterSpacing: 2 },
});
