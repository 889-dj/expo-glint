import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, LinearGradient, Path, RadialGradient, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import Animated, { Easing, runOnJS, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, withTiming } from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * HoldButtonPane — an emergency glass pane, fire-alarm style. Press and hold
 * your thumb on the glass: it glows under the pressure and hairline cracks
 * spread outward from the touch, more and more of them. Hold long enough and
 * the pane shatters into shards that fall away, revealing the button behind.
 * Let go early and the cracks fade out.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type HoldButtonPaneProps = {
  label?: string;
  doneLabel?: string;
  /** How long to hold, in ms. */
  holdMs?: number;
  onConfirm?: () => void;
  width?: number;
  height?: number;
  /** Frame colour. */
  frameColor?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  /** Set to false to turn haptic feedback off. */
  haptics?: boolean;
};

const COLS = 7;
const ROWS = 4;
const NSH = COLS * ROWS * 2;
const SH = 7; // floats per shard: dx dy rot vx vy vr delay
const PADB = 220; // canvas room below the pane for falling shards
const PADS = 30;

type Tri = { cx: number; cy: number; pts: [number, number][] };
type Crack = { path: ReturnType<ReturnType<typeof Skia.PathBuilder.Make>["build"]>; th: number; span: number };

function makeRng(seed0: number) {
  let s = seed0;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

export function HoldButtonPane({
  label = "HOLD TO BREAK",
  doneLabel = "ALARM SENT",
  holdMs = 2000,
  onConfirm,
  width = 280,
  height = 200,
  frameColor = "#d4202a",
  style,
  textStyle,
  haptics = true,
}: HoldButtonPaneProps) {
  const W = width;
  const H = height;
  const wx = 16;
  const wy = 50;
  const ww = W - 32;
  const wh = H - 66;
  const buzz = useHaptics(haptics);
  const [done, setDone] = useState(false);

  const prog = useSharedValue(0);
  const cp = useSharedValue(0);
  const fade = useSharedValue(0);
  const hold = useSharedValue(0);
  const doneSV = useSharedValue(0);
  const press = useSharedValue(0);
  const time = useSharedValue(0);
  const tx = useSharedValue(ww / 2);
  const ty = useSharedValue(wh / 2);
  const flash = useSharedValue(0);
  const shardsOn = useSharedValue(0);
  const shT = useSharedValue(0);
  const glassA = useSharedValue(1);
  const shx = useSharedValue(0);
  const shy = useSharedValue(0);
  const glow = useSharedValue(0);
  const holdSV = useSharedValue(holdMs);
  const shards = useSharedValue<number[]>(new Array(NSH * SH).fill(0));
  const origin = useRef({ x: 0, y: 0 });
  const rootRef = useRef<{ measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cbs = useRef({ onConfirm });
  cbs.current = { onConfirm };

  useEffect(() => {
    holdSV.value = Math.max(300, holdMs);
  }, [holdMs, holdSV]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const finish = useCallback(() => {
    setDone(true);
    cbs.current.onConfirm?.();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setDone(false);
      doneSV.value = 0;
      shardsOn.value = 0;
      glow.value = 0;
      shards.value = new Array(NSH * SH).fill(0);
      glassA.value = withTiming(1, { duration: 450, easing: Easing.out(Easing.quad) });
    }, 2600);
  }, [doneSV, shardsOn, glow, shards, glassA]);

  // ---- geometry: shards (jittered grid split into triangles) and a crack network ----
  const geo = useMemo(() => {
    const rnd = makeRng(11);
    const vx: number[][] = [];
    for (let r = 0; r <= ROWS; r++) {
      const row: number[] = [];
      for (let c = 0; c <= COLS; c++) row.push(c);
      vx.push(row);
    }
    const P = (r: number, c: number): [number, number] => {
      const edge = r === 0 || r === ROWS || c === 0 || c === COLS;
      const jx = edge && (c === 0 || c === COLS) ? 0 : (rnd() - 0.5) * (ww / COLS) * 0.55;
      const jy = edge && (r === 0 || r === ROWS) ? 0 : (rnd() - 0.5) * (wh / ROWS) * 0.55;
      return [(c / COLS) * ww + jx, (r / ROWS) * wh + jy];
    };
    const grid: [number, number][][] = [];
    for (let r = 0; r <= ROWS; r++) {
      const row: [number, number][] = [];
      for (let c = 0; c <= COLS; c++) row.push(P(r, c));
      grid.push(row);
    }
    const tris: Tri[] = [];
    const add = (a: [number, number], b: [number, number], c: [number, number]) => {
      const cx = (a[0] + b[0] + c[0]) / 3;
      const cy = (a[1] + b[1] + c[1]) / 3;
      tris.push({ cx, cy, pts: [[a[0] - cx, a[1] - cy], [b[0] - cx, b[1] - cy], [c[0] - cx, c[1] - cy]] });
    };
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const a = grid[r][c];
        const b = grid[r][c + 1];
        const d = grid[r + 1][c];
        const e = grid[r + 1][c + 1];
        if (rnd() < 0.5) {
          add(a, b, e);
          add(a, e, d);
        } else {
          add(a, b, d);
          add(b, e, d);
        }
      }
    }
    const shardPaths = tris.map((t) => {
      const b = Skia.PathBuilder.Make();
      b.moveTo(t.pts[0][0], t.pts[0][1]);
      b.lineTo(t.pts[1][0], t.pts[1][1]);
      b.lineTo(t.pts[2][0], t.pts[2][1]);
      b.close();
      return b.build();
    });

    // cracks, drawn around (0,0) and translated to the touch point
    const cr = makeRng(5);
    const cracks: Crack[] = [];
    const NR = 11;
    const rayPts: [number, number][][] = [];
    for (let i = 0; i < NR; i++) {
      let a = (i / NR) * Math.PI * 2 + (cr() - 0.5) * 0.5;
      let x = 0;
      let y = 0;
      const len = 80 + cr() * 90;
      const seg = 7;
      const line: [number, number][] = [[0, 0]];
      const b = Skia.PathBuilder.Make();
      b.moveTo(0, 0);
      for (let s = 0; s < seg; s++) {
        a += (cr() - 0.5) * 0.55;
        x += Math.cos(a) * (len / seg);
        y += Math.sin(a) * (len / seg);
        b.lineTo(x, y);
        line.push([x, y]);
      }
      rayPts.push(line);
      cracks.push({ path: b.build(), th: 0.03 + i * 0.05, span: 0.32 });
      // a fork off the middle of this ray
      if (i % 2 === 0 || cr() < 0.4) {
        const k = 2 + Math.floor(cr() * 3);
        let ba = Math.atan2(line[k + 1][1] - line[k][1], line[k + 1][0] - line[k][0]) + (cr() < 0.5 ? -1 : 1) * (0.5 + cr() * 0.5);
        let bx = line[k][0];
        let by = line[k][1];
        const bb = Skia.PathBuilder.Make();
        bb.moveTo(bx, by);
        const bl = 30 + cr() * 50;
        for (let s = 0; s < 4; s++) {
          ba += (cr() - 0.5) * 0.7;
          bx += Math.cos(ba) * (bl / 4);
          by += Math.sin(ba) * (bl / 4);
          bb.lineTo(bx, by);
        }
        cracks.push({ path: bb.build(), th: 0.03 + i * 0.05 + 0.12, span: 0.3 });
      }
    }
    // spider-web rings joining neighbouring rays
    [2, 4, 6].forEach((k, ri) => {
      const b = Skia.PathBuilder.Make();
      let pen = false;
      for (let i = 0; i < NR; i++) {
        const a = rayPts[i][k];
        const c = rayPts[(i + 1) % NR][k];
        if (cr() < 0.25) {
          pen = false;
          continue;
        }
        if (!pen) {
          b.moveTo(a[0], a[1]);
          pen = true;
        }
        b.lineTo((a[0] + c[0]) / 2 + (cr() - 0.5) * 5, (a[1] + c[1]) / 2 + (cr() - 0.5) * 5);
        b.lineTo(c[0], c[1]);
      }
      cracks.push({ path: b.build(), th: 0.22 + ri * 0.2, span: 0.3 });
    });

    const glare1 = Skia.PathBuilder.Make();
    glare1.moveTo(ww * 0.12, 0);
    glare1.lineTo(ww * 0.32, 0);
    glare1.lineTo(ww * 0.12, wh);
    glare1.lineTo(-ww * 0.08, wh);
    glare1.close();
    const glare2 = Skia.PathBuilder.Make();
    glare2.moveTo(ww * 0.36, 0);
    glare2.lineTo(ww * 0.42, 0);
    glare2.lineTo(ww * 0.22, wh);
    glare2.lineTo(ww * 0.16, wh);
    glare2.close();
    return { tris, shardPaths, cracks, glare1: glare1.build(), glare2: glare2.build() };
  }, [ww, wh]);

  const centers = useMemo(() => geo.tris.flatMap((t) => [t.cx, t.cy]), [geo]);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (dt <= 0) return;
    time.value += dt;
    const live = hold.value === 1 && doneSV.value === 0;
    press.value += ((live ? 1 : 0) - press.value) * (1 - Math.exp(-dt * 14));
    let p = prog.value;
    let fin = false;
    if (doneSV.value === 0) {
      if (live) {
        p = Math.min(1, p + (dt * 1000) / holdSV.value);
        cp.value = p;
        fade.value = 1;
        if (p >= 1) fin = true;
      } else {
        p = Math.max(0, p - dt * 0.9);
        if (fade.value > 0) {
          fade.value = Math.max(0, fade.value - dt * 1.7);
          if (fade.value === 0) cp.value = 0;
        }
      }
    }
    // haptics: the glass gives twice before it goes
    if (live && !fin) {
      if (prog.value < 0.35 && p >= 0.35) runOnJS(buzz)("tick");
      if (prog.value < 0.7 && p >= 0.7) runOnJS(buzz)("light");
    }
    prog.value = p;

    // the pane trembles just before it goes
    const amp = live ? Math.max(0, (p - 0.6) / 0.4) * 1.3 : 0;
    shx.value = (Math.random() - 0.5) * 2 * amp;
    shy.value = (Math.random() - 0.5) * 2 * amp * 0.6;

    if (flash.value > 0) flash.value = Math.max(0, flash.value - dt * 3.4);
    if (doneSV.value === 1) glow.value = Math.min(1, glow.value + dt * 2);

    if (fin) {
      doneSV.value = 1;
      runOnJS(buzz)("heavy"); // shatter
      flash.value = 1;
      shardsOn.value = 1;
      shT.value = 0;
      glassA.value = 0;
      cp.value = 0;
      fade.value = 0;
      const ix = tx.value;
      const iy = ty.value;
      shards.modify((a) => {
        "worklet";
        for (let i = 0; i < NSH; i++) {
          const o = i * SH;
          const dx = centers[i * 2] - ix;
          const dy = centers[i * 2 + 1] - iy;
          const d = Math.sqrt(dx * dx + dy * dy) + 1;
          const sp = 40 + 260 / (1 + d / 60);
          a[o] = 0;
          a[o + 1] = 0;
          a[o + 2] = 0;
          a[o + 3] = (dx / d) * sp * 0.6 + (Math.random() - 0.5) * 40;
          a[o + 4] = (dy / d) * sp * 0.35 - 30 + Math.random() * 20;
          a[o + 5] = (Math.random() - 0.5) * 9;
          a[o + 6] = d * 0.0009 + Math.random() * 0.14;
        }
        return a;
      });
      runOnJS(finish)();
    }
    if (shardsOn.value === 1) {
      shT.value += dt;
      const now = shT.value;
      shards.modify((a) => {
        "worklet";
        for (let i = 0; i < NSH; i++) {
          const o = i * SH;
          if (now < a[o + 6]) continue;
          a[o + 4] += 1100 * dt;
          a[o] += a[o + 3] * dt;
          a[o + 1] += a[o + 4] * dt;
          a[o + 2] += a[o + 5] * dt;
        }
        return a;
      });
    }
  });

  // ---- touch -----------------------------------------------------------------
  const measure = useCallback(() => {
    rootRef.current?.measureInWindow((x, y) => {
      origin.current = { x, y };
    });
  }, []);
  const down = (e: GestureResponderEvent) => {
    if (doneSV.value === 1) return;
    const n = e.nativeEvent as unknown as { pageX?: number; pageY?: number; clientX?: number; clientY?: number; touches?: { pageX?: number; pageY?: number; clientX?: number; clientY?: number }[] };
    const t = n.touches?.[0];
    const px = n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? origin.current.x + wx + ww / 2;
    const py = n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? origin.current.y + wy + wh / 2;
    measure();
    if (cp.value < 0.03) {
      tx.value = Math.max(14, Math.min(ww - 14, px - origin.current.x - wx));
      ty.value = Math.max(14, Math.min(wh - 14, py - origin.current.y - wy));
    }
    hold.value = 1;
  };
  const up = useCallback(() => {
    hold.value = 0;
  }, [hold]);

  // ---- derived drawing state -------------------------------------------------
  const thumbTf = useDerivedValue(() => [{ translateX: tx.value }, { translateY: ty.value }, { scale: 0.75 + 0.5 * cp.value }]);
  const thumbOp = useDerivedValue(() => press.value * (0.55 + 0.25 * Math.sin(time.value * 9)));
  const crackOp = useDerivedValue(() => Math.min(1, fade.value));
  const crackTf = useDerivedValue(() => [{ translateX: tx.value }, { translateY: ty.value }]);
  const glassOp = useDerivedValue(() => glassA.value);
  const shardsOp = useDerivedValue(() => shardsOn.value);
  const flashOp = useDerivedValue(() => flash.value * 0.85);
  const pressTint = useDerivedValue(() => 0.05 + 0.1 * cp.value * press.value);
  const btnGlow = useDerivedValue(() => glow.value * (0.55 + 0.45 * Math.sin(time.value * 6)));
  const btnPulse = useDerivedValue(() => [{ translateX: ww / 2 }, { translateY: wh / 2 }, { scale: 1 + 0.25 * ((time.value * 1.4) % 1) }]);
  const btnPulseOp = useDerivedValue(() => glow.value * (1 - ((time.value * 1.4) % 1)) * 0.6);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shx.value }, { translateY: shy.value }] }));
  const hdrStyle = useAnimatedStyle(() => ({ opacity: 1 - 0.0 * glow.value }));

  const flat = StyleSheet.flatten([{ width: W, height: H }, style]) as ViewStyle;
  const clip = useMemo(() => Skia.RRectXY(Skia.XYWHRect(0, 0, ww, wh), 5, 5), [ww, wh]);

  return (
    <View style={flat} pointerEvents="box-none">
      <Animated.View ref={(n: unknown) => { rootRef.current = n as typeof rootRef.current; }} onLayout={measure} style={[{ width: W, height: H }, shakeStyle]}>
        <Canvas style={{ position: "absolute", left: -PADS, top: -PADS, width: W + PADS * 2, height: H + PADS + PADB }} pointerEvents="none">
          <Group transform={[{ translateX: PADS }, { translateY: PADS }]}>
            {/* frame */}
            <RoundedRect x={3} y={6} width={W} height={H} r={14} color="rgba(0,0,0,0.35)" />
            <RoundedRect x={0} y={0} width={W} height={H} r={14}>
              <LinearGradient start={vec(0, 0)} end={vec(W, H)} colors={["#ff5a5f", frameColor, "#8a1219"]} />
            </RoundedRect>
            <RoundedRect x={1} y={1} width={W - 2} height={H - 2} r={13} style="stroke" strokeWidth={1.4} color="rgba(255,255,255,0.35)" />
            <RoundedRect x={6} y={6} width={W - 12} height={H - 12} r={9} style="stroke" strokeWidth={1} color="rgba(0,0,0,0.25)" />
            {[
              [12, 12],
              [W - 12, 12],
              [12, H - 12],
              [W - 12, H - 12],
            ].map(([sx, sy], i) => (
              <Group key={i}>
                <Circle c={vec(sx, sy)} r={4.2}>
                  <RadialGradient c={vec(sx - 1, sy - 1)} r={6} colors={["#f4f4f5", "#8b8f98", "#3f3f46"]} />
                </Circle>
                <Path path={`M ${sx - 2.6} ${sy + 1} L ${sx + 2.6} ${sy - 1}`} style="stroke" strokeWidth={0.9} color="rgba(0,0,0,0.6)" />
              </Group>
            ))}
            {/* header plate */}
            <RoundedRect x={wx} y={14} width={ww} height={26} r={5} color="rgba(0,0,0,0.28)" />

            {/* everything inside the window */}
            <Group transform={[{ translateX: wx }, { translateY: wy }]}>
              <Group clip={clip}>
                {/* the recess and the button behind the glass */}
                <RoundedRect x={0} y={0} width={ww} height={wh} r={5}>
                  <LinearGradient start={vec(0, 0)} end={vec(0, wh)} colors={["#0d0d10", "#1d1d22", "#0b0b0d"]} />
                </RoundedRect>
                <Group transform={btnPulse} opacity={btnPulseOp}>
                  <Circle c={vec(0, 0)} r={42} style="stroke" strokeWidth={2} color="#ff6a5e" />
                </Group>
                <Circle c={vec(ww / 2, wh / 2)} r={58} color="#ff3b30" opacity={btnGlow}>
                  <RadialGradient c={vec(ww / 2, wh / 2)} r={58} colors={["rgba(255,70,50,0.7)", "rgba(255,70,50,0)"]} />
                </Circle>
                <Circle c={vec(ww / 2, wh / 2 + 3)} r={41} color="rgba(0,0,0,0.6)" />
                <Circle c={vec(ww / 2, wh / 2)} r={40}>
                  <LinearGradient start={vec(ww / 2 - 40, wh / 2 - 40)} end={vec(ww / 2 + 40, wh / 2 + 40)} colors={["#e5e7eb", "#7c818a", "#2a2c31"]} />
                </Circle>
                <Circle c={vec(ww / 2, wh / 2)} r={33}>
                  <RadialGradient c={vec(ww / 2 - 9, wh / 2 - 11)} r={44} colors={["#ff8a7e", "#e0261b", "#7d0f0a"]} positions={[0, 0.5, 1]} />
                </Circle>
                <Circle c={vec(ww / 2 - 10, wh / 2 - 12)} r={9} color="rgba(255,255,255,0.22)" />

                {/* intact glass */}
                <Group opacity={glassOp}>
                  <RoundedRect x={0} y={0} width={ww} height={wh} r={5} color="rgba(176,222,240,0.2)" />
                  <RoundedRect x={0} y={0} width={ww} height={wh} r={5} color="#ffffff" opacity={pressTint} />
                  <Path path={geo.glare1} color="rgba(255,255,255,0.1)" />
                  <Path path={geo.glare2} color="rgba(255,255,255,0.12)" />
                  <RoundedRect x={0.7} y={0.7} width={ww - 1.4} height={wh - 1.4} r={4.5} style="stroke" strokeWidth={1.4} color="rgba(255,255,255,0.4)" />
                </Group>

                {/* thumb glow */}
                <Group transform={thumbTf} opacity={thumbOp}>
                  <Circle c={vec(0, 0)} r={46}>
                    <RadialGradient c={vec(0, 0)} r={46} colors={["rgba(255,246,222,0.95)", "rgba(255,196,120,0.4)", "rgba(255,160,90,0)"]} positions={[0, 0.4, 1]} />
                  </Circle>
                  <Circle c={vec(0, 0)} r={13} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.45)" />
                </Group>

                {/* hairline cracks */}
                <Group transform={crackTf} opacity={crackOp}>
                  {geo.cracks.map((c, i) => (
                    <CrackLine key={i} path={c.path} th={c.th} span={c.span} cp={cp} />
                  ))}
                </Group>
              </Group>
            </Group>

            {/* shards: they leave the window and fall over the frame */}
            <Group transform={[{ translateX: wx }, { translateY: wy }]} opacity={shardsOp}>
              {geo.tris.map((t, i) => (
                <Shard key={i} i={i} cx={t.cx} cy={t.cy} path={geo.shardPaths[i]} buf={shards} />
              ))}
            </Group>
            <Group transform={[{ translateX: wx }, { translateY: wy }]}>
              <RoundedRect x={0} y={0} width={ww} height={wh} r={5} color="#fff7e0" opacity={flashOp} />
            </Group>
          </Group>
        </Canvas>

        <Animated.View style={[{ position: "absolute", left: wx, top: 14, width: ww, height: 26, alignItems: "center", justifyContent: "center" }, hdrStyle]} pointerEvents="none">
          <Text numberOfLines={1} style={[styles.header, done ? styles.headerDone : null, textStyle]}>
            {done ? doneLabel : label}
          </Text>
        </Animated.View>
        <View pointerEvents="none" style={{ position: "absolute", left: wx, top: wy, width: ww, height: wh, alignItems: "center", justifyContent: "center" }}>
          <Text style={styles.sos}>SOS</Text>
        </View>

        {/* touch target: the window */}
        <View
          style={{ position: "absolute", left: wx, top: wy, width: ww, height: wh }}
          onTouchStart={down}
          onTouchEnd={up}
          onTouchCancel={up}
          accessibilityRole="button"
        />
      </Animated.View>
    </View>
  );
}

