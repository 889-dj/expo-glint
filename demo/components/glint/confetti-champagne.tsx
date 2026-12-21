import { memo, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Circle, Group, LinearGradient, Oval, Path, RadialGradient, RoundedRect, Skia, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";

/**
 * ConfettiChampagne — pop a bottle of champagne. The neck of a dark green
 * bottle sits at the bottom of the screen with a gold foil, a cork and a wire
 * cage. Raise `trigger`: the bottle shudders, the cage twists, the cork bulges
 * and then shoots off, spinning, on a long arc with a short trail, while the
 * cage goes slack. A spray of foam bubbles and gold droplets (each with a
 * highlight) rains down, a head of foam swells over the lip and slides down
 * the neck in slow drips, and gold sparkles glint in the mist.
 *
 * Physics runs on the UI thread in one frame callback with preallocated pools.
 * Fills its parent and ignores touches; place it above your content.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type ConfettiChampagneProps = {
  /** Increase this number to pop the cork. */
  trigger: number;
  /** Foam, droplet and cork-trail accent colours: [foam, gold]. */
  colors?: string[];
  /** Where the lip of the bottle is, as fractions of the width/height. */
  origin?: { x: number; y: number };
  /** Scale of the bottle drawing. */
  size?: number;
  /** Bubbles per pop (max 120 alive at once). */
  count?: number;
  gravity?: number;
  /** Gap in px between the floor (where the spray lands) and the bottom edge. */
  floorInset?: number;
  style?: StyleProp<ViewStyle>;
};

const TP = 0.32; // seconds of shaking before the cork goes
const NBUB = 120;
const NSPK = 18;
const NPUFF = 7;
const O_TRAIL = 30;
const O_PUFF = 54;
const O_SPK = O_PUFF + NPUFF * 8;
const O_BUB = O_SPK + NSPK * 6;
const TOTAL = O_BUB + NBUB * 8;

function hwAt(dy: number) {
  "worklet";
  const t = Math.max(0, Math.min(1, (dy - 70) / 170));
  return 21 + 0.03 * Math.max(0, dy) + 62 * t * t * (3 - 2 * t);
}

function spawnBub(a: number[], x: number, y: number, ps: number, sc: number) {
  "worklet";
  const i = a[20] % NBUB;
  a[20] = (a[20] + 1) % NBUB;
  const o = O_BUB + i * 8;
  let ang = (Math.random() + Math.random() - 1) * 0.42;
  if (Math.random() < 0.12) ang *= 1.7;
  const sp = (260 + Math.pow(Math.random(), 1.6) * 1250) * ps;
  a[o] = x;
  a[o + 1] = y;
  a[o + 2] = Math.sin(ang) * sp;
  a[o + 3] = -Math.cos(ang) * sp;
  a[o + 4] = (1.8 + Math.pow(Math.random(), 2.2) * 6.2) * sc;
  a[o + 5] = Math.random() < 0.42 ? 1 : 0;
  a[o + 6] = 1;
  a[o + 7] = 0;
}

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgba(hex: string, a: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

const Puff = memo(function Puff({ i, world, tick }: { i: number; world: SharedValue<number[]>; tick: SharedValue<number> }) {
  const base = O_PUFF + i * 8;
  const tr = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const t = Math.min(1, a[base + 5] / (a[base + 6] || 1));
    const r = 1 + (a[base + 7] - 1) * (1 - Math.pow(1 - t, 2.2));
    return [{ translateX: a[base + 1] }, { translateY: a[base + 2] }, { scale: Math.max(0.01, a[base] ? r : 0.01) }];
  });
  const op = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    if (!a[base]) return 0;
    const t = Math.min(1, a[base + 5] / (a[base + 6] || 1));
    return Math.max(0, (1 - t) * Math.min(1, t * 10)) * 0.8;
  });
  return (
    <Group transform={tr} opacity={op}>
      <Circle cx={0} cy={0} r={1}>
        <RadialGradient c={vec(0, 0)} r={1} colors={["rgba(255,255,255,0.7)", "rgba(240,244,255,0.35)", "rgba(255,255,255,0)"]} positions={[0, 0.55, 1]} />
      </Circle>
    </Group>
  );
});

