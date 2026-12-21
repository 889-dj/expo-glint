import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, LinearGradient, Oval, Path, RadialGradient, Skia, vec, type SkPath } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";

/**
 * ConfettiPopper — a party popper. A paper cone sits in the corner with a pull
 * string; raise `trigger` and the string is yanked, the cone kicks back, a puff
 * of powder bursts out and paper confetti plus curling streamers fan across the
 * screen. Confetti tumbles in 3D (the faces flip and change shade), flutters
 * side to side on the air, then lands and settles in a pile along the bottom
 * edge before it slowly fades. Streamers unroll from the cone as long twisting
 * ribbons, curl as they fly and drape over the pile.
 *
 * Physics runs on the UI thread in one frame callback with preallocated pools.
 * Fills its parent and ignores touches; place it above your content.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type ConfettiPopperProps = {
  /** Increase this number to pop it. */
  trigger: number;
  colors?: string[];
  /** Where the base of the cone sits, as fractions of the width/height. */
  origin?: { x: number; y: number };
  /** Tilt of the cone in degrees from vertical (positive leans right). Defaults to pointing across the screen. */
  angle?: number;
  /** Width of the fan in degrees. */
  spread?: number;
  /** Paper pieces per pop (max 130 alive at once). */
  count?: number;
  /** Streamers per pop (max 12 alive at once). */
  streamers?: number;
  /** Launch speed range of the confetti in px/s. */
  power?: [number, number];
  gravity?: number;
  /** Scale of the cone drawing. */
  size?: number;
  /** Scale of the confetti pieces. */
  pieceSize?: number;
  /** Seconds the pile stays before it starts fading. */
  linger?: number;
  /** Gap in px between the pile and the bottom edge. */
  floorInset?: number;
  /** Show a built-in button that pops it (for demos). */
  showButton?: boolean;
  buttonLabel?: string;
  style?: StyleProp<ViewStyle>;
};

const NC = 130; // confetti pool
const CS = 16;
const NS = 12; // streamer pool
const M = 22; // points per streamer
const SEG = 10.5;
const NP = 10; // puffs
const O_PUFF = 16;
const O_C = 96;
const O_ST = O_C + NC * CS;
const O_SP = O_ST + NS * 10;
const TOTAL = O_SP + NS * M * 4;
const TIERS = [1, 0.72, 0.46, 0.22];

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Mix toward white (t > 0) or black (t < 0). */
function shade(hex: string, t: number) {
  const [r, g, b] = hexToRgb(hex);
  const to = t > 0 ? 255 : 0;
  const k = Math.abs(t);
  return `rgb(${Math.round(r + (to - r) * k)},${Math.round(g + (to - g) * k)},${Math.round(b + (to - b) * k)})`;
}
function rgba(hex: string, a: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

const Bucket = memo(function Bucket({ src, idx, color, opacity }: { src: SharedValue<SkPath[]>; idx: number; color: string; opacity: number }) {
  const p = useDerivedValue(() => src.value[idx]);
  return <Path path={p} color={color} opacity={opacity} />;
});

const Puff = memo(function Puff({ i, world, tick, tint }: { i: number; world: SharedValue<number[]>; tick: SharedValue<number>; tint: string }) {
  const base = O_PUFF + i * 8;
  const tr = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const life = a[base + 6] || 1;
    const t = Math.min(1, a[base + 5] / life);
    const r = 1 + (a[base + 7] - 1) * (1 - Math.pow(1 - t, 2.2));
    return [{ translateX: a[base + 1] }, { translateY: a[base + 2] }, { scale: Math.max(0.01, a[base] ? r : 0.01) }];
  });
  const op = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    if (!a[base]) return 0;
    const t = Math.min(1, a[base + 5] / (a[base + 6] || 1));
    return Math.max(0, (1 - t) * Math.min(1, t * 14));
  });
  return (
    <Group transform={tr} opacity={op}>
      <Circle cx={0} cy={0} r={1}>
        <RadialGradient c={vec(0, 0)} r={1} colors={[rgba(tint, 0.6), rgba(tint, 0.34), rgba(tint, 0)]} positions={[0, 0.55, 1]} />
      </Circle>
    </Group>
  );
});

