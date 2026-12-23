import { useEffect, useMemo, useRef } from "react";
import { StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Circle, Group, LinearGradient, Oval, Path, RadialGradient, RoundedRect, Skia, vec, type SkPath } from "@shopify/react-native-skia";
import { runOnJS, useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * NewtonsCradle — chrome steel balls hanging in a brushed-metal frame, with
 * real collisions. Each ball is a pendulum; when the end ball swings in and
 * hits the row, momentum is passed along the line and the ball at the other
 * end swings out (a little energy is lost on every hit, so it slowly dies
 * down and, if `autoplay` is on, a hand reaches in and lifts an end ball to
 * start it again: it never stops, so it works as a loader).
 *
 * Touch an end ball and drag it away from the row: it lifts, the strings follow
 * the pendulum angle, and when you let go it swings in. A tap on an end ball
 * lifts and releases it for you. Set `active={false}` to let it come to rest.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type NewtonsCradleProps = {
  /** Number of balls. */
  count?: number;
  /** Diameter of one ball in px. */
  size?: number;
  /** Steel tint of the balls. */
  color?: string;
  /** Run the simulation. When false the balls settle and stay still. */
  active?: boolean;
  /** Restart by itself whenever it has nearly stopped. */
  autoplay?: boolean;
  /** Haptic feedback on the clacks after you swing a ball. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

type Ctl = {
  li: number; // ball being lifted by the "hand", -1 for none
  lt: number;
  lf: number;
  lto: number;
  di: number; // ball held by the finger, -1 for none
  seq: number;
  side: number;
  quiet: number;
  dv: number;
  mv: number;
  t0: number;
  sx: number;
  sy: number;
  time: number;
};
type Cradle = { th: number[]; om: number[]; fl: number[]; c: Ctl };
type TouchState = { down: boolean; x: number; y: number; seq: number };
type Params = {
  n: number;
  L: number;
  D: number;
  px0: number;
  railY: number;
  w0: number;
  amp: number;
  e: number;
  drag: number;
  active: boolean;
  autoplay: boolean;
  hitR: number;
};

const W0 = 3.6; // sqrt(g / L): a swing takes about 1.75 s
const AMP = 0.58; // how far the hand lifts an end ball (~33 deg)
const KX = 0.55;
const KY = 0.32;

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

function freshCtl(): Ctl {
  return { li: -1, lt: 0, lf: 0, lto: 0, di: -1, seq: 0, side: 1, quiet: 0, dv: 0, mv: 0, t0: 0, sx: 0, sy: 0, time: 0 };
}

const CLACKS = 8; // how many hits can be felt after a swing
const WEAK = 0.15; // flash strength below which a hit is too soft to feel

// ---- physics (worklet) -----------------------------------------------------
// BEGIN PHYSICS
function stepCradle(st: Cradle, dt: number, tc: TouchState, P: Params): Cradle {
  "worklet";
  const n = P.n;
  const th = st.th.slice();
  const om = st.om.slice();
  const fl = st.fl.map((f) => Math.max(0, f - dt * 4));
  const c = { ...st.c };
  const kin: boolean[] = [];
  for (let i = 0; i < n; i++) kin.push(false);
  c.time += dt;

  // A finger came down: pick an end ball.
  if (tc.seq !== c.seq) {
    c.seq = tc.seq;
    let best = -1;
    let bd = 1e9;
    for (let q = 0; q < 2; q++) {
      const idx = q === 0 ? 0 : n - 1;
      if (q === 1 && n === 1) break;
      const bx = P.px0 + idx * P.D + P.L * Math.sin(th[idx]);
      const by = P.railY + P.L * Math.cos(th[idx]);
      const dd = Math.sqrt((tc.x - bx) * (tc.x - bx) + (tc.y - by) * (tc.y - by));
      if (dd < P.hitR && dd < bd) {
        bd = dd;
        best = idx;
      }
    }
    if (best >= 0) {
      c.di = best;
      c.li = -1;
      c.mv = 0;
      c.t0 = c.time;
      c.dv = 0;
      c.sx = tc.x;
      c.sy = tc.y;
    }
  }
  if (c.di >= 0) {
    const idx = c.di;
    if (tc.down) {
      const dx = tc.x - (P.px0 + idx * P.D);
      const dy = Math.max(P.L * 0.25, tc.y - P.railY);
      let tgt = Math.atan2(dx, dy);
      if (n === 1) tgt = Math.max(-1.4, Math.min(1.4, tgt));
      else if (idx === 0) tgt = Math.max(-1.4, Math.min(0, tgt));
      else tgt = Math.max(0, Math.min(1.4, tgt));
      const prev = th[idx];
      th[idx] = prev + (tgt - prev) * Math.min(1, dt * 28);
      c.dv = c.dv * 0.7 + ((th[idx] - prev) / dt) * 0.3;
      om[idx] = c.dv;
      kin[idx] = true;
      c.mv = Math.max(c.mv, Math.abs(tc.x - c.sx) + Math.abs(tc.y - c.sy));
    } else {
      if (c.mv < 8 && c.time - c.t0 < 0.4) {
        // a tap: lift it and let it go for them
        c.li = idx;
        c.lt = 0;
        c.lf = th[idx];
        c.lto = (n === 1 ? 1 : idx === 0 ? -1 : 1) * P.amp;
        om[idx] = 0;
      } else {
        om[idx] = Math.max(-9, Math.min(9, c.dv));
      }
      c.di = -1;
      c.quiet = 0;
    }
  }
  if (c.li >= 0 && c.di < 0) {
    c.lt += dt / 0.95;
    const u = Math.min(1, c.lt);
    const k = u * u * (3 - 2 * u);
    const prev = th[c.li];
    th[c.li] = c.lf + (c.lto - c.lf) * k;
    om[c.li] = (th[c.li] - prev) / dt;
    kin[c.li] = true;
    if (c.lt >= 1.04) {
      om[c.li] = 0;
      c.li = -1;
    }
  }

  const cd = P.active ? P.drag : 2.4;
  const w2 = P.w0 * P.w0;
  const nSub = Math.max(1, Math.min(16, Math.ceil(dt / 0.0022)));
  const h = dt / nSub;
  for (let s = 0; s < nSub; s++) {
    for (let i = 0; i < n; i++) {
      if (kin[i]) continue;
      om[i] += (-w2 * Math.sin(th[i]) - cd * om[i]) * h;
      th[i] += om[i] * h;
    }
    for (let pass = 0; pass < 6; pass++) {
      for (let q = 0; q < n - 1; q++) {
        const i = pass % 2 === 0 ? q : n - 2 - q;
        if (kin[i] || kin[i + 1]) continue;
        const gap = P.L * (Math.sin(th[i + 1]) - Math.sin(th[i]));
        if (gap < 0.0005) {
          const ci = P.L * Math.cos(th[i]);
          const cj = P.L * Math.cos(th[i + 1]);
          let vi = ci * om[i];
          let vj = cj * om[i + 1];
          const vr = vi - vj;
          if (vr > 0) {
            const imp = ((1 + P.e) / 2) * vr;
            vi -= imp;
            vj += imp;
            om[i] = vi / ci;
            om[i + 1] = vj / cj;
            fl[i] = Math.max(fl[i], Math.min(1, vr / (P.L * P.w0 * 0.7)));
          }
          if (gap < 0) {
            th[i] += gap / 2 / ci;
            th[i + 1] -= gap / 2 / cj;
          }
        }
      }
    }
  }

  // How much energy is left, against one ball swung out by the hand?
  let en = 0;
  for (let i = 0; i < n; i++) {
    const wv = om[i] / P.w0;
    en += 0.5 * wv * wv + (1 - Math.cos(th[i]));
  }
  en /= 1 - Math.cos(P.amp);
  if (P.autoplay && P.active && c.di < 0 && c.li < 0 && c.time > 0.25) {
    if (en < 0.2) c.quiet += dt;
    else c.quiet = 0;
    if (c.quiet > 0.35) {
      c.quiet = 0;
      c.side = -c.side;
      const idx = c.side < 0 || n === 1 ? 0 : n - 1;
      c.li = idx;
      c.lt = 0;
      c.lf = th[idx];
      c.lto = (n === 1 ? 1 : idx === 0 ? -1 : 1) * P.amp;
    }
  } else {
    c.quiet = 0;
  }
  return { th, om, fl, c };
}
// END PHYSICS

function Ball({
  i,
  sim,
  px,
  railY,
  L,
  r,
  s,
  dzx,
  dzy,
  baseY,
  color,
  clip,
}: {
  i: number;
  sim: SharedValue<Cradle>;
  px: number;
  railY: number;
  L: number;
  r: number;
  s: number;
  dzx: number;
  dzy: number;
  baseY: number;
  color: string;
  clip: SkPath;
}) {
  const tf = useDerivedValue(() => {
    const th = sim.value.th[i] ?? 0;
    return [{ translateX: px + L * Math.sin(th) }, { translateY: railY + L * Math.cos(th) }];
  });
  const strings = useDerivedValue(() => {
    const th = sim.value.th[i] ?? 0;
    const sn = Math.sin(th);
    const cs = Math.cos(th);
    const cx = px + L * sn;
    const cy = railY + L * cs;
    const ax = cx - r * 0.94 * sn;
    const ay = cy - r * 0.94 * cs;
    const b = Skia.PathBuilder.Make();
    b.moveTo(px - dzx / 2, railY + dzy / 2);
    b.lineTo(ax, ay);
    b.moveTo(px + dzx / 2, railY - dzy / 2);
    b.lineTo(ax, ay);
    return b.build();
  });
  const shadow = useDerivedValue(() => {
    const th = sim.value.th[i] ?? 0;
    const lift = Math.min(1, (1 - Math.cos(th)) * 3.2);
    const w = r * (2.1 + 0.9 * lift);
    return { x: px + L * Math.sin(th) - w / 2 + r * 0.22, w, op: 0.55 * (1 - 0.55 * lift) };
  });
  const sx = useDerivedValue(() => shadow.value.x);
  const sw = useDerivedValue(() => Math.max(1, shadow.value.w));
  const sop = useDerivedValue(() => shadow.value.op);

  const sky = mix(color, "#ffffff", 0.9);
  const cols = [
    sky,
    mix(color, "#ffffff", 0.45),
    mix(color, "#9aa4b2", 0.15),
    mix(color, "#14181e", 0.78),
    mix(color, "#050607", 0.88),
    mix(color, "#8a7a68", 0.35),
    mix(color, "#d8c7a8", 0.3),
    mix(color, "#f0e6d2", 0.45),
  ];
  const pos = [0, 0.2, 0.4, 0.47, 0.51, 0.56, 0.8, 1];

  return (
    <>
      <Oval x={sx} y={baseY - 3.2 * s} width={sw} height={6.4 * s} color="#000" opacity={sop}>
        <Blur blur={3 * s} />
      </Oval>
      <Path path={strings} style="stroke" strokeWidth={1.7 * s} color="rgba(0,0,0,0.35)" strokeCap="round" />
      <Path path={strings} style="stroke" strokeWidth={0.9 * s} color="rgba(236,241,247,0.95)" strokeCap="round" />
      <Group transform={tf}>
        <Circle cx={0} cy={0} r={r}>
          <LinearGradient start={vec(0, -r)} end={vec(0, r)} colors={cols} positions={pos} />
        </Circle>
        <Group clip={clip}>
          {/* neighbouring balls mirrored in this one */}
          <Oval x={-r * 0.98} y={-r * 0.6} width={r * 0.34} height={r * 1.2} color="rgba(10,12,16,0.3)">
            <Blur blur={1.4 * s} />
          </Oval>
          <Oval x={r * 0.66} y={-r * 0.6} width={r * 0.3} height={r * 1.2} color="rgba(240,246,255,0.28)">
            <Blur blur={1.4 * s} />
          </Oval>
          <Circle cx={0} cy={0} r={r}>
            <RadialGradient c={vec(0, 0)} r={r} colors={["rgba(0,0,0,0)", "rgba(0,0,0,0)", "rgba(6,8,12,0.62)"]} positions={[0, 0.6, 1]} />
          </Circle>
          {/* window-light highlights */}
          <Group transform={[{ translateX: -r * 0.36 }, { translateY: -r * 0.56 }, { rotate: -0.55 }]}>
            <Oval x={-r * 0.3} y={-r * 0.14} width={r * 0.6} height={r * 0.28} color="#ffffff" opacity={0.96}>
              <Blur blur={0.7 * s} />
            </Oval>
          </Group>
          <Oval x={r * 0.18} y={r * 0.52} width={r * 0.46} height={r * 0.2} color="#ffffff" opacity={0.3}>
            <Blur blur={1.6 * s} />
          </Oval>
        </Group>
        <Circle cx={0} cy={0} r={Math.max(0.5, r - 0.4)} style="stroke" strokeWidth={0.8} color="rgba(0,0,0,0.4)" />
        {/* eyelet */}
        <Circle cx={0} cy={-r * 0.94} r={1.5 * s} color="#59616c" />
      </Group>
    </>
  );
}

