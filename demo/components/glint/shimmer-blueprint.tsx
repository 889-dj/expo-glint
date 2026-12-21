import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, Path, RadialGradient, RoundedRect, Skia, vec, type SkPath } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * ShimmerBlueprint — a loading placeholder drawn as a blueprint. Deep blue
 * paper with a faint grid; a bright drawing point traces the outline of the
 * block, its dimension lines with their tick marks and measurements, then the
 * inner shapes (by default an avatar and three text lines) in thin cyan lines.
 * The drawing holds for a beat, fades, and is drawn again.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type BlueprintShape =
  | { type: "rect"; x: number; y: number; width: number; height: number; radius?: number }
  | { type: "circle"; cx: number; cy: number; r: number };

export type ShimmerBlueprintProps = {
  width?: DimensionValue;
  height?: DimensionValue;
  borderRadius?: number;
  /** Paper colour. */
  baseColor?: string;
  /** Colour of the drawn lines. */
  lineColor?: string;
  /**
   * Inner shapes to trace, in px relative to the top-left corner of the
   * outlined block. Default: an avatar circle and three text lines.
   */
  shapes?: BlueprintShape[];
  /** Time of one full drawing, in ms. */
  duration?: number;
  /** Show the measurements next to the dimension lines. */
  labels?: boolean;
  style?: StyleProp<ViewStyle>;
};

type Poly = number[]; // flat x, y, x, y ...

function arcPts(out: Poly, cx: number, cy: number, r: number, a0: number, a1: number, n: number) {
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
}

function rrectPoly(x: number, y: number, w: number, h: number, r0: number): Poly {
  const r = Math.max(0, Math.min(r0, w / 2, h / 2));
  const out: Poly = [];
  const n = 10;
  const P = Math.PI;
  out.push(x + r, y);
  out.push(x + w - r, y);
  if (r > 0) arcPts(out, x + w - r, y + r, r, -P / 2, 0, n);
  out.push(x + w, y + h - r);
  if (r > 0) arcPts(out, x + w - r, y + h - r, r, 0, P / 2, n);
  out.push(x + r, y + h);
  if (r > 0) arcPts(out, x + r, y + h - r, r, P / 2, P, n);
  out.push(x, y + r);
  if (r > 0) arcPts(out, x + r, y + r, r, P, P * 1.5, n);
  out.push(x + r, y);
  return out;
}

function circlePoly(cx: number, cy: number, r: number): Poly {
  const out: Poly = [];
  arcPts(out, cx, cy, Math.max(1, r), -Math.PI / 2, Math.PI * 1.5, 56);
  return out;
}

/** A dimension line with end ticks and ruler ticks, along x. */
function dimH(x0: number, x1: number, y: number): Poly {
  const out: Poly = [x0, y - 5, x0, y + 5, x0, y];
  const step = 12;
  let x = x0;
  let k = 0;
  while (x + step < x1 - 4) {
    x += step;
    const tick = k % 5 === 4 ? 4 : 2;
    out.push(x, y, x, y - tick, x, y);
    k++;
  }
  out.push(x1, y, x1, y - 5, x1, y + 5);
  return out;
}
function dimV(x: number, y0: number, y1: number): Poly {
  const out: Poly = [x - 5, y0, x + 5, y0, x, y0];
  const step = 12;
  let y = y0;
  let k = 0;
  while (y + step < y1 - 4) {
    y += step;
    const tick = k % 5 === 4 ? 4 : 2;
    out.push(x, y, x - tick, y, x, y);
    k++;
  }
  out.push(x, y1, x - 5, y1, x + 5, y1);
  return out;
}

function polyPath(p: Poly): SkPath {
  const b = Skia.PathBuilder.Make();
  for (let i = 0; i < p.length; i += 2) {
    if (i === 0) b.moveTo(p[0], p[1]);
    else b.lineTo(p[i], p[i + 1]);
  }
  return b.build();
}

