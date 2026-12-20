import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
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
  Rect,
  Skia,
  rect,
  rrect,
  vec,
} from "@shopify/react-native-skia";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * ScratchOff — a lottery-style silver foil card. Drag a finger over it: a coin
 * follows your fingertip, tilting with the stroke, and wherever it goes the
 * foil is scraped away along the path, leaving a thin bevelled edge. The foil
 * is brushed metal with fine grain, an embossed lattice and glitter that
 * twinkles, and its sheen slides as you move. Little flakes of foil jump off
 * where you scratch and tumble down off the card. Scratch away about 55% and
 * the rest sweeps off by itself in a wave of flakes, the prize pops, and
 * `onReveal` fires.
 *
 * Pass anything as `children` for what is underneath (a default prize shows
 * otherwise).
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type ScratchOffProps = {
  /** What is hidden under the foil. Defaults to a prize. */
  children?: ReactNode;
  width?: number;
  height?: number;
  /** Called once, after the foil has swept away. */
  onReveal?: () => void;
  /** Width of the scratch in px. */
  brushSize?: number;
  /** Share of the foil (0..1) that has to be scratched to clear the rest. */
  threshold?: number;
  style?: StyleProp<ViewStyle>;
};

const PAD = 28; // canvas bleed so flakes can fall past the card
const PAD_BOTTOM = 130;
const MAX_FLAKES = 54;
const STRIDE = 8; // x, y, vx, vy, rot, size, life, spin
const CELL = 8;
const COIN_R = 19;

function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number; locationX?: number; locationY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  const x = n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0;
  const y = n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0;
  return { x, y, lx: n.locationX ?? t?.locationX, ly: n.locationY ?? t?.locationY };
}

