import { useCallback, useEffect, useMemo, useRef } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Group, LinearGradient, Oval, Path, Points, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import {
  cancelAnimation,
  runOnJS,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";

/**
 * Hourglass — a glass hourglass in a wood and brass frame. Sand drains from
 * the top bulb through the neck as a thin stream: the surface above sinks into
 * a funnel while a cone of sand grows below. Tap it or drag and flick it over
 * to flip it; the glass turns with a soft spring and the sand lags behind,
 * sloshing before it settles. Flip it half way and the time already run
 * comes back. When the sand is out it can flip itself again.
 *
 * Use it as a timer, or as a progress indicator: pass a Reanimated `progress`
 * shared value and it is written 0 (all sand on top) … 1 (all sand below).
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type HourglassProps = {
  /** How long a full top bulb takes to run out, in ms. */
  duration?: number;
  /** Pause and resume the sand. */
  running?: boolean;
  /** Called once each time the top bulb runs empty. */
  onDone?: () => void;
  /** Flip itself a moment after the sand runs out, and go again. */
  autoFlip?: boolean;
  /** Sand colour. */
  color?: string;
  /** Written 0..1 (share of the sand that is in the lower bulb). */
  progress?: SharedValue<number>;
  /** Wood colour of the frame. */
  frameColor?: string;
  /** Height of the hourglass in px. */
  size?: number;
  style?: StyleProp<ViewStyle>;
};

type Frame = { t: number[] | null; b: number[] | null; sx: number[]; sy: number[]; stream: number; apex: number; fl: number; clk: number };

const FILL = 0.55; // share of a bulb a full load of sand takes up
const SLOPE = 0.67; // angle of repose, ~34 degrees
const SPRING = { damping: 15, stiffness: 80, mass: 1 };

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