function cumLen(p: Poly): number[] {
  const c = [0];
  for (let i = 2; i < p.length; i += 2) c.push(c[c.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
  return c;
}

function defaultShapes(w: number, h: number): BlueprintShape[] {
  const pad = Math.min(14, h * 0.15);
  if (h < 70) return [{ type: "rect", x: pad, y: h * 0.38, width: Math.max(10, w - pad * 2), height: h * 0.24, radius: h * 0.12 }];
  const d = Math.min(h - pad * 2, 52);
  const tx = pad + d + 12;
  const tw = Math.max(20, w - tx - pad);
  const lh = Math.max(6, Math.min(10, h * 0.09));
  const gap = lh * 1.1;
  const y0 = Math.max(pad, (h - (lh * 3 + gap * 2)) / 2);
  return [
    { type: "circle", cx: pad + d / 2, cy: pad + d / 2, r: d / 2 },
    { type: "rect", x: tx, y: y0, width: tw * 0.9, height: lh, radius: lh / 2 },
    { type: "rect", x: tx, y: y0 + lh + gap, width: tw, height: lh, radius: lh / 2 },
    { type: "rect", x: tx, y: y0 + (lh + gap) * 2, width: tw * 0.55, height: lh, radius: lh / 2 },
  ];
}

type Stroke = { path: SkPath; len: number; off: number; pts: Poly; cum: number[]; width: number };

const FILL_PAD = { l: 10, t: 10, r: 36, b: 24 };

type StrokeProps = {
  s: Stroke;
  total: number;
  draw: SharedValue<number>;
  color: string;
};
function StrokeLine({ s, total, draw, color }: StrokeProps) {
  const end = useDerivedValue(() => Math.max(0.0001, Math.min(1, (draw.value * total - s.off) / Math.max(1, s.len))));
  const op = useDerivedValue(() => (draw.value * total - s.off > 0 ? 1 : 0));
  return (
    <Group opacity={op}>
      <Path path={s.path} style="stroke" strokeWidth={s.width} color={color} start={0} end={end} strokeCap="round" strokeJoin="round" />
    </Group>
  );
}

export function ShimmerBlueprint({
  width = "100%",
  height = 140,
  borderRadius = 12,
  baseColor = "#0b2a5b",
  lineColor = "#5fe3ff",
  shapes,
  duration = 5200,
  labels = true,
  style,
}: ShimmerBlueprintProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const cyc = useSharedValue(0);

  useEffect(() => {
    cyc.value = 0;
    cyc.value = withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(cyc);
  }, [duration, cyc]);

  const { w, h } = box;
  const ox = FILL_PAD.l;
  const oy = FILL_PAD.t;
  const ow = Math.max(20, w - FILL_PAD.l - FILL_PAD.r);
  const oh = Math.max(20, h - FILL_PAD.t - FILL_PAD.b);

  const built = useMemo(() => {
    if (w <= 0) return null;
    const inner = shapes ?? defaultShapes(ow, oh);
    const strokes: Stroke[] = [];
    const add = (pts: Poly, width: number) => {
      const cum = cumLen(pts);
      strokes.push({ path: polyPath(pts), len: cum[cum.length - 1], off: 0, pts, cum, width });
    };
    add(rrectPoly(ox, oy, ow, oh, borderRadius), 1.4);
    add(dimH(ox, ox + ow, oy + oh + 12), 1);
    add(dimV(ox + ow + 14, oy, oy + oh), 1);
    for (const sh of inner) {
      if (sh.type === "circle") add(circlePoly(ox + sh.cx, oy + sh.cy, sh.r), 1.1);
      else add(rrectPoly(ox + sh.x, oy + sh.y, sh.width, sh.height, sh.radius ?? 4), 1.1);
    }
    let acc = 0;
    for (const s of strokes) {
      s.off = acc;
      acc += s.len;
    }
    // grid
    const gb = Skia.PathBuilder.Make();
    for (let x = 0; x <= w; x += 14) {
      gb.moveTo(x + 0.5, 0);
      gb.lineTo(x + 0.5, h);
    }
    for (let y = 0; y <= h; y += 14) {
      gb.moveTo(0, y + 0.5);
      gb.lineTo(w, y + 0.5);
    }
    const gb2 = Skia.PathBuilder.Make();
    for (let x = 0; x <= w; x += 70) {
      gb2.moveTo(x + 0.5, 0);
      gb2.lineTo(x + 0.5, h);
    }
    for (let y = 0; y <= h; y += 70) {
      gb2.moveTo(0, y + 0.5);
      gb2.lineTo(w, y + 0.5);
    }
    return { strokes, total: acc, grid: gb.build(), gridMajor: gb2.build() };
  }, [w, h, ow, oh, ox, oy, shapes, borderRadius]);

  // Phases of one cycle: draw 0..0.74, hold to 0.88, fade to 1.
  const draw = useDerivedValue(() => Math.min(1, cyc.value / 0.74));
  const fade = useDerivedValue(() => (cyc.value < 0.88 ? 1 : Math.max(0, 1 - (cyc.value - 0.88) / 0.12)));
  const headOn = useDerivedValue(() => (cyc.value < 0.74 ? 1 : 0));
  const fillOp = useDerivedValue(() => Math.max(0, Math.min(1, (cyc.value - 0.6) / 0.14)) * 0.07);

  const strokes = built?.strokes;
  const total = built?.total ?? 1;
  const head = useDerivedValue(() => {
    if (!strokes || strokes.length === 0) return vec(-20, -20);
    const d = Math.min(draw.value * total, total - 0.001);
    let s = strokes[0];
    for (let i = 0; i < strokes.length; i++) {
      if (d >= strokes[i].off) s = strokes[i];
    }
    const local = Math.max(0, Math.min(s.len, d - s.off));
    const cum = s.cum;
    let j = 1;
    while (j < cum.length - 1 && cum[j] < local) j++;
    const seg = Math.max(1e-6, cum[j] - cum[j - 1]);
    const u = Math.max(0, Math.min(1, (local - cum[j - 1]) / seg));
    return vec(s.pts[(j - 1) * 2] + (s.pts[j * 2] - s.pts[(j - 1) * 2]) * u, s.pts[(j - 1) * 2 + 1] + (s.pts[j * 2 + 1] - s.pts[(j - 1) * 2 + 1]) * u);
  });
  const halo = useDerivedValue(() => 0.35 + 0.65 * headOn.value);

  const labelStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, (cyc.value - 0.42) / 0.1)) * fade.value }));

  return (
    <View
      style={[{ width, height, borderRadius, backgroundColor: baseColor, overflow: "hidden" }, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {built ? (
        <>
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <Path path={built.grid} style="stroke" strokeWidth={1} color="rgba(120,180,255,0.09)" />
            <Path path={built.gridMajor} style="stroke" strokeWidth={1} color="rgba(120,180,255,0.16)" />
            <Group opacity={fade}>
              <Group opacity={fillOp}>
                <RoundedRect x={ox} y={oy} width={ow} height={oh} r={borderRadius} color={lineColor} />
              </Group>
              {built.strokes.map((s, i) => (
                <StrokeLine key={i} s={s} total={built.total} draw={draw} color={lineColor} />
              ))}
              <Group opacity={headOn}>
                <Circle c={head} r={11}>
                  <RadialGradient c={head} r={11} colors={["rgba(190,250,255,0.9)", "rgba(95,227,255,0.25)", "rgba(95,227,255,0)"]} positions={[0, 0.4, 1]} />
                </Circle>
                <Circle c={head} r={2.2} color="#ffffff" opacity={halo} />
              </Group>
            </Group>
          </Canvas>
          {labels ? (
            <Animated.View style={[StyleSheet.absoluteFill, labelStyle]} pointerEvents="none">
              <Text style={[styles.label, { color: lineColor, left: ox + ow / 2 - 14, top: oy + oh + 14 }]}>{Math.round(ow)}</Text>
              <Text style={[styles.label, { color: lineColor, left: ox + ow + 18, top: oy + oh / 2 - 5 }]}>{Math.round(oh)}</Text>
            </Animated.View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { position: "absolute", fontSize: 8, fontFamily: undefined, letterSpacing: 0.5, opacity: 0.9 },
});