const Drip = memo(function Drip({ i, fx, world, tick }: { i: number; fx: number; world: SharedValue<number[]>; tick: SharedValue<number> }) {
  const geom = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const ct = a[0];
    const tp = ct - TP;
    if (a[1] < 2 || tp < 0.25 + i * 0.16) return { p: Skia.PathBuilder.Make().build(), x: 0, y: -999, r: 0.01, w: 0 };
    const t0 = tp - 0.25 - i * 0.16;
    const maxD = 120 + i * 38 + (i === 1 ? 30 : 0);
    const head = maxD * (1 - Math.exp(-t0 * (1.1 - i * 0.12)));
    const rt = Math.max(0, (tp - 3.4 - i * 0.25) / 1.8);
    const tail = Math.min(head, head * rt * rt * (3 - 2 * Math.min(1, rt)));
    const b = Skia.PathBuilder.Make();
    let hx = 0;
    let hy = 0;
    if (head - tail > 1) {
      const n = Math.max(2, Math.ceil((head - tail) / 9));
      for (let k = 0; k <= n; k++) {
        const dy = tail + ((head - tail) * k) / n;
        const x = fx * (hwAt(dy) - 6) + Math.sin(dy * 0.05 + i) * 1.2;
        const y = dy + 8;
        if (k === 0) b.moveTo(x, y);
        else b.lineTo(x, y);
        hx = x;
        hy = y;
      }
    }
    const w = 7.5 * (1 - rt * 0.5);
    return { p: b.build(), x: hx, y: head - tail > 1 ? hy : -999, r: head - tail > 1 ? w * 0.95 : 0.01, w };
  });
  const path = useDerivedValue(() => geom.value.p);
  const sw = useDerivedValue(() => Math.max(0.5, geom.value.w));
  const hc = useDerivedValue(() => vec(geom.value.x, geom.value.y));
  const hr = useDerivedValue(() => Math.max(0.01, geom.value.r));
  const hi = useDerivedValue(() => vec(geom.value.x - geom.value.r * 0.3, geom.value.y - geom.value.r * 0.3));
  const hir = useDerivedValue(() => Math.max(0.01, geom.value.r * 0.3));
  return (
    <>
      <Path path={path} style="stroke" strokeWidth={sw} strokeCap="round" strokeJoin="round" color="rgba(120,100,60,0.35)" transform={[{ translateX: 1.6 }, { translateY: 1 }]} />
      <Path path={path} style="stroke" strokeWidth={sw} strokeCap="round" strokeJoin="round" color="#fff8ea" />
      <Circle c={hc} r={hr} color="#fffaf0" />
      <Circle c={hi} r={hir} color="rgba(255,255,255,0.95)" />
    </>
  );
});