function CrackLine({ path, th, span, cp }: { path: Crack["path"]; th: number; span: number; cp: { value: number } }) {
  const end = useDerivedValue(() => {
    const v = (cp.value - th) / span;
    return v < 0 ? 0 : v > 1 ? 1 : v * (2 - v);
  });
  return (
    <>
      <Path path={path} style="stroke" strokeWidth={2.2} strokeJoin="round" strokeCap="round" color="rgba(0,0,0,0.3)" start={0} end={end} />
      <Path path={path} style="stroke" strokeWidth={0.9} strokeJoin="round" strokeCap="round" color="rgba(255,255,255,0.92)" start={0} end={end} />
    </>
  );
}

function Shard({ i, cx, cy, path, buf }: { i: number; cx: number; cy: number; path: Crack["path"]; buf: { value: number[] } }) {
  const tf = useDerivedValue(() => [
    { translateX: cx + buf.value[i * SH] },
    { translateY: cy + buf.value[i * SH + 1] },
    { rotate: buf.value[i * SH + 2] },
  ]);
  const op = useDerivedValue(() => Math.max(0, 1 - Math.max(0, buf.value[i * SH + 1] - 10) / 260));
  return (
    <Group transform={tf} opacity={op}>
      <Path path={path} color="rgba(190,228,244,0.3)" />
      <Path path={path} style="stroke" strokeWidth={1} strokeJoin="round" color="rgba(255,255,255,0.7)" />
    </Group>
  );
}

const styles = StyleSheet.create({
  header: { color: "#fff5f5", fontSize: 13, fontWeight: "800", letterSpacing: 2.4 },
  headerDone: { color: "#fde68a" },
  sos: { color: "#fff", fontSize: 15, fontWeight: "900", letterSpacing: 1.5, opacity: 0.92, marginTop: 1 },
});
