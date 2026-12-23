import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Circle, Group, LinearGradient, Path, RoundedRect, Skia } from "@shopify/react-native-skia";
import { runOnJS, useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * DominoChain — a step indicator made of real dominoes standing in a row on a
 * table. Go to the next step and the first domino tips over about its bottom
 * edge, its top corner meets the next one with a click and a little spark, and
 * the whole chain topples one after another until `step` dominoes lie leaning
 * on each other, their pips lit in your colour. Go back and they are stood up
 * again one by one from the end of the chain, each one rocking a little when
 * it lands upright.
 *
 * Controlled: pass `step` (0..steps = how many dominoes have fallen; the last fallen one leans on the next, still upright) and
 * `onStepChange`. Uncontrolled: leave `step` out and tap the row; the whole chain
 * topples in order, and the next tap stands them all up again.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type DominoChainProps = {
  /** Number of dominoes / steps. */
  steps?: number;
  /** How many dominoes have fallen, 0..steps. Leave out to let taps advance it. */
  step?: number;
  /** Called with the new step when the row is tapped. */
  onStepChange?: (step: number) => void;
  /** One label per domino, shown under the row. Defaults to 1..steps. */
  labels?: string[];
  /** Colour of the pips on fallen dominoes and of the labels. */
  color?: string;
  /** Height of one domino in px. */
  size?: number;
  /** Haptic feedback as the dominoes hit each other and land. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

type Sim = { a: number[]; v: number[]; m: number[]; f: number[]; busy: boolean };

const KX = 0.55; // oblique depth projection: screen shift per unit of depth
const KY = 0.32;
const G = 34; // gravity-ish (rad/s^2), a little slowed down so you can watch it
const SPRING_K = 60;
const SPRING_C = 8.6;

const PIPS: number[][][] = [
  [],
  [[0.5, 0.5]],
  [[0, 1], [1, 0]],
  [[0, 1], [0.5, 0.5], [1, 0]],
  [[0, 0], [1, 0], [0, 1], [1, 1]],
  [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]],
  [[0, 0], [0, 0.5], [0, 1], [1, 0], [1, 0.5], [1, 1]],
];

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

type Dims = { H: number; T: number; Wd: number; d: number; s: number; gy: number; padL: number; hit: number; rest: number; restLast: number };

function initSim(n: number, fallen: number, dm: Dims): Sim {
  const a: number[] = [];
  const v: number[] = [];
  const m: number[] = [];
  const f: number[] = [];
  for (let i = 0; i < n; i++) {
    const down = i < fallen;
    a.push(down ? (i === n - 1 ? dm.restLast : dm.rest) : 0);
    v.push(0);
    m.push(down ? 2 : 0);
    f.push(0);
  }
  return { a, v, m, f, busy: false };
}

function Domino({
  i,
  n,
  sim,
  dm,
  color,
}: {
  i: number;
  n: number;
  sim: SharedValue<Sim>;
  dm: Dims;
  color: string;
}) {
  const { H, T, Wd, d, s, gy, padL, rest } = dm;
  const px = padL + T + i * d; // the bottom-right edge, the pivot it falls about
  const topV = i % 7;
  const botV = (i + 1) % 7;
  const rgb = useMemo(() => hexToRgb(color), [color]);
  const restMe = i === n - 1 ? dm.restLast : rest;

  const geo = useDerivedValue(() => {
    const st = sim.value;
    const th = st.a[i] ?? 0;
    const fl = st.f[i] ?? 0;
    const c = Math.cos(th);
    const sn = Math.sin(th);
    const P = (x: number, y: number, z: number) => {
      const xr = x * c + y * sn;
      const yr = -x * sn + y * c;
      return [px + xr + z * KX, gy - yr - z * KY];
    };
    const poly = (q: number[][]) => {
      const b = Skia.PathBuilder.Make();
      b.moveTo(q[0][0], q[0][1]);
      for (let k = 1; k < q.length; k++) b.lineTo(q[k][0], q[k][1]);
      b.close();
      return b.build();
    };
    // Faces of the box in local coordinates (pivot at the origin, x in [-T,0]).
    const front = poly([P(-T, 0, 0), P(0, 0, 0), P(0, H, 0), P(-T, H, 0)]);
    const top = poly([P(-T, H, 0), P(0, H, 0), P(0, H, Wd), P(-T, H, Wd)]);
    const rightVis = KX * c - KY * sn > 0;
    const xf = rightVis ? 0 : -T;
    const face = poly([P(xf, 0, 0), P(xf, 0, Wd), P(xf, H, Wd), P(xf, H, 0)]);
    // Pips and the centre pin on the broad face.
    const pb = Skia.PathBuilder.Make();
    const rp = 3.2 * s;
    const halves = [
      { val: topV, v0: 0.58, v1: 0.9 },
      { val: botV, v0: 0.1, v1: 0.42 },
    ];
    for (let hI = 0; hI < 2; hI++) {
      const hv = halves[hI];
      const lay = PIPS[hv.val];
      for (let k = 0; k < lay.length; k++) {
        const u = 0.24 + 0.52 * lay[k][0];
        const v = hv.v0 + (hv.v1 - hv.v0) * lay[k][1];
        for (let q = 0; q < 9; q++) {
          const aa = (q / 9) * Math.PI * 2;
          const p = P(xf, v * H + rp * Math.sin(aa), u * Wd + rp * Math.cos(aa));
          if (q === 0) pb.moveTo(p[0], p[1]);
          else pb.lineTo(p[0], p[1]);
        }
        pb.close();
      }
    }
    const pips = pb.build();
    const pin = Skia.PathBuilder.Make();
    for (let q = 0; q < 10; q++) {
      const aa = (q / 10) * Math.PI * 2;
      const p = P(xf, 0.5 * H + 2 * s * Math.sin(aa), 0.5 * Wd + 2 * s * Math.cos(aa));
      if (q === 0) pin.moveTo(p[0], p[1]);
      else pin.lineTo(p[0], p[1]);
    }
    pin.close();
    const pinPath = pin.build();
    const g0 = P(xf, 0.5 * H, 0.06 * Wd);
    const g1 = P(xf, 0.5 * H, 0.94 * Wd);
    const groove = Skia.PathBuilder.Make().moveTo(g0[0], g0[1]).lineTo(g1[0], g1[1]).build();
    const gloss = poly([P(xf, 0.04 * H, 0.07 * Wd), P(xf, 0.04 * H, 0.17 * Wd), P(xf, 0.96 * H, 0.17 * Wd), P(xf, 0.96 * H, 0.07 * Wd)]);
    // Shadow thrown on the table, slice by slice along the width.
    const sh = Skia.PathBuilder.Make();
    for (let zi = 0; zi <= 4; zi++) {
      const z = (zi / 4) * Wd;
      const cs = [[-T, 0], [0, 0], [0, H], [-T, H]];
      for (let k = 0; k < 4; k++) {
        const xr = cs[k][0] * c + cs[k][1] * sn;
        const yr = -cs[k][0] * sn + cs[k][1] * c;
        const gx = xr + 0.55 * yr;
        const gz = z + 0.22 * yr;
        const sx = px + gx + gz * KX;
        const sy = gy - gz * KY;
        if (k === 0) sh.moveTo(sx, sy);
        else sh.lineTo(sx, sy);
      }
      sh.close();
    }
    const shadow = sh.build();
    // Click spark where the previous domino's corner meets this one.
    const spark = Skia.PathBuilder.Make();
    const sc = P(-T, 0.93 * H, 0.5 * Wd);
    if (fl > 0.02) {
      const r0 = 3 * s + (1 - fl) * 9 * s;
      const r1 = r0 + (3 + 5 * fl) * s;
      for (let k = 0; k < 8; k++) {
        const aa = (k / 8) * Math.PI * 2 + 0.3;
        spark.moveTo(sc[0] + Math.cos(aa) * r0, sc[1] + Math.sin(aa) * r0 * 0.8);
        spark.lineTo(sc[0] + Math.cos(aa) * r1, sc[1] + Math.sin(aa) * r1 * 0.8);
      }
    }
    const sparkPath = spark.build();
    // Light from the upper left.
    const lam = (nx: number, ny: number, nz: number) => Math.max(0, nx * 0.4 + ny * 0.7 + nz * -0.45);
    const done = Math.max(0, Math.min(1, th / (restMe * 0.85)));
    const k = done * done * (3 - 2 * done);
    const ink = [24, 24, 30];
    const pipCol = `rgb(${Math.round(ink[0] + (rgb[0] - ink[0]) * k)},${Math.round(ink[1] + (rgb[1] - ink[1]) * k)},${Math.round(ink[2] + (rgb[2] - ink[2]) * k)})`;
    return {
      front,
      top,
      face,
      pips,
      pin: pinPath,
      groove,
      gloss,
      shadow,
      spark: sparkPath,
      sc,
      fl,
      pipCol,
      dFront: 0.32 * Math.max(0, 1 - lam(0, 0, -1) * 1.8),
      dTop: 0.3 * Math.max(0, 1 - lam(sn, c, 0) * 1.5),
      dFace: 0.4 * Math.max(0, 1 - (rightVis ? lam(c, -sn, 0) : lam(-c, sn, 0)) * 1.8),
      glossOp: 0.25 * (rightVis ? lam(c, -sn, 0) : lam(-c, sn, 0)) + 0.05,
      sOp: 0.42 - 0.12 * Math.min(1, th / 1.2),
    };
  });

  const shadowP = useDerivedValue(() => geo.value.shadow);
  const frontP = useDerivedValue(() => geo.value.front);
  const topP = useDerivedValue(() => geo.value.top);
  const faceP = useDerivedValue(() => geo.value.face);
  const pipsP = useDerivedValue(() => geo.value.pips);
  const pinP = useDerivedValue(() => geo.value.pin);
  const grooveP = useDerivedValue(() => geo.value.groove);
  const glossP = useDerivedValue(() => geo.value.gloss);
  const sparkP = useDerivedValue(() => geo.value.spark);
  const pipCol = useDerivedValue(() => geo.value.pipCol);
  const dFront = useDerivedValue(() => geo.value.dFront);
  const dTop = useDerivedValue(() => geo.value.dTop);
  const dFace = useDerivedValue(() => geo.value.dFace);
  const glossOp = useDerivedValue(() => geo.value.glossOp);
  const sOp = useDerivedValue(() => geo.value.sOp);
  const sparkOp = useDerivedValue(() => Math.min(1, geo.value.fl * 1.6));
  const glowTf = useDerivedValue(() => [{ translateX: geo.value.sc[0] }, { translateY: geo.value.sc[1] }]);
  const glowR = useDerivedValue(() => Math.max(0.5, (4 + (1 - geo.value.fl) * 12) * s));
  const glowOp = useDerivedValue(() => Math.max(0, geo.value.fl * 0.5));

  const y0 = gy - H - Wd * KY;
  const y1 = gy;
  return (
    <>
      <Group opacity={sOp}>
        <Path path={shadowP} color="#000">
          <Blur blur={2.6 * s} />
        </Path>
      </Group>
      <Path path={frontP}>
        <LinearGradient start={{ x: 0, y: y0 }} end={{ x: 0, y: y1 }} colors={["#efe5c8", "#c4b68c"]} />
      </Path>
      <Path path={frontP} color="#000" opacity={dFront} />
      <Path path={topP}>
        <LinearGradient start={{ x: 0, y: y0 }} end={{ x: 0, y: y1 }} colors={["#fffdf3", "#efe6c9"]} />
      </Path>
      <Path path={topP} color="#000" opacity={dTop} />
      <Path path={faceP}>
        <LinearGradient start={{ x: 0, y: y0 }} end={{ x: 0, y: y1 }} colors={["#fffaec", "#e2d7b4"]} />
      </Path>
      <Path path={faceP} color="#000" opacity={dFace} />
      <Path path={glossP} color="#fff" opacity={glossOp} />
      <Path path={grooveP} style="stroke" strokeWidth={1.4 * s} color="rgba(60,50,30,0.55)" />
      <Path path={pipsP} color={pipCol} />
      <Path path={pinP} color="#d8b45a" />
      <Path path={frontP} style="stroke" strokeWidth={0.8} color="rgba(40,30,10,0.35)" />
      <Path path={faceP} style="stroke" strokeWidth={0.8} color="rgba(40,30,10,0.3)" />
      <Group transform={glowTf} opacity={glowOp}>
        <Circle cx={0} cy={0} r={glowR} color="#fff4cf">
          <Blur blur={3 * s} />
        </Circle>
      </Group>
      <Path path={sparkP} style="stroke" strokeWidth={1.4 * s} strokeCap="round" color="#fff2c4" opacity={sparkOp} />
    </>
  );
}

export function DominoChain({
  steps = 5,
  step,
  onStepChange,
  labels,
  color = "#f97316",
  size = 92,
  haptics = true,
  style,
}: DominoChainProps) {
  const buzz = useHaptics(haptics);
  const n = Math.max(1, Math.min(14, Math.round(steps)));
  const dm = useMemo<Dims>(() => {
    const s = Math.max(0.3, size / 92);
    const H = 92 * s;
    const T = 14 * s;
    const Wd = 34 * s;
    const d = 58 * s;
    const hit = Math.asin(Math.min(0.9, (d - T) / H));
    const rest = Math.acos(Math.min(0.95, T / d));
    return { H, T, Wd, d, s, gy: H + 30 * s, padL: 18 * s, hit, rest, restLast: 1.5 };
  }, [size]);
  const { s } = dm;
  const Wc = dm.padL + (n - 1) * dm.d + dm.T + dm.H + Wd2(dm) + 10 * s;
  const Hc = dm.gy + 12 * s + 8 * s + 34;

  const clampStep = (v: number) => Math.max(0, Math.min(n, Math.round(v)));
  const controlled = step !== undefined;
  const initial = clampStep(step ?? 0);
  const target = useSharedValue(initial);
  const curRef = useRef(initial);
  const [cur, setCur] = useState(initial);
  const sim = useSharedValue<Sim>(initSim(n, initial, dm));

  // Re-initialise when the number of dominoes or their size changes.
  useEffect(() => {
    const c = clampStep(curRef.current);
    curRef.current = c;
    target.value = c;
    sim.value = initSim(n, c, dm);
    setCur(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, dm]);

  useEffect(() => {
    if (step === undefined) return;
    const c = clampStep(step);
    curRef.current = c;
    target.value = c;
    setCur(c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  const { hit, rest, restLast } = dm;

  const landed = useSharedValue(false); // the last domino has already thudded

  useFrameCallback((info) => {
    const dtRaw = (info.timeSincePreviousFrame ?? 16) / 1000;
    const dt = Math.min(0.034, Math.max(0.001, dtRaw));
    const st = sim.value;
    if (st.a.length !== n) return;
    const a = st.a.slice();
    const v = st.v.slice();
    const m = st.m.slice();
    const f = st.f.slice();
    const tg = target.value;
    const SUB = 4;
    const h = dt / SUB;
    for (let k = 0; k < SUB; k++) {
      for (let i = 0; i < n; i++) {
        const rs = i === n - 1 ? restLast : rest;
        if (m[i] === 0 && i === 0 && tg > 0) {
          m[i] = 1;
          a[i] = 0.03;
          v[i] = 0.5;
        }
        if (m[i] === 2 && i < tg && (i === n - 1 || i + 1 < tg) && a[i] < rs - 0.03) {
          m[i] = 1;
          v[i] = 0.3;
        }
        if (m[i] === 3 && i < tg) m[i] = 1;
        if (m[i] === 2 && i >= tg && (i === n - 1 || ((m[i + 1] === 0 || m[i + 1] === 3) && a[i + 1] < 0.12))) {
          m[i] = 3;
          v[i] = -0.4;
        }
        if (m[i] === 1) {
          v[i] += G * Math.sin(a[i]) * h;
          a[i] += v[i] * h;
          if (a[i] >= rs) {
            a[i] = rs;
            if (v[i] > 1.1) {
              v[i] = -v[i] * 0.2;
            } else {
              v[i] = 0;
              m[i] = 2;
            }
          }
        } else if (m[i] === 3) {
          v[i] += (-SPRING_K * a[i] - SPRING_C * v[i]) * h;
          a[i] += v[i] * h;
          if (a[i] < 0) {
            a[i] = 0;
            v[i] = Math.abs(v[i]) > 0.6 ? -v[i] * 0.4 : 0;
          }
          if (a[i] < 0.004 && Math.abs(v[i]) < 0.06) {
            a[i] = 0;
            v[i] = 0;
            m[i] = 0;
          }
        }
      }
      // Contacts between neighbours: the falling one pushes the next, and a
      // fallen one lies on the next (so it slides down when that stands up).
      for (let i = 1; i < n; i++) {
        const rs = i === n - 1 ? restLast : rest;
        if (m[i - 1] === 1 && a[i - 1] > hit && m[i] !== 3 && i < tg) {
          const need = ((a[i - 1] - hit) / (rest - hit)) * rs;
          if (a[i] < need) {
            if (m[i] === 0) f[i] = 1;
            if (m[i] !== 1) m[i] = 1;
            a[i] = need;
            v[i] = Math.max(v[i], (v[i - 1] * rs) / (rest - hit));
          }
        }
        const gMax = hit + ((rest - hit) * a[i]) / rs;
        if ((m[i - 1] === 1 || m[i - 1] === 2) && a[i - 1] > gMax) {
          a[i - 1] = gMax;
          if (m[i - 1] === 1) v[i - 1] = Math.min(v[i - 1], (v[i] * (rest - hit)) / rs);
          if (m[i - 1] === 1 && i >= tg && m[i] === 0) {
            // held up by a domino that has not been told to fall yet
            m[i - 1] = 2;
            v[i - 1] = 0;
            f[i] = Math.max(f[i], 0.7);
          }
        }
      }
    }
    // A spark that grew this frame is a fresh hit; the last one thuds onto the table.
    let hitNow = false;
    for (let i = 0; i < n; i++) if (f[i] > st.f[i]) hitNow = true;
    const end = n - 1;
    if (a[end] < restLast * 0.5) landed.value = false;
    if (!landed.value && st.a[end] < restLast && a[end] >= restLast) {
      landed.value = true;
      runOnJS(buzz)("success");
    } else if (hitNow) {
      runOnJS(buzz)("tick");
    }
    let busy = false;
    for (let i = 0; i < n; i++) {
      f[i] = Math.max(0, f[i] - dt * 3.2);
      if (m[i] === 1 || m[i] === 3 || f[i] > 0) busy = true;
      if ((m[i] === 0 && i < tg) || (m[i] === 2 && i >= tg)) busy = true;
    }
    if (!busy && !st.busy) return;
    sim.value = { a, v, m, f, busy };
  });

  // Tap to advance (uncontrolled) or ask to advance (controlled).
  const g = useRef({ x: 0, y: 0, moved: 0 });
  const onStart = (e: GestureResponderEvent) => {
    const p = pt(e);
    g.current = { x: p.x, y: p.y, moved: 0 };
  };
  const onMove = (e: GestureResponderEvent) => {
    const p = pt(e);
    g.current.moved = Math.max(g.current.moved, Math.abs(p.x - g.current.x) + Math.abs(p.y - g.current.y));
  };
  const onEnd = () => {
    if (g.current.moved > 12) return;
    const c = curRef.current;
    // Uncontrolled: one tap runs the whole chain; the next tap stands it all up.
    const next = c >= n ? 0 : controlled ? c + 1 : n;
    if (!controlled) {
      curRef.current = next;
      target.value = next;
      setCur(next);
    }
    onStepChange?.(next);
  };

  const flat = StyleSheet.flatten([{ width: Wc, height: Hc }, style]) as ViewStyle;
  const rgbC = color;
  const items = useMemo(() => Array.from({ length: n }, (_, i) => i), [n]);
  const tableY = dm.gy - 21 * s;
  const tableH = 34 * s;

  return (
    <View style={flat} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* the table */}
        <RoundedRect x={4 * s} y={tableY + 7 * s} width={Math.max(1, Wc - 8 * s)} height={tableH} r={9 * s} color="#0b0b0e" opacity={0.6}>
          <Blur blur={5 * s} />
        </RoundedRect>
        <RoundedRect x={4 * s} y={tableY + 6 * s} width={Math.max(1, Wc - 8 * s)} height={tableH} r={8 * s} color="#101013" />
        <RoundedRect x={4 * s} y={tableY} width={Math.max(1, Wc - 8 * s)} height={tableH} r={8 * s}>
          <LinearGradient start={{ x: 0, y: tableY }} end={{ x: 0, y: tableY + tableH }} colors={["#2b2b33", "#202026", "#26262d"]} />
        </RoundedRect>
        <RoundedRect x={6 * s} y={tableY + 1} width={Math.max(1, Wc - 12 * s)} height={1.2} r={0.6} color="rgba(255,255,255,0.1)" />
        {items.map((i) => (
          <Domino key={i} i={i} n={n} sim={sim} dm={dm} color={rgbC} />
        ))}
      </Canvas>
      {items.map((i) => {
        const label = labels?.[i] ?? String(i + 1);
        const done = i < cur;
        return (
          <Text
            key={i}
            numberOfLines={1}
            pointerEvents="none"
            style={{
              position: "absolute",
              left: dm.padL + i * dm.d + dm.T / 2 + (dm.Wd * KX) / 2 - dm.d / 2,
              width: dm.d,
              top: dm.gy + 18 * s,
              textAlign: "center",
              fontSize: Math.max(9, 12 * s),
              fontWeight: "700",
              letterSpacing: 0.3,
              color: done ? color : "rgba(255,255,255,0.4)",
            }}
          >
            {label}
          </Text>
        );
      })}
    </View>
  );
}

function Wd2(dm: Dims) {
  return dm.Wd * KX;
}