function Glint({
  i,
  sim,
  px,
  railY,
  L,
  D,
  s,
}: {
  i: number;
  sim: SharedValue<Cradle>;
  px: number;
  railY: number;
  L: number;
  D: number;
  s: number;
}) {
  const tf = useDerivedValue(() => {
    const st = sim.value;
    const t0 = st.th[i] ?? 0;
    const t1 = st.th[i + 1] ?? 0;
    const x = px + (L * (Math.sin(t0) + Math.sin(t1))) / 2 + D / 2;
    const y = railY + (L * (Math.cos(t0) + Math.cos(t1))) / 2;
    return [{ translateX: x }, { translateY: y }];
  });
  const op = useDerivedValue(() => Math.max(0, Math.min(1, (sim.value.fl[i] ?? 0) * 1.3)));
  const star = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    const R = 8 * s;
    const q = 1.2 * s;
    b.moveTo(0, -R).lineTo(q, -q).lineTo(R, 0).lineTo(q, q).lineTo(0, R).lineTo(-q, q).lineTo(-R, 0).lineTo(-q, -q).close();
    return b.build();
  }, [s]);
  return (
    <Group transform={tf} opacity={op}>
      <Circle cx={0} cy={0} r={5 * s} color="#ffffff" opacity={0.45}>
        <Blur blur={2.5 * s} />
      </Circle>
      <Path path={star} color="#ffffff" />
    </Group>
  );
}