export function ConfettiChampagne({
  trigger,
  colors = ["#ffffff", "#f6cf72"],
  origin = { x: 0.5, y: 0.7 },
  size = 1.15,
  count = 64,
  gravity = 1500,
  floorInset = 0,
  style,
}: ConfettiChampagneProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const foamC = colors[0] ?? "#ffffff";
  const goldC = colors[1] ?? "#f6cf72";

  const world = useSharedValue<number[]>(new Array(TOTAL).fill(0));
  const tick = useSharedValue(0);
  const busy = useSharedValue(0);
  const placed = useSharedValue(0);
  const fire = useSharedValue(0);
  const lastFire = useSharedValue(0);
  const bw = useSharedValue(0);
  const bh = useSharedValue(0);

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

    const s = size;
    const cx = W * origin.x;
    const ly = H * origin.y;
    const fl = H - floorInset - 3;
    const ps = Math.max(0.6, Math.min(1.6, Math.min(W, H) / 560));

    world.modify((a) => {
      "worklet";
      a[25] = 0;
      if (doFire) {
        a[0] = 0;
        a[1] = 1;
        a[4] = 0;
        a[5] = 0;
        a[6] = 0;
        a[7] = 0;
        a[8] = 1;
        a[9] = 0;
        a[10] = 0;
        a[11] = 0;
        a[12] = 0;
        a[15] = 0;
        a[16] = 0;
        a[17] = 0;
        a[18] = 0;
        a[19] = 0;
        a[22] = 0;
      }
      const ph = a[1];
      // recoil spring, always
      a[13] += a[14] * dt;
      a[14] += (-220 * a[13] - 12 * a[14]) * dt;
      if (Math.abs(a[13]) > 0.05 || Math.abs(a[14]) > 0.5) a[25] = 1;
      a[26] = cx;
      a[27] = ly;
      let shake = 0;
      let lift = 0;
      if (ph >= 1) {
        a[0] += dt;
        a[25] = 1;
      }
      if (ph === 1) {
        const p = Math.min(1, a[0] / TP);
        shake = Math.sin(a[0] * 95) * 1.7 * p;
        lift = p * p * 7;
        const e = p * p * (3 - 2 * p);
        a[19] = e * Math.PI * 2.5;
        a[2] = cx + shake * s;
        a[3] = ly + a[13] - lift * s;
        a[4] = Math.sin(a[0] * 60) * 0.05 * p;
        if (a[0] >= TP) {
          // pop
          a[1] = 2;
          const rise = Math.max(160, ly * 0.62);
          a[6] = -Math.sqrt(2 * gravity * rise);
          a[5] = (Math.random() < 0.5 ? -1 : 1) * (70 + Math.random() * 130) * ps;
          a[7] = (Math.random() < 0.5 ? -1 : 1) * (10 + Math.random() * 6);
          for (let k = 0; k < 12; k++) {
            a[O_TRAIL + k * 2] = a[2];
            a[O_TRAIL + k * 2 + 1] = a[3];
          }
          a[23] = 0;
          a[14] = 260;
          a[12] = 16;
          a[18] = 7;
          for (let n = 0; n < NPUFF; n++) {
            const o = O_PUFF + n * 8;
            const ang = (Math.random() * 2 - 1) * 0.9;
            const sp = 30 + Math.random() * 120;
            a[o] = 1;
            a[o + 1] = cx + (Math.random() - 0.5) * 16 * s;
            a[o + 2] = ly - 10 * s;
            a[o + 3] = Math.sin(ang) * sp;
            a[o + 4] = -Math.cos(ang) * sp - 20;
            a[o + 5] = -Math.random() * 0.05;
            a[o + 6] = 0.7 + Math.random() * 0.6;
            a[o + 7] = (30 + Math.random() * 34) * s;
          }
          for (let n = 0; n < count; n++) spawnBub(a, cx + (Math.random() - 0.5) * 14 * s, ly - 10 * s, ps, s * 0.95);
          for (let n = 0; n < 9; n++) {
            const o = O_SPK + ((a[21] | 0) % NSPK) * 6;
            a[21] += 1;
            a[o] = cx + (Math.random() - 0.5) * 260 * ps;
            a[o + 1] = ly - 40 - Math.random() * 300 * ps;
            a[o + 2] = -Math.random() * 0.15;
            a[o + 3] = 0.5 + Math.random() * 0.5;
            a[o + 4] = (6 + Math.random() * 8) * s;
            a[o + 5] = 1;
          }
        }
      }
      if (ph === 2) {
        const tp = a[0] - TP;
        // cork
        if (a[8] > 0) {
          if (a[9] === 0) {
            a[6] += gravity * dt;
            a[2] += a[5] * dt;
            a[3] += a[6] * dt;
            a[4] += a[7] * dt;
            if (a[3] > fl - 7 * s && a[6] > 0) {
              a[3] = fl - 7 * s;
              a[6] = -a[6] * 0.38;
              a[5] *= 0.7;
              a[7] *= 0.55;
              a[10] += 1;
              if (a[10] >= 4 || Math.abs(a[6]) < 90) {
                a[9] = 0.0001;
                a[6] = 0;
              }
            }
          } else {
            a[9] += dt;
            a[5] *= 0.9;
            a[2] += a[5] * dt;
            a[7] *= 0.85;
            a[4] += a[7] * dt;
            if (a[9] > 1.6) a[8] = Math.max(0, 1 - (a[9] - 1.6) / 1.2);
          }
          a[25] = 1;
          // trail
          for (let k = 11; k > 0; k--) {
            a[O_TRAIL + k * 2] = a[O_TRAIL + k * 2 - 2];
            a[O_TRAIL + k * 2 + 1] = a[O_TRAIL + k * 2 - 1];
          }
          a[O_TRAIL] = a[2];
          a[O_TRAIL + 1] = a[3];
          const spd = a[9] === 0 ? Math.sqrt(a[5] * a[5] + a[6] * a[6]) : 0;
          a[23] += (Math.min(1, spd / 600) - a[23]) * Math.min(1, dt * 12);
        }
        // foam head + cage springs
        const target = tp < 3.3 ? 1 : 0;
        a[11] += a[12] * dt;
        a[12] += (-110 * (a[11] - target) - 11 * a[12]) * dt;
        if (a[11] < 0) {
          a[11] = 0;
          a[12] = 0;
        }
        a[17] += a[18] * dt;
        a[18] += (-140 * (a[17] - 1) - 9 * a[18]) * dt;
        // continuing spray + sparkles
        a[15] += 85 * Math.exp(-tp / 0.45) * dt;
        while (a[15] >= 1) {
          a[15] -= 1;
          spawnBub(a, cx + (Math.random() - 0.5) * 14 * s, ly - 10 * s, ps, s * 0.95);
        }
        a[16] += 13 * Math.exp(-tp / 1.0) * dt;
        while (a[16] >= 1) {
          a[16] -= 1;
          const o = O_SPK + ((a[21] | 0) % NSPK) * 6;
          a[21] += 1;
          a[o] = cx + (Math.random() - 0.5) * 300 * ps;
          a[o + 1] = ly - 30 - Math.random() * 320 * ps;
          a[o + 2] = 0;
          a[o + 3] = 0.45 + Math.random() * 0.5;
          a[o + 4] = (5 + Math.random() * 9) * s;
          a[o + 5] = 1;
        }
        if (tp > 5.5 && a[8] <= 0) a[1] = 3;
        if (tp < 6) a[25] = 1;
      }

      // puffs
      const pd = Math.exp(-dt * 2.6);
      for (let n = 0; n < NPUFF; n++) {
        const o = O_PUFF + n * 8;
        if (!a[o]) continue;
        a[o + 5] += dt;
        if (a[o + 5] >= a[o + 6]) {
          a[o] = 0;
          continue;
        }
        a[25] = 1;
        a[o + 3] *= pd;
        a[o + 4] = a[o + 4] * pd - 25 * dt;
        a[o + 1] += a[o + 3] * dt;
        a[o + 2] += a[o + 4] * dt;
      }
      // sparkles
      for (let n = 0; n < NSPK; n++) {
        const o = O_SPK + n * 6;
        if (!a[o + 5]) continue;
        a[o + 2] += dt;
        if (a[o + 2] >= a[o + 3]) {
          a[o + 5] = 0;
          continue;
        }
        a[25] = 1;
        a[o + 1] -= 14 * dt;
      }
      // bubbles
      const dr = Math.exp(-dt * 0.45);
      for (let n = 0; n < NBUB; n++) {
        const o = O_BUB + n * 8;
        const st = a[o + 6];
        if (st === 0) continue;
        a[25] = 1;
        if (st === 1) {
          a[o + 2] *= dr;
          a[o + 3] = a[o + 3] * dr + gravity * dt;
          a[o] += a[o + 2] * dt;
          a[o + 1] += a[o + 3] * dt;
          const y = a[o + 1];
          if (y >= fl) {
            a[o + 1] = fl;
            a[o + 6] = 2;
          } else if (y > ly - 2 && a[o + 3] > 0 && Math.abs(a[o] - cx) < hwAt((y - ly) / s) * s) {
            a[o + 6] = 2;
          }
        } else {
          a[o + 7] += dt;
          if (a[o + 7] > 0.32) a[o + 6] = 0;
        }
      }
      return a;
    }, false);
    busy.value = world.value[25] > 0 ? 1 : 0;
    tick.value += 1;
  });

  // ---- static bottle geometry ----
  const geo = useMemo(() => {
    const s = size;
    const ly = box.h * origin.y;
    const bottom = (box.h - ly) / s + 30;
    const glass = Skia.PathBuilder.Make();
    const rimL = Skia.PathBuilder.Make();
    const rimR = Skia.PathBuilder.Make();
    const foil = Skia.PathBuilder.Make();
    const crink = Skia.PathBuilder.Make();
    const FOIL = 68;
    glass.moveTo(-hwAt(8), 8);
    for (let dy = 8; dy <= 260; dy += 10) glass.lineTo(-hwAt(dy), dy);
    glass.lineTo(-hwAt(260), bottom);
    glass.lineTo(hwAt(260), bottom);
    for (let dy = 260; dy >= 8; dy -= 10) glass.lineTo(hwAt(dy), dy);
    glass.close();
    for (let dy = 24; dy <= 250; dy += 10) {
      if (dy === 24) rimL.moveTo(-hwAt(dy) + 8 + dy * 0.02, dy);
      else rimL.lineTo(-hwAt(dy) + 8 + dy * 0.02, dy);
    }
    for (let dy = 30; dy <= 250; dy += 10) {
      if (dy === 30) rimR.moveTo(hwAt(dy) - 6, dy);
      else rimR.lineTo(hwAt(dy) - 6, dy);
    }
    rimL.lineTo(-hwAt(260) + 14, bottom);
    foil.moveTo(-hwAt(6), 6);
    for (let dy = 6; dy <= FOIL; dy += 8) foil.lineTo(-hwAt(dy), dy);
    // scalloped lower edge
    const hwF = hwAt(FOIL);
    const nb = 6;
    for (let k = 0; k < nb; k++) {
      const x0 = -hwF + (2 * hwF * k) / nb;
      const x1 = -hwF + (2 * hwF * (k + 1)) / nb;
      foil.quadTo((x0 + x1) / 2, FOIL + 11, x1, FOIL);
    }
    for (let dy = FOIL; dy >= 6; dy -= 8) foil.lineTo(hwAt(dy), dy);
    foil.close();
    for (let k = -4; k <= 4; k++) {
      const x = k * 4.6;
      crink.moveTo(x * 0.9, 12);
      crink.quadTo(x * 1.05 + (k % 2) * 2, 36, x * 1.18, FOIL + 4);
    }
    return { glass: glass.build(), rimL: rimL.build(), rimR: rimR.build(), foil: foil.build(), crink: crink.build(), bottom };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box.h, origin.y, size]);

  const blobs = useMemo(() => {
    const out: { x: number; y: number; r: number; ph: number }[] = [];
    let sd = 7;
    const rnd = () => {
      sd = (sd * 16807) % 2147483647;
      return sd / 2147483647;
    };
    for (let k = 0; k < 13; k++) {
      const x = (k / 12) * 38 - 19 + (rnd() - 0.5) * 5;
      const edge = Math.abs(x) / 19;
      out.push({ x, y: -6 - (1 - edge * edge) * 14 - rnd() * 6 + edge * 10, r: 8 + rnd() * 7 - edge * 2, ph: rnd() * 6.28 });
    }
    return out;
  }, []);

  const bottleT = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const sh = a[1] === 1 ? Math.sin(a[0] * 95) * 1.7 * Math.min(1, a[0] / TP) : 0;
    return [{ translateX: a[26] + sh * size }, { translateY: a[27] + a[13] }, { scale: size }];
  });

  const corkT = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    if (a[1] === 0) return [{ translateX: a[26] }, { translateY: a[27] }, { rotate: 0 }, { scale: size }];
    return [{ translateX: a[2] }, { translateY: a[3] }, { rotate: a[4] }, { scale: size }];
  });
  const corkOp = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    return a[1] === 0 ? 1 : a[8];
  });

  const trail = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const b = Skia.PathBuilder.Make();
    if (a[1] !== 2 || a[23] < 0.08) return b.build();
    const n = 12;
    const L: number[] = [];
    const R: number[] = [];
    for (let k = 0; k < n; k++) {
      const x = a[O_TRAIL + k * 2];
      const y = a[O_TRAIL + k * 2 + 1];
      const nx = k < n - 1 ? a[O_TRAIL + k * 2 + 2] : x;
      const ny = k < n - 1 ? a[O_TRAIL + k * 2 + 3] : y;
      let dx = x - nx;
      let dy = y - ny;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      dx /= d;
      dy /= d;
      const w = 5.5 * size * (1 - k / n) * a[23];
      L.push(x - dy * w, y + dx * w);
      R.push(x + dy * w, y - dx * w);
    }
    b.moveTo(L[0], L[1]);
    for (let k = 1; k < n; k++) b.lineTo(L[k * 2], L[k * 2 + 1]);
    for (let k = n - 1; k >= 0; k--) b.lineTo(R[k * 2], R[k * 2 + 1]);
    b.close();
    return b.build();
  });

  const cage = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const L = Math.max(0, Math.min(1.25, a[17]));
    const apex = -44 + 38 * L;
    const bulge = -27 * (1 - 0.8 * Math.min(1, L));
    const bulge2 = -19 * (1 - 0.8 * Math.min(1, L));
    const b = Skia.PathBuilder.Make();
    b.moveTo(-23, 5);
    b.cubicTo(-26, bulge, -9, apex - 5, 0, apex);
    b.cubicTo(9, apex - 5, 26, bulge, 23, 5);
    b.moveTo(-14, 9);
    b.cubicTo(-18, bulge2, -4, apex + 5, 0, apex + 2);
    b.cubicTo(4, apex + 5, 18, bulge2, 14, 9);
    b.moveTo(-23, 7);
    b.quadTo(0, 14, 23, 7);
    return b.build();
  });
  const twist = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    return [{ translateX: 0 }, { translateY: 17 }, { rotate: a[19] }];
  });

  const foam = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const g = a[1] >= 2 ? Math.max(0, a[11]) : 0;
    const t = a[0];
    const body = Skia.PathBuilder.Make();
    const hi = Skia.PathBuilder.Make();
    if (g > 0.01) {
      for (let k = 0; k < blobs.length; k++) {
        const bl = blobs[k];
        const r = bl.r * 1.3 * g * (1 + 0.07 * Math.sin(t * 6 + bl.ph));
        const y = bl.y * (0.4 + 0.6 * g) + 4;
        body.addCircle(bl.x * (0.6 + 0.4 * g), y, r);
        hi.addCircle(bl.x * (0.6 + 0.4 * g) - r * 0.32, y - r * 0.34, r * 0.26);
      }
    }
    return { body: body.build(), hi: hi.build() };
  });
  const foamBody = useDerivedValue(() => foam.value.body);
  const foamHi = useDerivedValue(() => foam.value.hi);

  const bub = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const bwh = Skia.PathBuilder.Make();
    const bg = Skia.PathBuilder.Make();
    const rim = Skia.PathBuilder.Make();
    const hi = Skia.PathBuilder.Make();
    const st = Skia.PathBuilder.Make();
    for (let n = 0; n < NBUB; n++) {
      const o = O_BUB + n * 8;
      const state = a[o + 6];
      if (state === 0) continue;
      let r = a[o + 4];
      let x = a[o];
      let y = a[o + 1];
      if (state === 2) {
        const k = Math.min(1, a[o + 7] / 0.32);
        r *= 1 - k * k;
        if (r < 0.2) continue;
      } else {
        const vx = a[o + 2];
        const vy = a[o + 3];
        const sp = Math.sqrt(vx * vx + vy * vy);
        if (sp > 650 && r < 3.2) {
          const l = Math.min(16, sp * 0.012);
          st.moveTo(x, y);
          st.lineTo(x - (vx / sp) * l, y - (vy / sp) * l);
        }
      }
      (a[o + 5] === 1 ? bg : bwh).addCircle(x, y, r);
      rim.addCircle(x, y, r);
      if (r > 2.2) hi.addCircle(x - r * 0.35, y - r * 0.38, r * 0.26);
    }
    return { w: bwh.build(), g: bg.build(), rim: rim.build(), hi: hi.build(), st: st.build() };
  });
  const bubW = useDerivedValue(() => bub.value.w);
  const bubG = useDerivedValue(() => bub.value.g);
  const bubRim = useDerivedValue(() => bub.value.rim);
  const bubHi = useDerivedValue(() => bub.value.hi);
  const bubSt = useDerivedValue(() => bub.value.st);

  const spk = useDerivedValue(() => {
    tick.value;
    const a = world.value;
    const star = Skia.PathBuilder.Make();
    const core = Skia.PathBuilder.Make();
    for (let n = 0; n < NSPK; n++) {
      const o = O_SPK + n * 6;
      if (!a[o + 5]) continue;
      const k = Math.min(1, a[o + 2] / a[o + 3]);
      const r = a[o + 4] * Math.sin(Math.PI * k);
      if (r < 0.3) continue;
      const x = a[o];
      const y = a[o + 1];
      const q = r * 0.17;
      star.moveTo(x, y - r);
      star.lineTo(x + q, y - q);
      star.lineTo(x + r, y);
      star.lineTo(x + q, y + q);
      star.lineTo(x, y + r);
      star.lineTo(x - q, y + q);
      star.lineTo(x - r, y);
      star.lineTo(x - q, y - q);
      star.close();
      core.addCircle(x, y, r * 0.2);
    }
    return { star: star.build(), core: core.build() };
  });
  const spkStar = useDerivedValue(() => spk.value.star);
  const spkCore = useDerivedValue(() => spk.value.core);

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {box.w > 0 ? (
        <Canvas style={StyleSheet.flatten([StyleSheet.absoluteFill])}>
          <Group transform={bottleT}>
            <Path path={geo.glass}>
              <LinearGradient start={vec(-90, 0)} end={vec(90, 0)} colors={["#06130c", "#1f5236", "#0d2a1b", "#04100a"]} positions={[0, 0.3, 0.72, 1]} />
            </Path>
            <Path path={geo.rimL} style="stroke" strokeWidth={3.2} strokeCap="round" color="rgba(220,255,235,0.2)" />
            <Path path={geo.rimR} style="stroke" strokeWidth={2} strokeCap="round" color="rgba(160,230,190,0.12)" />
            <Path path={geo.foil}>
              <LinearGradient start={vec(-24, 0)} end={vec(24, 0)} colors={["#8a5a14", "#f3d27c", "#c8952e", "#6e4610"]} positions={[0, 0.32, 0.68, 1]} />
            </Path>
            <Path path={geo.crink} style="stroke" strokeWidth={0.9} color="rgba(255,244,200,0.32)" />
            <Path path={geo.foil} style="stroke" strokeWidth={0.8} color="rgba(70,40,5,0.45)" />
          </Group>

          <Path path={trail} color={rgba(foamC, 0.38)} />

          <Group transform={corkT} opacity={corkOp}>
            <RoundedRect x={-12} y={-30} width={24} height={36} r={3} color="#c79a5e">
              <LinearGradient start={vec(-12, 0)} end={vec(12, 0)} colors={["#9a6e3a", "#e4c088", "#b98a4e"]} />
            </RoundedRect>
            <RoundedRect x={-16} y={-38} width={32} height={12} r={5}>
              <LinearGradient start={vec(-16, 0)} end={vec(16, 0)} colors={["#9c6b1a", "#f6d98a", "#c8952e"]} />
            </RoundedRect>
            <Oval x={-14} y={-40} width={28} height={7} color="#f8e3a0" />
            <Oval x={-14} y={-40} width={28} height={7} style="stroke" strokeWidth={0.8} color="rgba(110,70,10,0.6)" />
            <Circle cx={-4} cy={-14} r={1.2} color="rgba(90,55,20,0.55)" />
            <Circle cx={5} cy={-6} r={1.4} color="rgba(90,55,20,0.5)" />
            <Circle cx={2} cy={-21} r={1} color="rgba(90,55,20,0.5)" />
          </Group>

          <Group transform={bottleT}>
            <RoundedRect x={-26} y={-2} width={52} height={13} r={5}>
              <LinearGradient start={vec(-26, 0)} end={vec(26, 0)} colors={["#7e5110", "#f4d584", "#c8952e", "#6a4210"]} positions={[0, 0.3, 0.7, 1]} />
            </RoundedRect>
            <RoundedRect x={-23} y={0} width={30} height={2.5} r={1.2} color="rgba(255,250,220,0.55)" />
            <Path path={cage} style="stroke" strokeWidth={1.7} strokeCap="round" strokeJoin="round" color="#e9e4d2" />
            <Path path={cage} style="stroke" strokeWidth={0.6} strokeCap="round" strokeJoin="round" color="rgba(80,70,40,0.5)" transform={[{ translateY: 1 }]} />
            <Group transform={twist}>
              <Oval x={-7} y={-3.2} width={14} height={6.4} style="stroke" strokeWidth={1.6} color="#e9e4d2" />
            </Group>
            <Path path={foamBody} color="rgba(150,130,90,0.5)" transform={[{ translateY: 2.5 }]} />
            <Path path={foamBody} color="#fff9ec" />
            <Path path={foamBody} style="stroke" strokeWidth={0.8} color="rgba(190,170,130,0.5)" />
            <Path path={foamHi} color="rgba(255,255,255,0.95)" />
            <Drip i={0} fx={-0.72} world={world} tick={tick} />
            <Drip i={1} fx={0.12} world={world} tick={tick} />
            <Drip i={2} fx={0.74} world={world} tick={tick} />
          </Group>

          {Array.from({ length: NPUFF }, (_, i) => (
            <Puff key={i} i={i} world={world} tick={tick} />
          ))}

          <Path path={bubSt} style="stroke" strokeWidth={1.8} strokeCap="round" color={rgba(goldC, 0.4)} />
          <Path path={bubW} color={rgba(foamC, 0.2)} />
          <Path path={bubG} color={rgba(goldC, 0.5)} />
          <Path path={bubRim} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.65)" />
          <Path path={bubHi} color="rgba(255,255,255,0.95)" />

          <Path path={spkStar} color={goldC} />
          <Path path={spkCore} color="#ffffff" />
        </Canvas>
      ) : null}
    </View>
  );
}