export function Hourglass({
  duration = 12000,
  running = true,
  onDone,
  autoFlip = false,
  color = "#f2c46d",
  progress,
  frameColor = "#5a3820",
  size = 260,
  style,
}: HourglassProps) {
  const Hg = size;
  const s = Hg / 260;
  const Wc = Hg * 1.1;
  const Hc = Hg * 1.1;
  const Ox = Wc / 2;
  const Oy = Hc / 2;
  const capH = 18 * s;
  const Hh = Hg / 2 - capH; // half height of the glass
  const Wmax = 66 * s;
  const neck = 2.6 * s;
  const Wtop = 52 * s;

  const geo = useMemo(() => {
    const M = 34;
    const wAt = (t: number) => {
      const tm = 0.3;
      if (t < tm) return Wtop + (Wmax - Wtop) * Math.sin((t / tm) * Math.PI * 0.5);
      const u = (t - tm) / (1 - tm);
      return neck + (Wmax - neck) * Math.pow(Math.cos(u * Math.PI * 0.5), 1.7);
    };
    // Top bulb, relative to the neck centre. Down is +y.
    const left: number[][] = [];
    const right: number[][] = [];
    for (let i = 0; i <= M; i++) {
      const t = i / M;
      const y = -Hh + t * Hh;
      const w = wAt(t);
      left.push([-w, y]);
      right.push([w, y]);
    }
    const polyT: number[] = [];
    left.forEach((p) => polyT.push(p[0], p[1]));
    for (let i = right.length - 1; i >= 0; i--) polyT.push(right[i][0], right[i][1]);
    const polyB: number[] = [];
    for (let i = 0; i < polyT.length; i += 2) polyB.push(polyT[i], -polyT[i + 1]);
    const area = (poly: number[]) => {
      let a = 0;
      const n = poly.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        a += poly[i * 2] * poly[j * 2 + 1] - poly[j * 2] * poly[i * 2 + 1];
      }
      return Math.abs(a) / 2;
    };
    const toPath = (poly: number[]) => {
      const b = Skia.PathBuilder.Make();
      for (let i = 0; i < poly.length; i += 2) {
        if (i === 0) b.moveTo(Ox + poly[i], Oy + poly[i + 1]);
        else b.lineTo(Ox + poly[i], Oy + poly[i + 1]);
      }
      b.close();
      return b.build();
    };
    // Whole glass outline (both bulbs and the neck).
    const full: number[] = [];
    left.forEach((p) => full.push(p[0], p[1]));
    for (let i = left.length - 2; i >= 0; i--) full.push(left[i][0], -left[i][1]);
    for (let i = 0; i < right.length - 1; i++) full.push(right[i][0], -right[i][1]);
    for (let i = right.length - 1; i >= 0; i--) full.push(right[i][0], right[i][1]);
    // Highlight streaks (left sides of the bulbs).
    const streak = Skia.PathBuilder.Make();
    for (const sg of [1, -1]) {
      let first = true;
      for (let i = 3; i <= 24; i++) {
        const t = i / M;
        const x = Ox - wAt(t) + 7 * s;
        const y = Oy + sg * (-Hh + t * Hh);
        if (first) streak.moveTo(x, y);
        else streak.lineTo(x, y);
        first = false;
      }
    }
    const rim = Skia.PathBuilder.Make();
    for (const sg of [1, -1]) {
      let first = true;
      for (let i = 4; i <= 26; i++) {
        const t = i / M;
        const x = Ox + wAt(t) - 6 * s;
        const y = Oy + sg * (-Hh + t * Hh);
        if (first) rim.moveTo(x, y);
        else rim.lineTo(x, y);
        first = false;
      }
    }
    return {
      polyT,
      polyB,
      areaT: area(polyT),
      areaB: area(polyB),
      pathT: toPath(polyT),
      pathB: toPath(polyB),
      pathFull: toPath(full),
      streak: streak.build(),
      rim: rim.build(),
    };
  }, [Hh, Wmax, Wtop, neck, Ox, Oy, s]);

  // Sim state (UI thread).
  const rot = useSharedValue(0); // glass angle, deg
  const target = useSharedValue(0); // where the flip is heading, deg
  const lag = useSharedValue(0); // the sand's idea of "down", chasing rot
  const lagV = useSharedValue(0);
  const lt = useSharedValue(1); // sand in the bulb that is on top at rot = 0
  const fl = useSharedValue(0); // flow strength 0..1
  const clk = useSharedValue(0);
  const doneFlag = useSharedValue(0);
  const flipAt = useSharedValue(0);
  const dragging = useSharedValue(0);
  const frame = useSharedValue<Frame>({ t: null, b: null, sx: [], sy: [], stream: 0, apex: 0, fl: 0, clk: 0 });

  const runningSV = useSharedValue(running ? 1 : 0);
  const durSV = useSharedValue(duration);
  const autoSV = useSharedValue(autoFlip ? 1 : 0);
  useEffect(() => {
    runningSV.value = running ? 1 : 0;
  }, [running, runningSV]);
  useEffect(() => {
    durSV.value = Math.max(200, duration);
  }, [duration, durSV]);
  useEffect(() => {
    autoSV.value = autoFlip ? 1 : 0;
  }, [autoFlip, autoSV]);

  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const fireDone = useCallback(() => {
    doneRef.current?.();
  }, []);

  const polyT = geo.polyT;
  const polyB = geo.polyB;
  const areaT = geo.areaT;
  const areaB = geo.areaB;

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    if (dt <= 0) return;
    clk.value += dt;

    // The sand's "down" chases the glass: it lags, overshoots a little, settles.
    const err = rot.value - lag.value;
    lagV.value += (err * 70 - lagV.value * 9.5) * dt;
    lag.value += lagV.value * dt;
    if (Math.abs(err) < 0.03 && Math.abs(lagV.value) < 0.2) {
      lag.value = rot.value;
      lagV.value = 0;
    }
    const rotRad = (rot.value * Math.PI) / 180;
    const lagRad = (lag.value * Math.PI) / 180;
    const sh = Math.max(0, Math.min(1, 1 - Math.abs(Math.sin(rotRad)) * 3.5));
    const settled = dragging.value === 0 && Math.abs(rot.value - target.value) < 6 && Math.abs(err) < 5 && sh > 0.9;
    const o = ((Math.round(target.value / 180) % 2) + 2) % 2;

    // Drain.
    let top = o === 0 ? lt.value : 1 - lt.value;
    const active = runningSV.value === 1 && settled && top > 0.0005;
    fl.value += ((active ? 1 : 0) - fl.value) * Math.min(1, dt * 10);
    if (active) {
      top = Math.max(0, top - ((dt * 1000) / durSV.value) * fl.value);
      lt.value = o === 0 ? top : 1 - top;
    }
    if (top <= 0.0005 && settled && runningSV.value === 1) {
      if (doneFlag.value === 0) {
        doneFlag.value = 1;
        flipAt.value = clk.value + 1.1;
        runOnJS(fireDone)();
      } else if (autoSV.value === 1 && clk.value >= flipAt.value) {
        doneFlag.value = 0;
        target.value += 180;
        rot.value = withSpring(target.value, SPRING);
      }
    } else if (top > 0.002) {
      doneFlag.value = 0;
    }
    if (progress) progress.value = o === 0 ? 1 - lt.value : lt.value;

    // Shape the sand in the frame that is level with gravity.
    const cs = Math.cos(lagRad);
    const sn = Math.sin(lagRad);
    const K = 30;
    const tt = clk.value;
    const flow = fl.value > 0.02 && top > 0.0005 ? fl.value : 0;
    let apexOut = 0;

    const shape = (poly: number[], amt: number, polyArea: number) => {
      if (amt <= 0.0015) return null;
      const n = poly.length / 2;
      const qx: number[] = [];
      const qy: number[] = [];
      let xmin = 1e9;
      let xmax = -1e9;
      let ymin = 1e9;
      let ymax = -1e9;
      let cyv = 0;
      for (let i = 0; i < n; i++) {
        const x = poly[i * 2] * cs - poly[i * 2 + 1] * sn;
        const y = poly[i * 2] * sn + poly[i * 2 + 1] * cs;
        qx.push(x);
        qy.push(y);
        cyv += y;
        if (x < xmin) xmin = x;
        if (x > xmax) xmax = x;
        if (y < ymin) ymin = y;
        if (y > ymax) ymax = y;
      }
      cyv /= n;
      const isTop = cyv < 0;
      const cf = sh * flow;
      const mf = sh;
      const dx = (xmax - xmin) / K;
      // vertical slices through the bulb
      const sl: number[][] = [];
      for (let j = 0; j < K; j++) {
        const xj = xmin + (j + 0.5) * dx;
        const ys: number[] = [];
        for (let i = 0; i < n; i++) {
          const k2 = (i + 1) % n;
          const a = qx[i] <= xj;
          const b = qx[k2] <= xj;
          if (a !== b) {
            const f = (xj - qx[i]) / (qx[k2] - qx[i]);
            ys.push(qy[i] + (qy[k2] - qy[i]) * f);
          }
        }
        ys.sort((p, q) => p - q);
        sl.push(ys);
      }
      // Top bulb: a near-flat, faintly dished surface; once draining, a soft
      // gaussian bowl (never a V) forms over the neck. Bottom bulb: a mound with
      // a rounded tip whose flanks flatten out toward the glass.
      const dish0 = Hh * (0.025 + 0.07 * (1 - amt)) * cf;
      const dishR = Wmax * (0.32 + 0.16 * amt);
      const tipR = Wmax * (0.07 + 0.1 * (1 - amt)) + 2;
      const surf = (x: number, v: number) => {
        const ax = Math.abs(x);
        if (isTop) {
          const d = Math.min(dish0, Math.max(0, -v - 0.5));
          const u = x / dishR;
          const noise = (Math.sin(x * 0.55 / s + 1.3) + 0.6 * Math.sin(x * 1.37 / s + tt * 1.5 * cf)) * 0.2 * s;
          return v + d * Math.exp(-u * u) - 2.5 * s * (x / Wmax) * (x / Wmax) + noise;
        }
        const body = (Math.sqrt(ax * ax + tipR * tipR) - tipR) * (1 - 0.3 * Math.min(1, ax / Wmax));
        const ripple = Math.sin(ax * 0.6 / s - tt * 16) * 0.28 * s * cf * Math.min(1, ax / (14 * s));
        return v + SLOPE * mf * body + ripple;
      };
      const areaAt = (v: number) => {
        let a = 0;
        for (let j = 0; j < K; j++) {
          const ys = sl[j];
          const sy = surf(xmin + (j + 0.5) * dx, v);
          for (let m = 0; m + 1 < ys.length; m += 2) {
            const len = ys[m + 1] - Math.max(ys[m], sy);
            if (len > 0) a += len;
          }
        }
        return a * dx;
      };
      const want = amt * FILL * polyArea;
      let lo = ymin;
      let hi = ymax;
      for (let it = 0; it < 16; it++) {
        const mid = (lo + hi) / 2;
        if (areaAt(mid) > want) lo = mid;
        else hi = mid;
      }
      const v = (lo + hi) / 2;
      if (!isTop) {
        apexOut = v;
      }
      const pts: number[] = [];
      const NP = 56;
      const x0 = xmin - 2;
      const x1 = xmax + 2;
      for (let i = 0; i <= NP; i++) {
        const x = x0 + ((x1 - x0) * i) / NP;
        pts.push(x, surf(x, v));
      }
      pts.push(ymax + 24); // floor of the fill, as the last entry
      pts.push(isTop ? 1 : 0);
      return pts;
    };

    const ltv = lt.value;
    const tPts = shape(polyT, ltv, areaT);
    const bPts = shape(polyB, 1 - ltv, areaB);

    // Falling grains (accelerating) and the bounce at the impact point.
    const sx: number[] = [];
    const sy: number[] = [];
    let stream = 0;
    if (flow > 0.05 && sh > 0.5) {
      stream = flow;
      const y0 = -2 * s;
      const y1 = Math.max(6 * s, apexOut + 1);
      const len = y1 - y0;
      const wob = (y: number) => Math.sin(y * 0.09 / s - tt * 7) * 0.5 * s * Math.min(1, (y - y0) / 30);
      for (let i = 0; i < 14; i++) {
        const p = (i / 14 + tt * 0.85 + Math.sin(i * 7.7) * 0.05 + 1) % 1;
        const y = y0 + len * p * p;
        sx.push(wob(y) + Math.sin(i * 12.9898) * 0.55 * s);
        sy.push(y);
      }
      if (bPts) {
        for (let i = 0; i < 7; i++) {
          const q = (tt * 2.4 + i * 0.37) % 1;
          const dir = i % 2 === 0 ? 1 : -1;
          const k = 0.5 + ((i * 0.618) % 1);
          sx.push(dir * k * 7 * s * q);
          sy.push(y1 - 1 - 5 * s * k * Math.sin(q * Math.PI));
        }
      }
    }
    frame.value = { t: tPts, b: bPts, sx, sy, stream, apex: apexOut, fl: flow, clk: tt };
  });

  const glassTf = useDerivedValue(() => [{ rotate: (rot.value * Math.PI) / 180 }]);
  const sandTf = useDerivedValue(() => [{ rotate: (-lag.value * Math.PI) / 180 }]);
  const hlA = useDerivedValue(() => Math.max(0, Math.cos((rot.value * Math.PI) / 180)));
  const hlB = useDerivedValue(() => Math.max(0, -Math.cos((rot.value * Math.PI) / 180)));

  const build = (pts: number[] | null, fill: boolean) => {
    "worklet";
    const b = Skia.PathBuilder.Make();
    if (!pts || pts.length < 8) return b.build();
    const m = pts.length - 2; // last two entries are metadata
    const floor = pts[m];
    for (let i = 0; i < m; i += 2) {
      if (i === 0) b.moveTo(Ox + pts[0], Oy + pts[1]);
      else b.lineTo(Ox + pts[i], Oy + pts[i + 1]);
    }
    if (fill) {
      b.lineTo(Ox + pts[m - 2], Oy + floor);
      b.lineTo(Ox + pts[0], Oy + floor);
      b.close();
    }
    return b.build();
  };
  const fillT = useDerivedValue(() => build(frame.value.t, true));
  const lineT = useDerivedValue(() => build(frame.value.t, false));
  const fillB = useDerivedValue(() => build(frame.value.b, true));
  const lineB = useDerivedValue(() => build(frame.value.b, false));
  const streamShape = useDerivedValue(() => {
    const f = frame.value;
    const b = Skia.PathBuilder.Make();
    if (f.stream > 0.05) {
      const y0 = -2 * s;
      const y1 = Math.max(6 * s, f.apex + 1);
      const N = 14;
      const w = 0.95 * s * f.stream;
      const L: number[] = [];
      const R: number[] = [];
      for (let i = 0; i <= N; i++) {
        const u = i / N;
        const y = y0 + (y1 - y0) * u;
        const cx = Math.sin(y * 0.09 / s - f.clk * 7) * 0.5 * s * Math.min(1, u * 4);
        const hw = w * (1 - 0.45 * u) * (0.9 + 0.1 * Math.sin(y * 0.3 - f.clk * 12));
        L.push(Ox + cx - hw, Oy + y);
        R.push(Ox + cx + hw, Oy + y);
      }
      b.moveTo(L[0], L[1]);
      for (let i = 1; i <= N; i++) b.lineTo(L[i * 2], L[i * 2 + 1]);
      for (let i = N; i >= 0; i--) b.lineTo(R[i * 2], R[i * 2 + 1]);
      b.close();
    }
    return b.build();
  });
  const grains = useDerivedValue(() => {
    const f = frame.value;
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < f.sx.length; i++) out.push({ x: Ox + f.sx[i], y: Oy + f.sy[i] });
    return out;
  });

  // Touch: tap flips, drag turns, flick throws it over.
  const g = useRef({ sx: 0, sy: 0, x: 0, t: 0, v: 0, moved: 0, base: 0 });
  const flipTo = (deg: number, v = 0) => {
    target.value = deg;
    rot.value = withSpring(deg, { ...SPRING, velocity: v });
  };
  const onStart = (e: GestureResponderEvent) => {
    const p = pt(e);
    const d = g.current;
    d.sx = d.x = p.x;
    d.sy = p.y;
    d.t = Date.now();
    d.v = 0;
    d.moved = 0;
    cancelAnimation(rot);
    d.base = rot.value;
  };
  const onMove = (e: GestureResponderEvent) => {
    const p = pt(e);
    const d = g.current;
    const dx = p.x - d.sx;
    const dy = p.y - d.sy;
    d.moved = Math.max(d.moved, Math.abs(dx) + Math.abs(dy));
    if (d.moved < 8) return;
    dragging.value = 1;
    const now = Date.now();
    const inst = ((p.x - d.x) * 0.9) / Math.max(1, now - d.t) * 1000;
    d.v = d.v * 0.6 + inst * 0.4;
    d.x = p.x;
    d.t = now;
    rot.value = d.base + Math.max(-175, Math.min(175, dx * 0.9));
  };
  const onEnd = () => {
    const d = g.current;
    dragging.value = 0;
    if (d.moved < 8) {
      flipTo(Math.round(target.value / 180) * 180 + 180);
      return;
    }
    const baseRest = Math.round(d.base / 180) * 180;
    const dest = Math.round((rot.value + d.v * 0.16) / 180) * 180;
    flipTo(Math.abs(dest - baseRest) > 180 ? baseRest + Math.sign(dest - baseRest) * 180 : dest, d.v);
  };

  const flat = StyleSheet.flatten([{ width: Wc, height: Hc }, style]) as ViewStyle;
  const sandDark = mix(color, "#000000", 0.32);
  const sandLight = mix(color, "#ffffff", 0.22);
  const brass = "#c9a24a";
  const capW = (Wmax + 22 * s) * 2;
  const postX = Wmax + 14 * s;
  const woodLight = mix(frameColor, "#ffffff", 0.22);
  const woodDark = mix(frameColor, "#000000", 0.45);
  const brassG = [mix(brass, "#000000", 0.5), "#fff0b8", brass, mix(brass, "#000000", 0.55)];

  return (
    <View style={flat} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* table shadow */}
        <Oval x={Ox - capW * 0.58} y={Oy + Hg / 2 - 2 * s} width={capW * 1.16} height={11 * s} color="rgba(0,0,0,0.5)">
          <Blur blur={6 * s} />
        </Oval>

        <Group transform={glassTf} origin={vec(Ox, Oy)}>
          {/* posts */}
          {[-1, 1].map((sg) => (
            <Group key={sg}>
              <RoundedRect x={Ox + sg * postX - 4.5 * s} y={Oy - Hh - 2 * s} width={9 * s} height={Hh * 2 + 4 * s} r={4 * s}>
                <LinearGradient start={vec(Ox + sg * postX - 4.5 * s, 0)} end={vec(Ox + sg * postX + 4.5 * s, 0)} colors={[brassG[0], brassG[1], brassG[0]]} positions={[0, 0.4, 1]} />
              </RoundedRect>
              {[0.2, 0.5, 0.8].map((f) => (
                <RoundedRect key={f} x={Ox + sg * postX - 6 * s} y={Oy - Hh + f * Hh * 2 - 3 * s} width={12 * s} height={6 * s} r={2.5 * s}>
                  <LinearGradient start={vec(Ox + sg * postX - 6 * s, 0)} end={vec(Ox + sg * postX + 6 * s, 0)} colors={[brassG[0], brassG[1], brassG[0]]} positions={[0, 0.4, 1]} />
                </RoundedRect>
              ))}
            </Group>
          ))}

          {/* glass body */}
          <Path path={geo.pathFull} color="rgba(190,225,255,0.07)" />

          {/* sand: each bulb is clipped, the sand is drawn in the sand's own frame */}
          {[
            { clip: geo.pathT, fill: fillT, line: lineT },
            { clip: geo.pathB, fill: fillB, line: lineB },
          ].map((L, i) => (
            <Group key={i} clip={L.clip}>
              <Group transform={sandTf} origin={vec(Ox, Oy)}>
                <Path path={L.fill}>
                  <LinearGradient start={vec(Ox - Wmax, 0)} end={vec(Ox + Wmax, 0)} colors={[sandDark, sandLight, color, sandDark]} positions={[0, 0.32, 0.62, 1]} />
                </Path>
                <Path path={L.fill}>
                  <LinearGradient start={vec(0, Oy - Hh * 0.6)} end={vec(0, Oy + Hh)} colors={["rgba(60,28,0,0)", "rgba(60,28,0,0.5)"]} />
                </Path>
                <Path path={L.line} style="stroke" strokeWidth={3.2 * s} color={sandLight} opacity={0.25} />
                <Path path={L.line} style="stroke" strokeWidth={1.1 * s} color={sandLight} opacity={0.85} />
              </Group>
            </Group>
          ))}
          <Group clip={geo.pathFull}>
            <Group transform={sandTf} origin={vec(Ox, Oy)}>
              <Path path={streamShape} color={color} />
              <Points points={grains} mode="points" style="stroke" strokeCap="round" strokeWidth={1.7 * s} color={sandLight} opacity={0.95} />
            </Group>
          </Group>

          {/* glass edge and reflections */}
          <Path path={geo.pathFull} style="stroke" strokeWidth={2 * s} color="rgba(235,247,255,0.55)" />
          <Path path={geo.pathFull} style="stroke" strokeWidth={5 * s} color="rgba(160,205,255,0.1)" />
          <Group opacity={hlA}>
            <Path path={geo.streak} style="stroke" strokeWidth={4 * s} strokeCap="round" color="rgba(255,255,255,0.55)">
              <Blur blur={1.2 * s} />
            </Path>
            <Path path={geo.rim} style="stroke" strokeWidth={2.4 * s} strokeCap="round" color="rgba(190,225,255,0.28)">
              <Blur blur={1.5 * s} />
            </Path>
          </Group>
          <Group opacity={hlB} transform={[{ rotate: Math.PI }]} origin={vec(Ox, Oy)}>
            <Path path={geo.streak} style="stroke" strokeWidth={4 * s} strokeCap="round" color="rgba(255,255,255,0.55)">
              <Blur blur={1.2 * s} />
            </Path>
            <Path path={geo.rim} style="stroke" strokeWidth={2.4 * s} strokeCap="round" color="rgba(190,225,255,0.28)">
              <Blur blur={1.5 * s} />
            </Path>
          </Group>

          {/* caps */}
          {[-1, 1].map((sg) => {
            const y = sg < 0 ? Oy - Hg / 2 : Oy + Hg / 2 - capH;
            return (
              <Group key={sg}>
                <RoundedRect x={Ox - capW / 2} y={y} width={capW} height={capH} r={5 * s}>
                  <LinearGradient start={vec(0, y)} end={vec(0, y + capH)} colors={[woodDark, woodLight, woodDark]} positions={[0, 0.5, 1]} />
                </RoundedRect>
                <RoundedRect x={Ox - capW / 2 + 1} y={y + 1} width={capW - 2} height={capH - 2} r={5 * s} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.12)" />
                <RoundedRect x={Ox - capW / 2 + 8 * s} y={y + capH / 2 - 1 * s} width={capW - 16 * s} height={2 * s} r={1 * s} color={brass} opacity={0.75} />
              </Group>
            );
          })}
        </Group>
      </Canvas>
    </View>
  );
}
