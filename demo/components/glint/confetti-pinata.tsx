import { memo, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, LinearGradient, Path, RadialGradient, Rect, Skia, vec, type SkPath } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";

/**
 * ConfettiPinata — a paper-mache star piñata hanging from a string. Every time
 * `trigger` goes up somebody swings a stick at it: the piñata rocks on its
 * string like a damped pendulum, twists, squashes at the hit and a crack opens
 * across the paper. On the last hit (3 by default) it bursts: wrapped sweets
 * and paper bits fly out, fall with gravity and bounce on the floor line.
 * A few seconds later the string is reeled in and a fresh piñata, in the next
 * colours, drops in and bobs on its string.
 *
 * Physics runs on the UI thread in one frame callback with preallocated pools.
 * Fills its parent and ignores touches; place it above your content.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type ConfettiPinataProps = {
  /** Every increase is one hit. */
  trigger: number;
  /** Paper and candy colours. */
  colors?: string[];
  /** Hits needed to burst it. */
  hits?: number;
  /** Radius of the star in px. */
  size?: number;
  /** Length of the string above the star, as a fraction of the height. */
  stringLength?: number;
  gravity?: number;
  /** Gap in px between the floor line and the bottom edge. */
  floorInset?: number;
  /** Draw a faint floor line. */
  showFloor?: boolean;
  style?: StyleProp<ViewStyle>;
};

const NBIT = 90;
const BS = 14;
const NCD = 22;
const CDS = 10;
const O_BIT = 44;
const O_CD = O_BIT + NBIT * BS;
const TOTAL = O_CD + NCD * CDS;
const TIERS = 3;

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function shade(hex: string, t: number) {
  const [r, g, b] = hexToRgb(hex);
  const to = t > 0 ? 255 : 0;
  const k = Math.abs(t);
  return `rgb(${Math.round(r + (to - r) * k)},${Math.round(g + (to - g) * k)},${Math.round(b + (to - b) * k)})`;
}

/** Half width of a star point at distance rho from the centre (unit radius). */
function pointHw(rho: number) {
  return Math.max(0.02, Math.min(0.3, 0.494 * (1 - Math.min(rho, 1))));
}

const Band = memo(function Band({
  path,
  idx,
  colors,
  off,
}: {
  path: SkPath;
  idx: number;
  colors: string[];
  off: SharedValue<number>;
}) {
  const col = useDerivedValue(() => colors[(idx + off.value) % colors.length]);
  return <Path path={path} color={col} />;
});

const BitBucket = memo(function BitBucket({
  src,
  k,
  colors,
  off,
}: {
  src: SharedValue<SkPath[]>;
  k: number;
  colors: string[];
  off: SharedValue<number>;
}) {
  const p = useDerivedValue(() => src.value[k]);
  // k = colour * 2 + face; `colors` holds a front and a darker back shade per colour.
  const col = useDerivedValue(() => colors[(((k >> 1) + off.value) % (colors.length / 2)) * 2 + (k & 1)]);
  return <Path path={p} color={col} />;
});