export function ScratchOff({
  children,
  width = 280,
  height = 170,
  onReveal,
  brushSize = 34,
  threshold = 0.55,
  style,
}: ScratchOffProps) {
  const w = width;
  const h = height;
  const radius = 18;

  const pts = useSharedValue<number[]>([]); // flat triples: [1 = stroke start / 0 = continue, x, y]
  const cx = useSharedValue(w / 2);
  const cy = useSharedValue(h / 2);
  const px = useSharedValue(w / 2);
  const py = useSharedValue(h / 2);
  const down = useSharedValue(0);
  const coinOn = useSharedValue(0);
  const lean = useSharedValue(0);
  const t = useSharedValue(0);
  const sweep = useSharedValue(0);
  const pop = useSharedValue(0);
  const fk = useSharedValue<number[]>(new Array(MAX_FLAKES * STRIDE).fill(0));

  const [finished, setFinished] = useState(false);
  const stroke = useRef<number[]>([]);
  const origin = useRef({ x: 0, y: 0 });
  const last = useRef<{ x: number; y: number } | null>(null);
  const active = useRef(false);
  const done = useRef(false);
  const boxRef = useRef<ComponentRef<typeof View>>(null);

  const grid = useMemo(() => {
    const cols = Math.ceil(w / CELL);
    const rows = Math.ceil(h / CELL);
    return { cols, rows, cells: new Uint8Array(cols * rows), count: 0 };
  }, [w, h]);
  useEffect(() => {
    stroke.current = [];
    pts.value = [];
    done.current = false;
    setFinished(false);
    sweep.value = 0;
    pop.value = 0;
  }, [w, h, pts, sweep, pop]);

  // ---- static foil texture ------------------------------------------------
  const tex = useMemo(() => {
    const r = rng(7331);
    const n = Math.round((w * h) / 55);
    const dark = Array.from({ length: n }, () => vec(r() * w, r() * h));
    const light = Array.from({ length: n }, () => vec(r() * w, r() * h));
    const glit = [0, 1, 2].map(() => Array.from({ length: 34 }, () => vec(r() * w, r() * h)));
    let brush = "";
    for (let y = 1; y < h; y += 2.1) {
      for (let k = 0; k < 2; k++) {
        const x1 = r() * w * 0.8;
        brush += `M${x1.toFixed(1)} ${y.toFixed(1)}H${(x1 + w * (0.25 + r() * 0.6)).toFixed(1)}`;
      }
    }
    let lat = "";
    const step = 24;
    for (let x = -h; x < w + h; x += step) lat += `M${x} 0L${x + h} ${h}M${x + h} 0L${x} ${h}`;
    return { dark, light, glit, brush, lat };
  }, [w, h]);

  // ---- derived drawing values ---------------------------------------------
  const scratchPath = useDerivedValue(() => {
    const b = Skia.PathBuilder.Make();
    const a = pts.value;
    for (let i = 0; i + 2 < a.length; i += 3) {
      if (a[i] === 1) {
        b.moveTo(a[i + 1], a[i + 2]);
        b.lineTo(a[i + 1] + 0.01, a[i + 2]);
      } else {
        b.lineTo(a[i + 1], a[i + 2]);
      }
    }
    return b.build();
  });
  const foilStart = useDerivedValue(() => {
    const s = Math.sin(t.value * 0.5) * w * 0.18 + (cx.value - w / 2) * 0.6;
    return vec(-0.2 * w + s, 0);
  });
  const foilEnd = useDerivedValue(() => {
    const s = Math.sin(t.value * 0.5) * w * 0.18 + (cx.value - w / 2) * 0.6;
    return vec(0.8 * w + s, h * 0.5);
  });
  const g0 = useDerivedValue(() => 0.1 + 0.9 * Math.pow(Math.max(0, Math.sin(t.value * 3.1)), 3));
  const g1 = useDerivedValue(() => 0.1 + 0.9 * Math.pow(Math.max(0, Math.sin(t.value * 2.3 + 2.1)), 3));
  const g2 = useDerivedValue(() => 0.1 + 0.9 * Math.pow(Math.max(0, Math.sin(t.value * 3.7 + 4.2)), 3));
  const band = w * 0.35;
  const swStart = useDerivedValue(() => vec(sweep.value * (w + band) - band, 0));
  const swEnd = useDerivedValue(() => vec(sweep.value * (w + band), band * 0.3));
  const flakePath = useDerivedValue(() => {
    const b = Skia.PathBuilder.Make();
    const a = fk.value;
    for (let i = 0; i < MAX_FLAKES; i++) {
      const o = i * STRIDE;
      const life = a[o + 6];
      if (life <= 0) continue;
      const s = a[o + 5] * Math.min(1, life / 0.35);
      const r = a[o + 4];
      const c = Math.cos(r);
      const sn = Math.sin(r);
      const x = a[o];
      const y = a[o + 1];
      b.moveTo(x + c * s, y + sn * s);
      b.lineTo(x - sn * s * 0.55, y + c * s * 0.55);
      b.lineTo(x - c * s * 0.8, y - sn * s * 0.8);
      b.lineTo(x + sn * s * 0.45, y - c * s * 0.45);
      b.close();
    }
    return b.build();
  });
  const coinT = useDerivedValue(() => [
    { translateX: PAD + cx.value },
    { translateY: PAD + cy.value },
    { rotate: lean.value },
    { translateX: COIN_R * 0.78 },
    { translateY: -COIN_R * 0.78 },
    { scale: 0.7 + 0.3 * coinOn.value },
    { scaleY: 0.92 },
  ]);
  const coinOp = useDerivedValue(() => Math.min(1, coinOn.value * 1.4));
  const contentStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 + 0.06 * pop.value }] }));

  // ---- flakes, sheen clock, coin lean: all on the UI thread ----------------
  useFrameCallback((info) => {
    const dt = Math.min(0.04, (info.timeSincePreviousFrame ?? 16) / 1000);
    t.value += dt;
    const dx = cx.value - px.value;
    const dy = cy.value - py.value;
    px.value = cx.value;
    py.value = cy.value;
    const sp = Math.sqrt(dx * dx + dy * dy);
    const target = Math.max(-0.5, Math.min(0.5, dx * 0.04)) - 0.55;
    lean.value += (target - lean.value) * Math.min(1, dt * 12);

    let spawnN = 0;
    if (down.value === 1 && sp > 0.8) spawnN = Math.min(3, Math.floor(sp / 5) + (Math.random() < 0.4 ? 1 : 0));
    const sw = sweep.value;
    const sweeping = sw > 0 && sw < 1;
    const sweepX = sw * (w + band) - band * 0.5;
    const brisk = Math.min(1, sp / 14);
    fk.modify((a) => {
      "worklet";
      const spawn = (x: number, y: number, vx: number, vy: number) => {
        for (let i = 0; i < MAX_FLAKES; i++) {
          const o = i * STRIDE;
          if (a[o + 6] <= 0) {
            a[o] = x;
            a[o + 1] = y;
            a[o + 2] = vx;
            a[o + 3] = vy;
            a[o + 4] = Math.random() * 6.28;
            a[o + 5] = 1.8 + Math.random() * 3.2;
            a[o + 6] = 0.9 + Math.random() * 0.9;
            a[o + 7] = (Math.random() - 0.5) * 14;
            return;
          }
        }
      };
      for (let k = 0; k < spawnN; k++) {
        spawn(
          cx.value + (Math.random() - 0.5) * 10,
          cy.value + (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 90 + dx * 6,
          -30 - Math.random() * 110 * (0.4 + brisk),
        );
      }
      if (sweeping) {
        for (let k = 0; k < 3; k++) spawn(sweepX + (Math.random() - 0.5) * 30, Math.random() * h, 60 + Math.random() * 120, -40 - Math.random() * 90);
      }
      for (let i = 0; i < MAX_FLAKES; i++) {
        const o = i * STRIDE;
        if (a[o + 6] <= 0) continue;
        a[o + 6] -= dt;
        a[o + 3] += 820 * dt;
        a[o + 2] *= 1 - 1.4 * dt;
        a[o] += (a[o + 2] + Math.sin(t.value * 9 + i * 1.7) * 26) * dt;
        a[o + 1] += a[o + 3] * dt;
        a[o + 4] += a[o + 7] * dt;
        if (a[o + 1] > h + PAD_BOTTOM - 8) a[o + 6] = 0;
      }
      return a;
    });
  });

  // ---- touch ----------------------------------------------------------------
  const markCells = useCallback(
    (x: number, y: number) => {
      const rr = (brushSize / 2) * 0.85;
      const c0 = Math.max(0, Math.floor((x - rr) / CELL));
      const c1 = Math.min(grid.cols - 1, Math.floor((x + rr) / CELL));
      const r0 = Math.max(0, Math.floor((y - rr) / CELL));
      const r1 = Math.min(grid.rows - 1, Math.floor((y + rr) / CELL));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const ddx = c * CELL + CELL / 2 - x;
          const ddy = r * CELL + CELL / 2 - y;
          if (ddx * ddx + ddy * ddy <= rr * rr) {
            const k = r * grid.cols + c;
            if (!grid.cells[k]) {
              grid.cells[k] = 1;
              grid.count++;
            }
          }
        }
      }
    },
    [brushSize, grid],
  );

  const finish = useCallback(() => {
    setFinished(true);
    onReveal?.();
  }, [onReveal]);

  const reveal = useCallback(() => {
    if (done.current) return;
    done.current = true;
    active.current = false;
    down.value = 0;
    coinOn.value = withTiming(0, { duration: 260 });
    sweep.value = withTiming(1, { duration: 800, easing: Easing.inOut(Easing.cubic) }, (fin) => {
      "worklet";
      if (fin) {
        pop.value = withSequence(withTiming(1, { duration: 140 }), withSpring(0, { damping: 9, stiffness: 180 }));
        runOnJS(finish)();
      }
    });
  }, [coinOn, down, finish, pop, sweep]);

  const push = (flag: number, x: number, y: number) => {
    const a = stroke.current;
    a.push(flag, x, y);
    if (a.length > 9000) {
      // thin out the oldest points so very long scribbles stay cheap
      const keep: number[] = [];
      let n = 0;
      for (let i = 0; i < a.length; i += 3) {
        if (a[i] === 1 || i > a.length * 0.5 || n++ % 2 === 0) keep.push(a[i], a[i + 1], a[i + 2]);
      }
      stroke.current = keep;
    }
    pts.value = stroke.current.slice();
  };

  const local = (e: GestureResponderEvent, first: boolean) => {
    const p = pt(e);
    if (first) {
      if (p.lx != null && p.ly != null) origin.current = { x: p.x - p.lx, y: p.y - p.ly };
      else boxRef.current?.measureInWindow((x, y) => (origin.current = { x, y }));
    }
    return {
      x: Math.max(0, Math.min(w, p.x - origin.current.x)),
      y: Math.max(0, Math.min(h, p.y - origin.current.y)),
    };
  };

  const onStart = (e: GestureResponderEvent) => {
    if (done.current) return;
    const p = local(e, true);
    active.current = true;
    last.current = p;
    cx.value = p.x;
    cy.value = p.y;
    px.value = p.x;
    py.value = p.y;
    down.value = 1;
    coinOn.value = withSpring(1, { damping: 14, stiffness: 220 });
    push(1, p.x, p.y);
    markCells(p.x, p.y);
  };
  const onMove = (e: GestureResponderEvent) => {
    if (!active.current || done.current) return;
    const p = local(e, false);
    cx.value = p.x;
    cy.value = p.y;
    const l = last.current;
    if (l) {
      const ddx = p.x - l.x;
      const ddy = p.y - l.y;
      const d = Math.sqrt(ddx * ddx + ddy * ddy);
      if (d < 2.5) return;
      const steps = Math.ceil(d / 3);
      for (let i = 1; i <= steps; i++) markCells(l.x + (ddx * i) / steps, l.y + (ddy * i) / steps);
    }
    last.current = p;
    push(0, p.x, p.y);
    if (grid.count / (grid.cols * grid.rows) >= threshold) reveal();
  };
  const onEnd = () => {
    if (!active.current) return;
    active.current = false;
    down.value = 0;
    coinOn.value = withTiming(0, { duration: 220 });
  };

  const foilColors = ["#8d939c", "#dde1e7", "#a7adb6", "#fafbfc", "#7d838d", "#c7ccd4", "#8d939c"];
  const clip = useMemo(() => rrect(rect(0, 0, w, h), radius, radius), [w, h]);
  const canvasStyle = StyleSheet.flatten([
    { position: "absolute" as const, left: -PAD, top: -PAD, width: w + PAD * 2, height: h + PAD + PAD_BOTTOM },
  ]);

  return (
    <View
      ref={boxRef}
      style={[{ width: w, height: h }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <View style={[styles.under, { borderRadius: radius }]}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.center, contentStyle]}>
            {children ?? (
              <View style={styles.center}>
                <Text style={styles.kicker}>YOU WON</Text>
                <Text style={styles.prize}>£50</Text>
                <Text style={styles.sub}>gift card</Text>
              </View>
            )}
          </Animated.View>
        </View>
        <Canvas style={canvasStyle} pointerEvents="none">
          <Group transform={[{ translateX: PAD }, { translateY: PAD }]}>
            {finished ? null : (
              <Group clip={clip}>
                <Group layer>
                  <Rect x={0} y={0} width={w} height={h}>
                    <LinearGradient start={foilStart} end={foilEnd} colors={foilColors} mode="mirror" />
                  </Rect>
                  <Path path={tex.brush} style="stroke" strokeWidth={0.7} color="rgba(255,255,255,0.09)" />
                  <Path path={tex.lat} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.16)" />
                  <Group transform={[{ translateX: 1.2 }, { translateY: 1.2 }]}>
                    <Path path={tex.lat} style="stroke" strokeWidth={1} color="rgba(40,46,56,0.14)" />
                  </Group>
                  <Circle cx={w / 2} cy={h / 2} r={Math.min(w, h) * 0.3} style="stroke" strokeWidth={2} color="rgba(255,255,255,0.28)" />
                  <Circle cx={w / 2 + 1.2} cy={h / 2 + 1.2} r={Math.min(w, h) * 0.3} style="stroke" strokeWidth={1.6} color="rgba(40,46,56,0.2)" />
                  <Circle cx={w / 2} cy={h / 2} r={Math.min(w, h) * 0.17} style="stroke" strokeWidth={1.2} color="rgba(255,255,255,0.22)" />
                  <Points points={tex.dark} mode="points" style="stroke" strokeWidth={1} color="rgba(30,36,46,0.16)" />
                  <Points points={tex.light} mode="points" style="stroke" strokeWidth={1} color="rgba(255,255,255,0.4)" />
                  <Group opacity={g0}>
                    <Points points={tex.glit[0]} mode="points" style="stroke" strokeWidth={2.4} strokeCap="round" color="white" />
                  </Group>
                  <Group opacity={g1}>
                    <Points points={tex.glit[1]} mode="points" style="stroke" strokeWidth={2} strokeCap="round" color="#fffbe8" />
                  </Group>
                  <Group opacity={g2}>
                    <Points points={tex.glit[2]} mode="points" style="stroke" strokeWidth={2.8} strokeCap="round" color="#eef6ff" />
                  </Group>
                  <Rect x={0} y={0} width={w} height={h} style="stroke" strokeWidth={3} color="rgba(255,255,255,0.35)" />
                  {/* bevel around the scratches, only where foil is left */}
                  <Path path={scratchPath} style="stroke" strokeWidth={brushSize + 5} strokeCap="round" strokeJoin="round" color="rgba(35,40,50,0.5)" blendMode="srcATop">
                    <Blur blur={1.2} />
                  </Path>
                  <Group transform={[{ translateX: -1.3 }, { translateY: -1.3 }]}>
                    <Path path={scratchPath} style="stroke" strokeWidth={brushSize + 4} strokeCap="round" strokeJoin="round" color="rgba(255,255,255,0.55)" blendMode="srcATop" />
                  </Group>
                  {/* the scratch itself */}
                  <Path path={scratchPath} style="stroke" strokeWidth={brushSize} strokeCap="round" strokeJoin="round" color="black" blendMode="clear" />
                  {/* the sweep that clears the rest */}
                  <Rect x={0} y={0} width={w} height={h} blendMode="dstOut">
                    <LinearGradient start={swStart} end={swEnd} colors={["rgba(0,0,0,1)", "rgba(0,0,0,0)"]} />
                  </Rect>
                </Group>
              </Group>
            )}
            {/* flakes falling off */}
            <Path path={flakePath} color="#e4e8ee" />
            <Path path={flakePath} style="stroke" strokeWidth={0.6} color="rgba(60,66,78,0.7)" />
          </Group>

          {/* the coin */}
          <Group transform={coinT} opacity={coinOp}>
            <Circle cx={4} cy={6} r={COIN_R} color="rgba(0,0,0,0.4)">
              <Blur blur={4} />
            </Circle>
            <Circle cx={0} cy={0} r={COIN_R}>
              <RadialGradient c={vec(-6, -7)} r={COIN_R * 1.7} colors={["#fbeab0", "#d0a64a", "#7d5a1c"]} />
            </Circle>
            <Circle cx={0} cy={0} r={COIN_R - 1} style="stroke" strokeWidth={1.8} color="rgba(90,60,10,0.55)">
              <DashPathEffect intervals={[1.3, 1.3]} />
            </Circle>
            <Circle cx={0} cy={0} r={COIN_R * 0.66} style="stroke" strokeWidth={1.2} color="rgba(255,244,200,0.55)" />
            <Circle cx={0} cy={0} r={COIN_R * 0.66 - 1.2} style="stroke" strokeWidth={0.8} color="rgba(90,60,10,0.4)" />
            <Circle cx={-6} cy={-7} r={5} color="rgba(255,255,255,0.4)">
              <Blur blur={3} />
            </Circle>
          </Group>
        </Canvas>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  under: {
    position: "absolute",
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
    backgroundColor: "#fff4d6",
    borderWidth: 1,
    borderColor: "rgba(0,0,0,0.12)",
  },
  center: { alignItems: "center", justifyContent: "center" },
  kicker: { fontSize: 12, fontWeight: "800", letterSpacing: 5, color: "#9a6b12" },
  prize: { fontSize: 64, fontWeight: "900", color: "#1d1a14", lineHeight: 70 },
  sub: { fontSize: 13, fontWeight: "700", letterSpacing: 2, color: "#7a6a45", textTransform: "uppercase" },
});