export function NewtonsCradle({
  count = 5,
  size = 36,
  color = "#d9dee6",
  active = true,
  autoplay = true,
  haptics = true,
  style,
}: NewtonsCradleProps) {
  const buzz = useHaptics(haptics);
  const n = Math.max(1, Math.min(12, Math.round(count)));
  const sz = Math.max(16, size);
  const s = sz / 44;
  const r = sz / 2;
  const D = sz;
  const L = sz * 3.4;
  const swing = L * Math.sin(AMP);
  const dzx = 16 * s;
  const dzy = 9 * s;
  const chainW = n * D;
  const xs = swing + r + 28 * s;
  const Wc = chainW + xs * 2 + dzx;
  const railY = dzy / 2 + 16 * s;
  const ballY = railY + L;
  const baseY = ballY + r + 6 * s; // table top at mid depth
  const lipH = 12 * s;
  const Hc = baseY + dzy / 2 + lipH + 14 * s;
  const px0 = xs + dzx / 2 + r;

  const init = (): Cradle => ({
    th: Array.from({ length: n }, () => 0),
    om: Array.from({ length: n }, () => 0),
    fl: Array.from({ length: n }, () => 0),
    c: freshCtl(),
  });
  const sim = useSharedValue<Cradle>(init());
  const touch = useSharedValue<TouchState>({ down: false, x: 0, y: 0, seq: 0 });
  useEffect(() => {
    sim.value = init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);

  const P: Params = {
    n,
    L,
    D,
    px0,
    railY,
    w0: W0,
    amp: AMP,
    e: 0.9992,
    drag: 0.03,
    active,
    autoplay,
    hitR: r * 1.9 + 8,
  };
  const clacks = useSharedValue(0); // felt hits left
  const clackAt = useSharedValue(0);
  useFrameCallback((info) => {
    const dtRaw = (info.timeSincePreviousFrame ?? 16) / 1000;
    const dt = Math.min(0.034, Math.max(0.001, dtRaw));
    const st = sim.value;
    if (st.th.length !== n) return;
    const next = stepCradle(st, dt, touch.value, P);
    sim.value = next;
    // Only swings the user started are felt: a finger arms it, the autoplay hand disarms it.
    if (next.c.di >= 0 || st.c.di >= 0) clacks.value = CLACKS;
    else if (st.c.li < 0 && next.c.li >= 0) clacks.value = 0;
    if (clacks.value <= 0) return;
    let hard = 0;
    for (let i = 0; i < n; i++) if (next.fl[i] > st.fl[i]) hard = Math.max(hard, next.fl[i]);
    if (hard > WEAK && Math.abs(next.c.time - clackAt.value) > 0.15) {
      clackAt.value = next.c.time;
      clacks.value -= 1;
      runOnJS(buzz)(hard > 0.5 ? "light" : "tick");
    }
  });

  // Touch: positions are relative to the canvas.
  const root = useRef<{ measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const measure = () => {
    root.current?.measureInWindow((x, y) => {
      origin.current = { x: x || 0, y: y || 0 };
    });
  };
  const local = (e: GestureResponderEvent) => {
    const p = pt(e);
    return { x: p.x - origin.current.x, y: p.y - origin.current.y };
  };
  const seq = useRef(0);
  const onStart = (e: GestureResponderEvent) => {
    measure();
    const p = local(e);
    seq.current += 1;
    touch.value = { down: true, x: p.x, y: p.y, seq: seq.current };
  };
  const onMove = (e: GestureResponderEvent) => {
    const p = local(e);
    touch.value = { down: true, x: p.x, y: p.y, seq: seq.current };
  };
  const onEnd = () => {
    const t = touch.value;
    touch.value = { down: false, x: t.x, y: t.y, seq: seq.current };
  };
  const onLayout = (_: LayoutChangeEvent) => measure();

  const clip = useMemo(() => Skia.PathBuilder.Make().addCircle(0, 0, Math.max(1, r - 0.3)).build(), [r]);
  const brushed = useMemo(() => {
    // fine horizontal scratches over the table top
    const light = Skia.PathBuilder.Make();
    const dark = Skia.PathBuilder.Make();
    const x0 = xs - swing - r - 22 * s;
    const x1 = xs + chainW + swing + r + 22 * s + dzx;
    for (let k = 0; k < 34; k++) {
      const u = (k + 0.5) / 34;
      const y = baseY - dzy / 2 + u * dzy;
      const sh = (0.5 - u) * dzx;
      const a = x0 + sh + ((k * 37) % 11) * s;
      const b = x1 + sh - ((k * 53) % 13) * s;
      if (k % 2 === 0) light.moveTo(a, y).lineTo(b, y);
      else dark.moveTo(a, y + 0.4).lineTo(b, y + 0.4);
    }
    return { light: light.build(), dark: dark.build() };
  }, [xs, chainW, dzx, dzy, baseY, s, swing, r]);

  const postXL = xs - swing - r - 8 * s;
  const postXR = xs + chainW + swing + r + 8 * s;
  const railL = postXL;
  const railR = postXR;
  const bx0 = postXL - 14 * s;
  const bx1 = postXR + 14 * s;
  const yf = baseY + dzy / 2;
  const yb = baseY - dzy / 2;
  const topPoly = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    b.moveTo(bx0, yf).lineTo(bx1, yf).lineTo(bx1 + dzx, yb).lineTo(bx0 + dzx, yb).close();
    return b.build();
  }, [bx0, bx1, yf, yb, dzx]);

  const cyl = (y0: number, y1: number) => ({ start: vec(0, y0), end: vec(0, y1) });
  const rodCols = ["#f6f8fb", "#aeb7c2", "#566070", "#2c313a", "#8d97a4"];
  const rodPos = [0, 0.3, 0.6, 0.82, 1];
  const rodW = 6.4 * s;
  const frontY = railY + dzy / 2;
  const backY = railY - dzy / 2;
  const items = useMemo(() => Array.from({ length: n }, (_, i) => i), [n]);
  const flat = StyleSheet.flatten([{ width: Wc, height: Hc }, style]) as ViewStyle;

  const vRod = (x: number, y0: number, y1: number, key: string) => (
    <Group key={key}>
      <RoundedRect x={x - rodW / 2} y={y0} width={rodW} height={Math.max(1, y1 - y0)} r={rodW / 2}>
        <LinearGradient start={vec(x - rodW / 2, 0)} end={vec(x + rodW / 2, 0)} colors={["#59626f", "#f2f5f9", "#7d8795", "#2b3038"]} positions={[0, 0.3, 0.65, 1]} />
      </RoundedRect>
    </Group>
  );
  const hRod = (x0: number, x1: number, y: number, key: string) => (
    <Group key={key}>
      <RoundedRect x={x0} y={y - rodW / 2} width={Math.max(1, x1 - x0)} height={rodW} r={rodW / 2}>
        <LinearGradient {...cyl(y - rodW / 2, y + rodW / 2)} colors={rodCols} positions={rodPos} />
      </RoundedRect>
    </Group>
  );

  return (
    <View ref={root as never} style={flat} onLayout={onLayout} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* soft shadow under the whole thing */}
        <RoundedRect x={bx0 - 4 * s} y={yf + lipH * 0.6} width={Math.max(1, bx1 - bx0 + dzx + 8 * s)} height={10 * s} r={5 * s} color="#000" opacity={0.55}>
          <Blur blur={6 * s} />
        </RoundedRect>
        {/* base: lip then brushed top */}
        <RoundedRect x={bx0 - 1.5 * s} y={yf - 3 * s} width={Math.max(1, bx1 - bx0 + 3 * s)} height={lipH + 3 * s} r={4 * s}>
          <LinearGradient {...cyl(yf - 3 * s, yf + lipH)} colors={["#d5dbe3", "#8d97a4", "#4a525e", "#20242b"]} positions={[0, 0.25, 0.7, 1]} />
        </RoundedRect>
        <Path path={topPoly}>
          <LinearGradient {...cyl(yb, yf)} colors={["#3a4049", "#7b8591", "#aab3be"]} positions={[0, 0.6, 1]} />
        </Path>
        <Path path={brushed.light} style="stroke" strokeWidth={0.7} color="rgba(255,255,255,0.13)" />
        <Path path={brushed.dark} style="stroke" strokeWidth={0.7} color="rgba(0,0,0,0.16)" />
        <RoundedRect x={bx0 + 2 * s} y={yf - 2.2 * s} width={Math.max(1, bx1 - bx0 - 4 * s)} height={1.2} r={0.6} color="rgba(255,255,255,0.5)" />

        {/* back posts and back rail */}
        {vRod(postXL + dzx, backY, yb - 1, "bl")}
        {vRod(postXR + dzx, backY, yb - 1, "br")}
        {hRod(railL + dzx, railR + dzx, backY, "brail")}

        {/* balls and their shadows and strings */}
        {items.map((i) => (
          <Ball key={i} i={i} sim={sim} px={px0 + i * D} railY={railY} L={L} r={r} s={s} dzx={dzx} dzy={dzy} baseY={baseY} color={color} clip={clip} />
        ))}
        {items.slice(0, -1).map((i) => (
          <Glint key={i} i={i} sim={sim} px={px0 + i * D} railY={railY} L={L} D={D} s={s} />
        ))}

        {/* top frame ends that join the rails, front posts and front rail */}
        <Path
          path={Skia.PathBuilder.Make().moveTo(railL - 0, frontY).lineTo(railL + dzx, backY).moveTo(railR, frontY).lineTo(railR + dzx, backY).build()}
          style="stroke"
          strokeWidth={rodW * 0.75}
          strokeCap="round"
          color="#7d8795"
        />
        {vRod(postXL, frontY, yf - 2 * s, "fl")}
        {vRod(postXR, frontY, yf - 2 * s, "fr")}
        {hRod(railL, railR, frontY, "frail")}
        {[postXL, postXR].map((x, k) => (
          <Circle key={k} cx={x} cy={frontY} r={rodW * 0.82}>
            <RadialGradient c={vec(x - rodW * 0.25, frontY - rodW * 0.3)} r={rodW} colors={["#ffffff", "#9aa4b1", "#363c46"]} />
          </Circle>
        ))}
      </Canvas>
    </View>
  );
}