export function ConfettiPopper({
  trigger,
  colors = ["#ff4d6d", "#ffd166", "#06d6a0", "#4cc9f0", "#b388ff", "#ff9f1c"],
  origin = { x: 0.13, y: 0.86 },
  angle,
  spread = 52,
  count = 80,
  streamers = 9,
  power = [520, 1180],
  gravity = 330,
  size = 1.25,
  pieceSize = 1,
  linger = 3,
  floorInset = 0,
  showButton = false,
  buttonLabel = "Pop it",
  style,
}: ConfettiPopperProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [inner, setInner] = useState(0);
  const ncol = Math.min(8, Math.max(1, colors.length));
  const NB = ncol * 2 * 4;
  const tilt = angle ?? (origin.x < 0.5 ? 36 : -36);

  const world = useSharedValue<number[]>(new Array(TOTAL).fill(0));
  const tick = useSharedValue(0);
  const clk = useSharedValue(0);
  const busy = useSharedValue(0);
  const placed = useSharedValue(0);
  const fire = useSharedValue(0);
  const lastFire = useSharedValue(0);
  const bw = useSharedValue(0);
  const bh = useSharedValue(0);
  const empty = useMemo(() => Skia.PathBuilder.Make().build(), []);

  const eff = trigger + inner;
  const first = useRef(true);
  const prevEff = useRef(eff);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      prevEff.current = eff;
      return;
    }
    if (eff > prevEff.current) fire.value = fire.value + 1;
    prevEff.current = eff;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eff]);

  useEffect(() => {
    bw.value = box.w;
    bh.value = box.h;
    busy.value = 1;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box.w, box.h]);

  const faceColors = useMemo(() => {
    const out: string[] = [];
    for (let c = 0; c < ncol; c++) {
      out.push(shade(colors[c], 0.1), shade(colors[c], -0.32));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colors.join(","), ncol]);

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    if (dt <= 0) return;
    clk.value += dt;
    const W = bw.value;
    const H = bh.value;
    if (W <= 0) return;
    const doFire = fire.value !== lastFire.value;
    if (doFire) lastFire.value = fire.value;
    const key = W * 7919 + H;
    if (!doFire && busy.value === 0 && placed.value === key) return;
    placed.value = key;

    const s = size;
    const ang0 = (tilt * Math.PI) / 180;
    const bx = W * origin.x;
    const by = H * origin.y;
    const fl = H - floorInset - 3;
    const pile = 15 * pieceSize;
    const ps = Math.max(0.6, Math.min(1.7, Math.min(W, H) / 560));
    world.modify((a) => {
      "worklet";
      a[8] = 0;
      // ---- cone springs ----
      a[0] += a[1] * dt;
      a[1] += (-260 * a[0] - 14 * a[1]) * dt;
      a[2] += a[3] * dt;
      a[3] += (-300 * a[2] - 13 * a[3]) * dt;
      a[4] += a[5] * dt;
      a[5] += (-170 * a[4] - 9.5 * a[5]) * dt;
      a[7] += dt;
      const rot = ang0 + a[2];
      const cx = bx + Math.sin(ang0) * a[0];
      const cy = by - Math.cos(ang0) * a[0];
      const mx = cx + Math.sin(rot) * 82 * s;
      const my = cy - Math.cos(rot) * 82 * s;
      a[9] = mx;
      a[10] = my;
      a[11] = cx;
      a[12] = cy;
      a[13] = rot;
      if (Math.abs(a[0]) > 0.05 || Math.abs(a[1]) > 0.5 || Math.abs(a[4]) > 0.01 || Math.abs(a[5]) > 0.05 || Math.abs(a[2]) > 0.002) a[8] = 1;

      // ---- fire ----
      if (doFire) {
        a[0] = 0;
        a[1] = -520;
        a[3] = (Math.sin(ang0) > 0 ? -1 : 1) * 2.6;
        a[4] = 1;
        a[5] = 0;
        a[7] = 0;
        const half = (spread * Math.PI) / 360;
        for (let n = 0; n < count; n++) {
          const i = a[14] % NC;
          a[14] = (a[14] + 1) % NC;
          const o = O_C + i * CS;
          const off = (Math.random() * 2 - 1) * 13 * s;
          const ang = rot + (Math.random() + Math.random() - 1) * half;
          const sp = (power[0] + Math.random() * (power[1] - power[0])) * ps;
          const w = (6.5 + Math.random() * 5) * pieceSize;
          a[o] = mx + Math.cos(rot) * off;
          a[o + 1] = my + Math.sin(rot) * off;
          a[o + 2] = Math.sin(ang) * sp;
          a[o + 3] = -Math.cos(ang) * sp;
          a[o + 4] = Math.random() * 6.28;
          a[o + 5] = 5 + Math.random() * 6;
          a[o + 6] = Math.random() * 6.28;
          a[o + 7] = (Math.random() - 0.5) * 3;
          a[o + 8] = w;
          a[o + 9] = w * (1.35 + Math.random() * 0.6);
          a[o + 10] = Math.floor(Math.random() * ncol);
          a[o + 11] = 1;
          a[o + 12] = fl - Math.pow(Math.random(), 2.4) * pile;
          a[o + 13] = 0;
          a[o + 14] = 0;
          a[o + 15] = 1.7 + Math.random() * 1.5;
        }
        const nst = Math.min(streamers, NS);
        for (let n = 0; n < nst; n++) {
          const i = a[15] % NS;
          a[15] = (a[15] + 1) % NS;
          const o = O_ST + i * 10;
          const ang = rot + (Math.random() * 2 - 1) * half * 0.85;
          const sp = (800 + Math.random() * 450) * ps;
          a[o] = 1;
          a[o + 1] = 0;
          a[o + 2] = Math.floor(Math.random() * ncol);
          a[o + 3] = Math.random() * 6.28;
          a[o + 4] = 5 + Math.random() * 4;
          a[o + 5] = Math.random() < 0.5 ? -1 : 1;
          a[o + 6] = mx;
          a[o + 7] = my;
          a[o + 8] = Math.sin(ang) * sp;
          a[o + 9] = -Math.cos(ang) * sp;
          for (let m = 0; m < M; m++) {
            const q = O_SP + (i * M + m) * 4;
            a[q] = mx;
            a[q + 1] = my;
            a[q + 2] = 0;
            a[q + 3] = 0;
          }
        }
        for (let n = 0; n < NP; n++) {
          const o = O_PUFF + n * 8;
          const ang = rot + (Math.random() * 2 - 1) * 0.7;
          const sp = 40 + Math.random() * 170;
          a[o] = 1;
          a[o + 1] = mx + (Math.random() - 0.5) * 14 * s;
          a[o + 2] = my + (Math.random() - 0.5) * 14 * s;
          a[o + 3] = Math.sin(ang) * sp;
          a[o + 4] = -Math.cos(ang) * sp - 20;
          a[o + 5] = -Math.random() * 0.06;
          a[o + 6] = 0.55 + Math.random() * 0.5;
          a[o + 7] = (26 + Math.random() * 30) * s;
        }
      }

      // ---- puffs ----
      const pd = Math.exp(-dt * 3.2);
      for (let n = 0; n < NP; n++) {
        const o = O_PUFF + n * 8;
        if (!a[o]) continue;
        a[o + 5] += dt;
        if (a[o + 5] >= a[o + 6]) {
          a[o] = 0;
          continue;
        }
        a[8] = 1;
        a[o + 3] *= pd;
        a[o + 4] = a[o + 4] * pd - 30 * dt;
        a[o + 1] += a[o + 3] * dt;
        a[o + 2] += a[o + 4] * dt;
      }

      // ---- confetti ----
      for (let i = 0; i < NC; i++) {
        const o = O_C + i * CS;
        const st = a[o + 11];
        if (st === 0) continue;
        a[8] = 1;
        if (st === 1) {
          const ph = a[o + 4] + a[o + 5] * dt;
          a[o + 4] = ph;
          const k = a[o + 15];
          const sp = Math.sqrt(a[o + 2] * a[o + 2] + a[o + 3] * a[o + 3]);
          const calm = Math.max(0, 1 - sp / 420);
          const ky = k * (0.55 + 0.45 * Math.abs(Math.cos(ph)));
          a[o + 2] += (Math.sin(ph * 0.5) * 620 * calm - a[o + 2] * k) * dt;
          a[o + 3] += (gravity - a[o + 3] * ky) * dt;
          a[o] += a[o + 2] * dt;
          a[o + 1] += a[o + 3] * dt;
          a[o + 6] += a[o + 7] * dt;
          if (a[o + 1] >= a[o + 12] && a[o + 3] > 0) {
            a[o + 1] = a[o + 12];
            a[o + 11] = 2;
            a[o + 2] = 0;
            a[o + 3] = 0;
          }
        } else {
          a[o + 13] += dt;
          a[o + 14] = Math.min(1, a[o + 14] + dt * 6);
          if (a[o + 13] > linger + 2.4) a[o + 11] = 0;
        }
      }

      // ---- streamers ----
      for (let i = 0; i < NS; i++) {
        const o = O_ST + i * 10;
        if (!a[o]) continue;
        a[8] = 1;
        const prevAge = a[o + 1];
        const age = prevAge + dt;
        a[o + 1] = age;
        if (age > linger + 1.4 + 2.4) {
          a[o] = 0;
          continue;
        }
        const amp = 1250 * Math.exp(-age * 1.15);
        const tw = a[o + 4] * a[o + 5];
        for (let m = 0; m < M; m++) {
          const q = O_SP + (i * M + m) * 4;
          const rel = m * 0.02;
          if (age < rel) {
            a[q] = a[o + 6];
            a[q + 1] = a[o + 7];
            continue;
          }
          if (prevAge < rel) {
            a[q + 2] = a[o + 8] * 0.6;
            a[q + 3] = a[o + 9] * 0.6;
          }
          const phi = age * tw + m * 0.62 * a[o + 5] + a[o + 3];
          a[q + 2] += Math.cos(phi) * amp * dt;
          a[q + 3] += (Math.sin(phi) * amp + gravity * 0.75) * dt;
          const dr = Math.exp(-dt * 1.15);
          a[q + 2] *= dr;
          a[q + 3] *= dr;
          a[q] += a[q + 2] * dt;
          a[q + 1] += a[q + 3] * dt;
        }
        for (let pass = 0; pass < 2; pass++) {
          for (let m = 1; m < M; m++) {
            if (age < m * 0.02) break;
            const q = O_SP + (i * M + m) * 4;
            const r = q - 4;
            const dx = a[q] - a[r];
            const dy = a[q + 1] - a[r + 1];
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d > SEG) {
              const e = (d - SEG) / d;
              a[q] -= dx * e * 0.9;
              a[q + 1] -= dy * e * 0.9;
              a[q + 2] += (a[r + 2] - a[q + 2]) * 0.2;
              a[q + 3] += (a[r + 3] - a[q + 3]) * 0.2;
            }
            if (a[q + 1] > fl) {
              a[q + 1] = fl;
              a[q + 3] = 0;
              a[q + 2] *= 0.7;
            }
          }
        }
      }
      return a;
    }, false);
    busy.value = world.value[8] > 0 ? 1 : 0;
    tick.value += 1;
  });

  // Every piece of paper, grouped by colour, face and how faded it is: one Path each.
  const buckets = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const bs: (ReturnType<typeof Skia.PathBuilder.Make> | null)[] = new Array(NB).fill(null);
    for (let i = 0; i < NC; i++) {
      const o = O_C + i * CS;
      const st = a[o + 11];
      if (st === 0) continue;
      const lay = a[o + 14];
      const fd = st === 2 ? Math.max(0, Math.min(1, (a[o + 13] - linger) / 2.4)) : 0;
      const tier = Math.min(3, Math.round(fd * 3));
      const f0 = Math.cos(a[o + 4]);
      const ff = f0 * (1 - lay) + (f0 >= 0 ? 0.95 : -0.95) * lay;
      const face = ff >= 0 ? 0 : 1;
      const bi = ((a[o + 10] * 2 + face) * 4 + tier) | 0;
      let b = bs[bi];
      if (!b) {
        b = Skia.PathBuilder.Make();
        bs[bi] = b;
      }
      const hw = (a[o + 8] / 2) * Math.max(0.1, Math.abs(ff));
      const hh = (a[o + 9] / 2) * (1 - 0.62 * lay);
      const th = a[o + 6] + Math.sin(a[o + 4] * 0.6) * 0.45 * (1 - lay);
      const c = Math.cos(th);
      const sn = Math.sin(th);
      const x = a[o];
      const y = a[o + 1];
      b.moveTo(x - hw * c + hh * sn, y - hw * sn - hh * c);
      b.lineTo(x + hw * c + hh * sn, y + hw * sn - hh * c);
      b.lineTo(x + hw * c - hh * sn, y + hw * sn + hh * c);
      b.lineTo(x - hw * c - hh * sn, y - hw * sn + hh * c);
      b.close();
    }
    for (let i = 0; i < NS; i++) {
      const o = O_ST + i * 10;
      if (!a[o]) continue;
      const age = a[o + 1];
      const fd = Math.max(0, Math.min(1, (age - (linger + 1.4)) / 2.4));
      const tier = Math.min(3, Math.round(fd * 3));
      const col = a[o + 2];
      const ph = a[o + 3];
      const tws = a[o + 4] * 0.6;
      let pLx = 0;
      let pLy = 0;
      let pRx = 0;
      let pRy = 0;
      let pc = 0;
      for (let m = 0; m < M; m++) {
        if (age < m * 0.02) break;
        const q = O_SP + (i * M + m) * 4;
        const q0 = m > 0 ? q - 4 : q;
        const q1 = m < M - 1 && age >= (m + 1) * 0.02 ? q + 4 : q;
        let tx = a[q1] - a[q0];
        let ty = a[q1 + 1] - a[q0 + 1];
        const tl = Math.sqrt(tx * tx + ty * ty) || 1;
        tx /= tl;
        ty /= tl;
        const cs = Math.cos(ph + m * 0.8 + age * tws);
        const hw = 4.6 * (0.1 + 0.9 * Math.abs(cs));
        const lx = a[q] - ty * hw;
        const ly = a[q + 1] + tx * hw;
        const rx = a[q] + ty * hw;
        const ry = a[q + 1] - tx * hw;
        if (m > 0) {
          const face = pc + cs >= 0 ? 0 : 1;
          const bi = ((col * 2 + face) * 4 + tier) | 0;
          let b = bs[bi];
          if (!b) {
            b = Skia.PathBuilder.Make();
            bs[bi] = b;
          }
          b.moveTo(pLx, pLy);
          b.lineTo(lx, ly);
          b.lineTo(rx, ry);
          b.lineTo(pRx, pRy);
          b.close();
        }
        pLx = lx;
        pLy = ly;
        pRx = rx;
        pRy = ry;
        pc = cs;
      }
    }
    const out: SkPath[] = new Array(NB);
    for (let k = 0; k < NB; k++) {
      const b = bs[k];
      out[k] = b ? b.build() : empty;
    }
    return out;
  });

  // ---- cone ----
  const geo = useMemo(() => {
    const body = Skia.PathBuilder.Make();
    body.moveTo(-3, -1);
    body.quadTo(-12, -38, -25, -82);
    body.lineTo(25, -82);
    body.quadTo(12, -38, 3, -1);
    body.quadTo(0, 2, -3, -1);
    body.close();
    const stripeA = Skia.PathBuilder.Make();
    const stripeB = Skia.PathBuilder.Make();
    const dots = Skia.PathBuilder.Make();
    const n = 7;
    for (let k = 0; k < n; k++) {
      const x0 = -36 + k * (72 / n);
      const x1 = -36 + (k + 1) * (72 / n);
      const bb = k % 2 === 0 ? stripeA : stripeB;
      bb.moveTo(0, 0);
      bb.lineTo(x0 * 1.2, -98);
      bb.lineTo(x1 * 1.2, -98);
      bb.close();
      const mxk = (x0 + x1) / 2;
      for (let r = 0; r < 3; r++) {
        const y = -22 - r * 19 - (k % 2) * 9;
        dots.addCircle((mxk * -y) / 82, y, 1.5 + r * 0.35);
      }
    }
    return { body: body.build(), stripeA: stripeA.build(), stripeB: stripeB.build(), dots: dots.build() };
  }, []);

  const coneT = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    return [{ translateX: a[11] }, { translateY: a[12] }, { rotate: a[13] }, { scale: size }];
  });
  const strP = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const t = clk.value;
    const pull = a[4];
    const len = 36 + 32 * pull;
    const sway = Math.sin(t * 1.9) * 3 + Math.sin(t * 3.3) * 1.2 - a[5] * 0.05 + pull * 6;
    const b = Skia.PathBuilder.Make();
    b.moveTo(0, 2);
    b.cubicTo(sway * 0.2, len * 0.35, sway * 1.1, len * 0.7, sway, len);
    b.addCircle(sway, len + 5, 4.5);
    return b.build();
  });
  const ringOp = useDerivedValue(() => {
    tick.value;
    const t = world.value[7];
    return t < 0.28 ? 1 - t / 0.28 : 0;
  });
  const ringR = useDerivedValue(() => {
    tick.value;
    const t = world.value[7];
    return 6 + Math.min(0.3, t) * 190;
  });
  const ringC = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    return vec(a[9], a[10]);
  });

  const gold = "#f3c969";
  const c0 = colors[0];
  const c1 = colors[1 % colors.length];
  const c2 = colors[2 % colors.length];

  return (
    <View
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {box.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Group transform={coneT}>
            <Path path={strP} style="stroke" strokeWidth={1.7} strokeCap="round" color="#efe2bd" />
            <Group clip={geo.body}>
              <Path path={geo.body} color={shade(c0, 0.08)} />
              <Path path={geo.stripeA} color={c1} />
              <Path path={geo.stripeB} color={c2} />
              <Path path={geo.dots} color="rgba(255,255,255,0.85)" />
              <Path path={geo.body}>
                <LinearGradient
                  start={vec(-25, 0)}
                  end={vec(25, 0)}
                  colors={["rgba(0,0,0,0.38)", "rgba(255,255,255,0.0)", "rgba(255,255,255,0.3)", "rgba(0,0,0,0.0)", "rgba(0,0,0,0.42)"]}
                  positions={[0, 0.28, 0.4, 0.62, 1]}
                />
              </Path>
            </Group>
            <Path path={geo.body} style="stroke" strokeWidth={0.8} color="rgba(0,0,0,0.3)" />
            <Oval x={-25} y={-88} width={50} height={12} color="#2a1c3b" />
            <Oval x={-25} y={-88} width={50} height={12} style="stroke" strokeWidth={2.2} color={gold} />
            <Circle cx={0} cy={0} r={4.2} color={gold} />
          </Group>

          {Array.from({ length: ncol * 2 * 4 }, (_, k) => (
            <Bucket key={k} src={buckets} idx={k} color={faceColors[k >> 2]} opacity={TIERS[k & 3]} />
          ))}

          {Array.from({ length: NP }, (_, i) => (
            <Puff key={i} i={i} world={world} tick={tick} tint={i % 3 === 0 ? shade(colors[i % ncol], 0.65) : "#fff8e8"} />
          ))}
          <Circle c={ringC} r={ringR} style="stroke" strokeWidth={2.5} color="#fff6d8" opacity={ringOp} />
        </Canvas>
      ) : null}
      {showButton ? (
        <View pointerEvents="box-none" style={styles.btnWrap}>
          <Pressable onPress={() => setInner((n) => n + 1)} style={styles.btn}>
            <Text style={styles.btnText}>{buttonLabel}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  btnWrap: { position: "absolute", left: 0, right: 0, bottom: 28, alignItems: "center" },
  btn: {
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.28)",
  },
  btnText: { color: "#fff", fontWeight: "600", fontSize: 15 },
});