export function ConfettiPinata({
  trigger,
  colors = ["#ff4d6d", "#ffc233", "#2ec4b6", "#4d8dff", "#b86bff", "#ff8a3d"],
  hits = 3,
  size = 110,
  stringLength = 0.2,
  gravity = 1700,
  floorInset = 0,
  showFloor = true,
  style,
}: ConfettiPinataProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const ncol = Math.min(8, Math.max(2, colors.length));
  const cols = useMemo(() => colors.slice(0, ncol), [colors.join(","), ncol]);

  const faces = useMemo(() => cols.flatMap((c) => [shade(c, 0.08), shade(c, -0.3)]), [cols]);

  const world = useSharedValue<number[]>(new Array(TOTAL).fill(0));
  const tick = useSharedValue(0);
  const busy = useSharedValue(0);
  const placed = useSharedValue(0);
  const fire = useSharedValue(0);
  const lastFire = useSharedValue(0);
  const bw = useSharedValue(0);
  const bh = useSharedValue(0);
  const off = useSharedValue(0);
  const empty = useMemo(() => Skia.PathBuilder.Make().build(), []);

  const first = useRef(true);
  const prev = useRef(trigger);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      prev.current = trigger;
      return;
    }
    if (trigger > prev.current) fire.value = fire.value + 1;
    prev.current = trigger;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger]);
  useEffect(() => {
    bw.value = box.w;
    bh.value = box.h;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box.w, box.h]);

  const R = size;
  const Ls = box.h * stringLength;

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    if (dt <= 0) return;
    const W = bw.value;
    const H = bh.value;
    if (W <= 0) return;
    const doFire = fire.value !== lastFire.value;
    if (doFire) lastFire.value = fire.value;
    const key = W * 7919 + H;
    if (!doFire && busy.value === 0 && placed.value === key) return;
    placed.value = key;

    const cx = W * 0.5;
    const L0 = H * stringLength;
    const fl = H - floorInset - 3;
    const ps = Math.max(0.6, Math.min(1.5, Math.min(W, H) / 560));

    world.modify((a) => {
      "worklet";
      a[24] = 0;
      a[27] = cx;
      a[28] = L0;
      a[29] = R;
      const ph = a[9];
      if (a[39] === 0) {
        // first run: the star is there
        a[39] = 1;
        a[23] = 1;
        a[30] = 1;
      }

      // ---- stick: start a swing ----
      if (doFire && ph === 0 && a[23] === 1) {
        if (a[11] > 0.04 && a[11] < 0.16 && a[25] === 0) a[11] = 0.16; // land the previous hit first
        a[26] = a[26] === 0 ? 1 : -a[26];
        const hs = a[26];
        a[12] = hs;
        a[11] = 0.0001;
        a[25] = 0;
        const D = L0 + a[13] + R;
        const sx = cx - Math.sin(a[0]) * D;
        const sy = Math.cos(a[0]) * D;
        const hx = cx - hs * Math.min(W * 0.3, 300);
        const hy = sy + Math.min(H * 0.26, 220);
        const tx = sx - hs * R * 0.7;
        const ty = sy;
        a[32] = hx;
        a[33] = hy;
        a[34] = Math.atan2(ty - hy, tx - hx);
        a[35] = Math.sqrt((tx - hx) * (tx - hx) + (ty - hy) * (ty - hy));
      }
      if (a[11] > 0) {
        a[11] += dt;
        a[24] = 1;
        if (a[11] > 0.7) a[11] = 0;
      }

      // ---- the stick lands ----
      if (a[11] >= 0.16 && a[25] === 0 && a[12] !== 0) {
        a[25] = 1;
        const hs = a[12];
        a[8] += 1;
        a[1] = Math.max(-3.9, Math.min(3.9, a[1] - hs * (2.5 + Math.random() * 0.5)));
        a[3] += hs * (5 + Math.random() * 3);
        a[5] += hs * (7 + Math.random() * 3);
        a[6] = 1;
        a[7] = 0;
        a[15] = 0;
        const D = L0 + a[13] + R;
        const sx = cx - Math.sin(a[0]) * D;
        const sy = Math.cos(a[0]) * D;
        a[17] = sx - hs * R * 0.8;
        a[18] = sy - R * 0.05;
        const set = a[8] - 1;
        if (a[8] < hits && set < 4) a[19 + set] = 0.0001;
        if (a[8] >= hits) {
          // burst
          a[9] = 1;
          a[10] = 0;
          a[23] = 0;
          a[31] = 0;
          a[36] = sx;
          a[37] = sy;
          for (let n = 0; n < NCD; n++) {
            const o = O_CD + n * CDS;
            const ang = Math.random() * Math.PI * 2;
            const sp = (220 + Math.random() * 560) * ps;
            a[o] = sx + Math.cos(ang) * R * 0.3;
            a[o + 1] = sy + Math.sin(ang) * R * 0.3;
            a[o + 2] = Math.cos(ang) * sp + hs * 60;
            a[o + 3] = Math.sin(ang) * sp - 260 * ps;
            a[o + 4] = Math.random() * 6.28;
            a[o + 5] = (Math.random() - 0.5) * 18;
            a[o + 6] = (9 + Math.random() * 4) * (R / 110);
            a[o + 7] = Math.floor(Math.random() * 8);
            a[o + 8] = 1;
            a[o + 9] = 0;
          }
          for (let n = 0; n < NBIT; n++) {
            const o = O_BIT + n * BS;
            const ang = Math.random() * Math.PI * 2;
            const sp = (140 + Math.random() * 620) * ps;
            const w = (6 + Math.random() * 6) * (R / 110);
            a[o] = sx + Math.cos(ang) * R * 0.4;
            a[o + 1] = sy + Math.sin(ang) * R * 0.4;
            a[o + 2] = Math.cos(ang) * sp;
            a[o + 3] = Math.sin(ang) * sp - 200 * ps;
            a[o + 4] = Math.random() * 6.28;
            a[o + 5] = 6 + Math.random() * 7;
            a[o + 6] = Math.random() * 6.28;
            a[o + 7] = (Math.random() - 0.5) * 6;
            a[o + 8] = w;
            a[o + 9] = w * (1.6 + Math.random() * 1.2);
            a[o + 10] = Math.floor(Math.random() * 8);
            a[o + 11] = 1;
            a[o + 12] = 0;
            a[o + 13] = 1.4 + Math.random() * 1.2;
          }
        } else {
          // a few scraps of paper from the hit
          for (let n = 0; n < 9; n++) {
            const o = O_BIT + ((a[38] | 0) % NBIT) * BS;
            a[38] += 1;
            const ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.6 + hs * 0.3;
            const sp = (120 + Math.random() * 380) * ps;
            const w = (4.5 + Math.random() * 4) * (R / 110);
            a[o] = a[17];
            a[o + 1] = a[18];
            a[o + 2] = Math.cos(ang) * sp - hs * 80;
            a[o + 3] = Math.sin(ang) * sp;
            a[o + 4] = Math.random() * 6.28;
            a[o + 5] = 6 + Math.random() * 7;
            a[o + 6] = Math.random() * 6.28;
            a[o + 7] = (Math.random() - 0.5) * 6;
            a[o + 8] = w;
            a[o + 9] = w * (1.6 + Math.random());
            a[o + 10] = Math.floor(Math.random() * 8);
            a[o + 11] = 1;
            a[o + 12] = 0;
            a[o + 13] = 1.4 + Math.random() * 1.2;
          }
        }
      }

      // ---- the piñata rocks ----
      a[1] += (-12 * Math.sin(a[0]) - 0.55 * a[1]) * dt;
      a[0] += a[1] * dt;
      if (a[0] > 1.15) {
        a[0] = 1.15;
        a[1] *= -0.3;
      } else if (a[0] < -1.15) {
        a[0] = -1.15;
        a[1] *= -0.3;
      }
      a[3] += (-70 * a[2] - 3.5 * a[3]) * dt;
      a[2] += a[3] * dt;
      a[5] += (-38 * a[4] - 2.4 * a[5]) * dt;
      a[4] += a[5] * dt;
      a[7] += (-300 * a[6] - 11 * a[7]) * dt;
      a[6] += a[7] * dt;
      a[15] += dt;
      for (let k = 0; k < 4; k++) if (a[19 + k] > 0 && a[19 + k] < 1) a[19 + k] = Math.min(1, a[19 + k] + dt * 5);
      if (Math.abs(a[0]) > 0.003 || Math.abs(a[1]) > 0.01 || Math.abs(a[2]) > 0.003 || Math.abs(a[4]) > 0.004 || Math.abs(a[6]) > 0.004 || a[15] < 0.4) a[24] = 1;

      // ---- phases after the burst ----
      if (a[9] >= 1) {
        a[10] += dt;
        a[24] = 1;
        a[31] += dt;
        if (a[9] === 1) {
          a[30] = Math.max(0, Math.min(1, 1 - (a[10] - 3.8) / 0.7));
          if (a[10] > 4.5) {
            a[9] = 2;
            a[10] = 0;
            for (let n = 0; n < NCD; n++) a[O_CD + n * CDS + 8] = 0;
            for (let n = 0; n < NBIT; n++) a[O_BIT + n * BS + 11] = 0;
          }
        } else if (a[9] === 2) {
          // reel the string in
          const u = Math.min(1, a[10] / 0.6);
          a[13] = -(L0 + R * 2.4) * (u * u * (3 - 2 * u));
          if (a[10] >= 0.6) {
            a[9] = 3;
            a[10] = 0;
            a[13] = -(L0 + R * 2.4);
            a[14] = 0;
            a[23] = 1;
            a[30] = 1;
            a[8] = 0;
            for (let k = 0; k < 4; k++) a[19 + k] = 0;
            a[0] = 0;
            a[1] = (Math.random() - 0.5) * 0.8;
            a[2] = 0;
            a[3] = 0;
            a[4] = 0;
            a[5] = 0;
            a[6] = 0;
            a[7] = 0;
            a[11] = 0;
            a[25] = 0;
            a[40] = 1;
          }
        } else if (a[9] === 3) {
          a[14] += (-75 * a[13] - 7 * a[14]) * dt;
          a[13] += a[14] * dt;
          if (a[10] > 0.4 && Math.abs(a[13]) < 0.6 && Math.abs(a[14]) < 4) {
            a[13] = 0;
            a[14] = 0;
            a[9] = 0;
          }
        }
      }

      // ---- bits ----
      for (let i = 0; i < NBIT; i++) {
        const o = O_BIT + i * BS;
        const st = a[o + 11];
        if (st === 0) continue;
        a[24] = 1;
        if (st === 1) {
          const phs = a[o + 4] + a[o + 5] * dt;
          a[o + 4] = phs;
          const k = a[o + 13];
          const sp = Math.sqrt(a[o + 2] * a[o + 2] + a[o + 3] * a[o + 3]);
          const calm = Math.max(0, 1 - sp / 420);
          const ky = k * (0.55 + 0.45 * Math.abs(Math.cos(phs)));
          a[o + 2] += (Math.sin(phs * 0.5) * 520 * calm - a[o + 2] * k) * dt;
          a[o + 3] += (gravity * 0.3 - a[o + 3] * ky) * dt;
          a[o] += a[o + 2] * dt;
          a[o + 1] += a[o + 3] * dt;
          a[o + 6] += a[o + 7] * dt;
          if (a[o + 1] >= fl - 1 && a[o + 3] > 0) {
            a[o + 1] = fl - 1;
            a[o + 11] = 2;
            a[o + 2] = 0;
            a[o + 3] = 0;
          }
        } else {
          a[o + 12] = Math.min(1, a[o + 12] + dt * 7);
        }
      }

      // ---- candy ----
      for (let i = 0; i < NCD; i++) {
        const o = O_CD + i * CDS;
        if (a[o + 8] === 0) continue;
        a[24] = 1;
        const r = a[o + 6];
        a[o + 3] += gravity * dt;
        a[o + 2] *= Math.exp(-dt * 0.25);
        a[o] += a[o + 2] * dt;
        a[o + 1] += a[o + 3] * dt;
        a[o + 4] += a[o + 5] * dt;
        if (a[o] < r) {
          a[o] = r;
          a[o + 2] = Math.abs(a[o + 2]) * 0.6;
        } else if (a[o] > W - r) {
          a[o] = W - r;
          a[o + 2] = -Math.abs(a[o + 2]) * 0.6;
        }
        const gy = fl - r;
        if (a[o + 1] >= gy) {
          a[o + 1] = gy;
          if (a[o + 3] > 120) {
            a[o + 3] = -a[o + 3] * 0.5;
            a[o + 2] *= 0.82;
            a[o + 5] *= 0.7;
            a[o + 9] = 0;
          } else {
            a[o + 3] = 0;
            a[o + 9] = 1;
          }
        }
        if (a[o + 9] === 1) {
          a[o + 2] *= Math.exp(-dt * 4);
          a[o + 5] += (a[o + 2] / r - a[o + 5]) * Math.min(1, dt * 10);
        }
      }
      return a;
    }, false);
    if (world.value[40] > 0) {
      world.modify((a) => {
        "worklet";
        a[40] = 0;
        return a;
      }, false);
      off.value = off.value + 1;
    }
    busy.value = world.value[24] > 0 ? 1 : 0;
    tick.value += 1;
  });

  // ---- static star art, unit radius ----
  const art = useMemo(() => {
    const V: number[][] = [];
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const r = k % 2 === 0 ? 1 : 0.5;
      V.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const star = Skia.PathBuilder.Make();
    const mid = (i: number) => [(V[i % 10][0] + V[(i + 1) % 10][0]) / 2, (V[i % 10][1] + V[(i + 1) % 10][1]) / 2];
    const m0 = mid(9);
    star.moveTo(m0[0], m0[1]);
    for (let k = 0; k < 10; k++) {
      const m = mid(k);
      star.quadTo(V[k][0], V[k][1], m[0], m[1]);
    }
    star.close();

    // fringe tiers: tier index outward-first; each has one path per colour slot
    const tiers: { shadow: SkPath; bands: SkPath[] }[] = [];
    const bandsOrder = [4, 3, 2, 1, 0];
    for (const j of bandsOrder) {
      const shadow = Skia.PathBuilder.Make();
      const bands: ReturnType<typeof Skia.PathBuilder.Make>[] = [];
      for (let c = 0; c < ncol; c++) bands.push(Skia.PathBuilder.Make());
      for (let p = 0; p < 5; p++) {
        const ang = -Math.PI / 2 + (p * 2 * Math.PI) / 5;
        const dx = Math.cos(ang);
        const dy = Math.sin(ang);
        const nx = -dy;
        const ny = dx;
        const pt = (rho: number, u: number) => [dx * rho + nx * u, dy * rho + ny * u];
        const ra = 0.4 + j * 0.12;
        const rb = Math.min(1.0, ra + 0.3);
        const wa = pointHw(ra) * 1.04;
        const wb = pointHw(rb) * 1.04;
        const tooth = 0.1;
        const m = 6;
        const draw = (bb: ReturnType<typeof Skia.PathBuilder.Make>, shift: number) => {
          let q = pt(ra + shift, -wa);
          bb.moveTo(q[0], q[1]);
          q = pt(rb + shift, -wb);
          bb.lineTo(q[0], q[1]);
          for (let k = 0; k < m; k++) {
            const u0 = -wb + (2 * wb * k) / m;
            const u1 = -wb + (2 * wb * (k + 1)) / m;
            q = pt(rb + tooth + shift, (u0 + u1) / 2);
            bb.lineTo(q[0], q[1]);
            q = pt(rb + shift, u1);
            bb.lineTo(q[0], q[1]);
          }
          q = pt(ra + shift, wa);
          bb.lineTo(q[0], q[1]);
          bb.close();
        };
        draw(shadow, 0.03);
        draw(bands[(p + j) % ncol], 0);
      }
      tiers.push({ shadow: shadow.build(), bands: bands.map((b) => b.build()) });
    }

    // two scalloped rosettes in the middle
    const rosette = (r0: number, tip: number, n: number) => {
      const b = Skia.PathBuilder.Make();
      for (let k = 0; k < n; k++) {
        const a0 = (k / n) * Math.PI * 2;
        const a1 = ((k + 0.5) / n) * Math.PI * 2;
        const a2 = ((k + 1) / n) * Math.PI * 2;
        if (k === 0) b.moveTo(Math.cos(a0) * r0, Math.sin(a0) * r0);
        b.lineTo(Math.cos(a1) * tip, Math.sin(a1) * tip);
        b.lineTo(Math.cos(a2) * r0, Math.sin(a2) * r0);
      }
      b.close();
      return b.build();
    };
    const rosettes = [rosette(0.4, 0.5, 20), rosette(0.31, 0.38, 16)];

    // cracks: 4 sets, each a few jagged polylines starting near the hit side
    let sd = 11;
    const rnd = () => {
      sd = (sd * 16807) % 2147483647;
      return sd / 2147483647;
    };
    const cracks: number[][][] = [];
    const starts = [
      [-0.5, -0.02],
      [0.5, 0.0],
      [0.0, 0.42],
      [-0.1, -0.3],
    ];
    for (let set = 0; set < 4; set++) {
      const list: number[][] = [];
      const [sx, sy] = starts[set];
      for (let c = 0; c < 3; c++) {
        const base = (set % 2 === 0 ? 0 : Math.PI) + (c - 1) * 0.85 + (rnd() - 0.5) * 0.5;
        const pts: number[] = [sx, sy];
        let x = sx;
        let y = sy;
        let aa = base;
        for (let k = 0; k < 6; k++) {
          aa += (rnd() - 0.5) * 1.1;
          const l = 0.09 + rnd() * 0.07;
          x += Math.cos(aa) * l;
          y += Math.sin(aa) * l;
          pts.push(x, y);
        }
        list.push(pts);
      }
      cracks.push(list);
    }
    return { star: star.build(), tiers, cracks, rosettes };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ncol]);

  // ---- derived drawing ----
  const rigT = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    return [{ translateX: a[27] }, { rotate: a[0] }];
  });
  const stringP = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const len = Math.max(0, a[28] + a[13]);
    const b = Skia.PathBuilder.Make();
    b.moveTo(0, 0);
    b.lineTo(0, len);
    if (a[23] === 0 && len > 4) b.addCircle(0, len + 3, 3);
    return b.build();
  });
  const starT = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const sq = a[6];
    const sx = Math.max(0.3, Math.cos(a[4])) * (1 + 0.13 * sq);
    const sy = 1 - 0.1 * sq;
    return [{ translateY: a[28] + a[13] }, { rotate: a[2] }, { translateY: a[29] }, { scaleX: sx }, { scaleY: sy }, { scale: a[29] }];
  });
  const starOp = useDerivedValue(() => {
    tick.value;
    return world.value[23];
  });
  const shadeOp = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    return Math.min(0.5, (1 - Math.max(0.3, Math.cos(a[4]))) * 0.9);
  });

  const crackP = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const dark = Skia.PathBuilder.Make();
    const light = Skia.PathBuilder.Make();
    for (let set = 0; set < 4; set++) {
      const g = a[19 + set];
      if (g <= 0) continue;
      const list = art.cracks[set];
      for (let c = 0; c < list.length; c++) {
        const pts = list[c];
        const n = pts.length / 2;
        const upto = g * (n - 1);
        dark.moveTo(pts[0], pts[1]);
        light.moveTo(pts[0] + 0.012, pts[1] + 0.014);
        for (let k = 1; k < n; k++) {
          if (k <= upto) {
            dark.lineTo(pts[k * 2], pts[k * 2 + 1]);
            light.lineTo(pts[k * 2] + 0.012, pts[k * 2 + 1] + 0.014);
          } else {
            const f = upto - (k - 1);
            if (f > 0) {
              const x = pts[k * 2 - 2] + (pts[k * 2] - pts[k * 2 - 2]) * f;
              const y = pts[k * 2 - 1] + (pts[k * 2 + 1] - pts[k * 2 - 1]) * f;
              dark.lineTo(x, y);
              light.lineTo(x + 0.012, y + 0.014);
            }
            break;
          }
        }
      }
    }
    return { d: dark.build(), l: light.build() };
  });
  const crackD = useDerivedValue(() => crackP.value.d);
  const crackL = useDerivedValue(() => crackP.value.l);

  // stick
  const stickT = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const t = a[11];
    const hs = a[12];
    let psi = 0;
    if (t > 0) {
      const w0 = -hs * 1.05;
      if (t < 0.07) {
        const u = t / 0.07;
        psi = w0 * (1 - Math.pow(1 - u, 2));
      } else if (t < 0.16) {
        const u = (t - 0.07) / 0.09;
        psi = w0 * (1 - u * u);
      } else {
        const u = Math.min(1, (t - 0.16) / 0.12);
        psi = hs * 0.14 * (1 - Math.pow(1 - u, 2));
      }
    }
    return [{ translateX: a[32] }, { translateY: a[33] }, { rotate: a[34] + psi }];
  });
  const stickOp = useDerivedValue(() => {
    tick.value;
    const t = world.value[11];
    if (t <= 0) return 0;
    return Math.min(1, t / 0.05) * (t < 0.3 ? 1 : Math.max(0, 1 - (t - 0.3) / 0.25));
  });
  const stickP = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const len = a[35] || 200;
    const b = Skia.PathBuilder.Make();
    b.moveTo(-34, -4.4);
    b.lineTo(len * 0.86, -8);
    b.quadTo(len + 9, 0, len * 0.86, 8);
    b.lineTo(-34, 4.4);
    b.quadTo(-41, 0, -34, -4.4);
    b.close();
    return b.build();
  });
  const stickLen = useDerivedValue(() => world.value[35] || 200);

  // impact flash
  const flashP = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const t = a[15];
    const b = Skia.PathBuilder.Make();
    if (t < 0.28 && a[8] > 0) {
      const k = t / 0.28;
      const r0 = 8 + k * 18;
      const r1 = 22 + k * 40;
      for (let n = 0; n < 9; n++) {
        const an = (n / 9) * Math.PI * 2 + 0.3;
        b.moveTo(a[17] + Math.cos(an) * r0, a[18] + Math.sin(an) * r0);
        b.lineTo(a[17] + Math.cos(an) * r1, a[18] + Math.sin(an) * r1);
      }
    }
    return b.build();
  });
  const flashOp = useDerivedValue(() => {
    tick.value;
    return Math.max(0, 1 - world.value[15] / 0.28);
  });
  const boomT = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const t = a[31];
    const k = Math.min(1, t / 0.45);
    return [{ translateX: a[36] }, { translateY: a[37] }, { scale: Math.max(0.01, a[9] >= 1 ? 20 + k * 140 : 0.01) }];
  });
  const boomOp = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    return a[9] >= 1 ? Math.max(0, 1 - a[31] / 0.45) : 0;
  });

  // flying paper bits: colour x face buckets
  const NBK = ncol * 2;
  const bitPaths = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const sc = a[30];
    const bs: (ReturnType<typeof Skia.PathBuilder.Make> | null)[] = new Array(NBK).fill(null);
    for (let i = 0; i < NBIT; i++) {
      const o = O_BIT + i * BS;
      const st = a[o + 11];
      if (st === 0) continue;
      const lay = a[o + 12];
      const f0 = Math.cos(a[o + 4]);
      const ff = f0 * (1 - lay) + (f0 >= 0 ? 0.95 : -0.95) * lay;
      const bi = ((a[o + 10] % ncol) * 2 + (ff >= 0 ? 0 : 1)) | 0;
      let b = bs[bi];
      if (!b) {
        b = Skia.PathBuilder.Make();
        bs[bi] = b;
      }
      const hw = (a[o + 8] / 2) * Math.max(0.1, Math.abs(ff)) * sc;
      const hh = (a[o + 9] / 2) * (1 - 0.6 * lay) * sc;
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
    const out: SkPath[] = new Array(NBK);
    for (let k = 0; k < NBK; k++) out[k] = bs[k] ? bs[k]!.build() : empty;
    return out;
  });

  // candy: bodies and wrapper ends by colour, plus shared gloss and twist lines
  const candy = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const sc = a[30];
    const bodies: (ReturnType<typeof Skia.PathBuilder.Make> | null)[] = new Array(ncol).fill(null);
    const ends: (ReturnType<typeof Skia.PathBuilder.Make> | null)[] = new Array(ncol).fill(null);
    const gloss = Skia.PathBuilder.Make();
    const twist = Skia.PathBuilder.Make();
    for (let i = 0; i < NCD; i++) {
      const o = O_CD + i * CDS;
      if (a[o + 8] === 0) continue;
      const c = (a[o + 7] % ncol) | 0;
      const r = a[o + 6] * sc;
      if (r < 0.3) continue;
      let bb = bodies[c];
      if (!bb) {
        bb = Skia.PathBuilder.Make();
        bodies[c] = bb;
      }
      let ee = ends[c];
      if (!ee) {
        ee = Skia.PathBuilder.Make();
        ends[c] = ee;
      }
      const x = a[o];
      const y = a[o + 1];
      const cs = Math.cos(a[o + 4]);
      const sn = Math.sin(a[o + 4]);
      bb.addCircle(x, y, r);
      for (let sgn = -1; sgn <= 1; sgn += 2) {
        const bx = x + cs * r * 0.85 * sgn;
        const by = y + sn * r * 0.85 * sgn;
        const tx = x + cs * r * 2.05 * sgn;
        const ty = y + sn * r * 2.05 * sgn;
        const w = r * 0.8;
        ee.moveTo(bx, by);
        ee.lineTo(tx - sn * w, ty + cs * w);
        ee.lineTo(tx + sn * w * 0.3, ty - cs * w * 0.3);
        ee.lineTo(tx + sn * w, ty - cs * w);
        ee.close();
        const jx = x + cs * r * 1.05 * sgn;
        const jy = y + sn * r * 1.05 * sgn;
        twist.moveTo(jx - sn * r * 0.4, jy + cs * r * 0.4);
        twist.lineTo(jx + sn * r * 0.4, jy - cs * r * 0.4);
      }
      gloss.addCircle(x - r * 0.35, y - r * 0.38, r * 0.27);
    }
    const out: SkPath[] = [];
    for (let c = 0; c < ncol; c++) out.push(bodies[c] ? bodies[c]!.build() : empty);
    for (let c = 0; c < ncol; c++) out.push(ends[c] ? ends[c]!.build() : empty);
    out.push(gloss.build(), twist.build());
    return out;
  });
  const candyGloss = useDerivedValue(() => candy.value[ncol * 2]);
  const candyTwist = useDerivedValue(() => candy.value[ncol * 2 + 1]);

  const medal = cols[0];

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {box.w > 0 ? (
        <Canvas style={StyleSheet.flatten([StyleSheet.absoluteFill])}>
          {showFloor ? (
            <Rect x={0} y={box.h - floorInset - 2} width={box.w} height={1.5}>
              <LinearGradient start={vec(0, 0)} end={vec(box.w, 0)} colors={["rgba(255,255,255,0)", "rgba(255,255,255,0.16)", "rgba(255,255,255,0)"]} />
            </Rect>
          ) : null}

          <Group transform={rigT}>
            <Path path={stringP} style="stroke" strokeWidth={2.6} strokeCap="round" color="#b99458" />
            <Path path={stringP} style="stroke" strokeWidth={0.9} strokeCap="round" color="rgba(255,236,190,0.7)" transform={[{ translateX: -0.5 }]} />
            <Group transform={starT} opacity={starOp}>
              <Path path={art.star} color="#3a2230" />
              <Path path={art.star} style="stroke" strokeWidth={0.04} strokeJoin="round" color="rgba(255,255,255,0.18)" />
              {art.tiers.map((t, ti) => (
                <Group key={ti}>
                  <Path path={t.shadow} color="rgba(0,0,0,0.3)" />
                  {t.bands.map((bp, c) => (
                    <Band key={c} path={bp} idx={c} colors={cols} off={off} />
                  ))}
                </Group>
              ))}
              <Band path={art.rosettes[0]} idx={0} colors={cols} off={off} />
              <Band path={art.rosettes[1]} idx={2} colors={cols} off={off} />
              <Group clip={art.star}>
                <Circle cx={0} cy={0} r={1.4}>
                  <RadialGradient c={vec(-0.35, -0.45)} r={1.5} colors={["rgba(255,255,255,0.3)", "rgba(255,255,255,0)", "rgba(0,0,0,0.34)"]} positions={[0, 0.45, 1]} />
                </Circle>
              </Group>
              <Circle cx={0} cy={0} r={0.25} color="#fff3d0" />
              <Circle cx={0} cy={0} r={0.2} color={medal} />
              <Circle cx={0} cy={0} r={0.2}>
                <RadialGradient c={vec(-0.07, -0.08)} r={0.3} colors={["rgba(255,255,255,0.7)", "rgba(255,255,255,0)"]} />
              </Circle>
              <Circle cx={0} cy={0} r={0.25} style="stroke" strokeWidth={0.03} color="rgba(120,70,20,0.55)" />
              <Circle cx={0} cy={-1.0} r={0.045} style="stroke" strokeWidth={0.025} color="#e8d29a" />
              <Group clip={art.star}>
                <Path path={crackD} style="stroke" strokeWidth={0.04} strokeCap="round" strokeJoin="round" color="rgba(30,14,8,0.92)" />
                <Path path={crackL} style="stroke" strokeWidth={0.016} strokeCap="round" strokeJoin="round" color="rgba(255,244,214,0.6)" />
              </Group>
              <Path path={art.star} color="#000000" opacity={shadeOp} />
            </Group>
          </Group>

          <Path path={flashP} style="stroke" strokeWidth={3} strokeCap="round" color="#fff4c2" opacity={flashOp} />

          <Group transform={boomT} opacity={boomOp}>
            <Circle cx={0} cy={0} r={1}>
              <RadialGradient c={vec(0, 0)} r={1} colors={["rgba(255,255,255,0.95)", "rgba(255,236,170,0.5)", "rgba(255,220,140,0)"]} positions={[0, 0.45, 1]} />
            </Circle>
          </Group>

          {Array.from({ length: NBK }, (_, k) => (
            <BitBucket key={k} src={bitPaths} k={k} colors={faces} off={off} />
          ))}
          {Array.from({ length: ncol }, (_, c) => (
            <CandyPath key={`b${c}`} src={candy} i={c} colors={cols} off={off} idx={c} k={0} />
          ))}
          {Array.from({ length: ncol }, (_, c) => (
            <CandyPath key={`e${c}`} src={candy} i={ncol + c} colors={cols} off={off} idx={c} k={1} />
          ))}
          <Path path={candyTwist} style="stroke" strokeWidth={1.1} strokeCap="round" color="rgba(255,255,255,0.6)" />
          <Path path={candyGloss} color="rgba(255,255,255,0.85)" />

          <Group transform={stickT} opacity={stickOp}>
            <Path path={stickP}>
              <LinearGradient start={vec(0, -8)} end={vec(0, 8)} colors={["#e7c58e", "#b98746", "#7a4f24"]} />
            </Path>
            <Rect x={-30} y={-4.6} width={5} height={9.2} color={cols[0]} />
            <Rect x={-21} y={-4.6} width={5} height={9.2} color={cols[1 % ncol]} />
            <Rect x={-12} y={-4.6} width={5} height={9.2} color={cols[2 % ncol]} />
            <StickTip len={stickLen} />
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}

const StickTip = memo(function StickTip({ len }: { len: SharedValue<number> }) {
  const c = useDerivedValue(() => vec(len.value * 0.9, -1.5));
  return <Circle c={c} r={1.6} color="rgba(255,255,255,0.4)" />;
});

const CandyPath = memo(function CandyPath({
  src,
  i,
  colors,
  off,
  idx,
  k,
}: {
  src: SharedValue<SkPath[]>;
  i: number;
  colors: string[];
  off: SharedValue<number>;
  idx: number;
  k: number;
}) {
  const p = useDerivedValue(() => src.value[i]);
  const col = useDerivedValue(() => {
    const c = colors[(idx + off.value) % colors.length];
    return c;
  });
  return <Path path={p} color={col} opacity={k === 1 ? 0.82 : 1} />;
});
