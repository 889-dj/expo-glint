import { useCallback, useMemo, useRef, type ComponentRef, type ReactNode } from "react";
import { StyleSheet, Text, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Oval,
  Path,
  Points,
  RadialGradient,
  Rect,
  RoundedRect,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import { runOnJS, useDerivedValue, useFrameCallback, useSharedValue, type SharedValue } from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * MatchStrike — a box of matches with a rough striker strip. Grab the match
 * and drag its head across the strip: a slow or short stroke only scratches a
 * few sparks and a warm glow into the head; a quick, long one catches. The head
 * sparks, flares white, and settles to a flickering flame (teardrop tongues, a
 * blue root, warm glow) with smoke wisps and embers drifting up. Then the match
 * burns down: the flame travels down the stick while the burnt wood above it
 * darkens, shortens and curls. Left alone it gutters out in a trail of smoke, the
 * burnt match drops, and a fresh one comes up from the box.
 *
 * Give it `children` and they sit in the dark, revealed by the light of the
 * flame (a card, a message, a drawing).
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type MatchStrikeProps = {
  /** Called when the match catches. */
  onIgnite?: () => void;
  /** Called when the flame has burnt the match out. */
  onBurnOut?: () => void;
  /** How long the match takes to burn down, in seconds. */
  burnSeconds?: number;
  /** Bring up a new match by itself after one burns out. Otherwise tap the box. */
  autoReset?: boolean;
  /** Haptic feedback when the match catches. */
  haptics?: boolean;
  /** Content revealed in the firelight, behind the match. */
  children?: ReactNode;
  /** Width of the component in px (it is 1.3x as tall). */
  size?: number;
  style?: StyleProp<ViewStyle>;
};

type Inp = { fx: number; fy: number; held: number; grip: number };
type Sim = {
  c: number;
  tx: number;
  ty: number;
  ang: number;
  curl: number;
  fresh: number;
  lit: number;
  out: number;
  outT: number;
  b: number;
  flare: number;
  heat: number;
  goodLen: number;
  inStrip: number;
  phx: number;
  phy: number;
  pfx: number;
  pfy: number;
  fvx: number;
  fvy: number;
  wasHeld: number;
  fall: number;
  sparkAcc: number;
  smokeAcc: number;
  emberAcc: number;
};
type Parts = { sp: number[]; sm: number[]; em: number[] };
type Geom = {
  tx: number;
  ty: number;
  dx: number;
  dy: number;
  wx: number;
  wy: number;
  pts: number[];
  hx: number;
  hy: number;
  b: number;
  lit: number;
  out: number;
  heat: number;
  flare: number;
  fbx: number;
  fby: number;
  fw: number;
  fh: number;
  skew: number;
  vis: number;
  fl1: number;
  fl2: number;
  fl3: number;
  gcx: number;
  gcy: number;
  glow: number;
  eg: number;
  fresh: number;
  fall: number;
};

const N_SPARK = 40;
const N_SMOKE = 30;
const N_EMBER = 14;
const CURL_PTS = 12;

type TouchBits = { pageX?: number; pageY?: number; clientX?: number; clientY?: number };
function pt(e: GestureResponderEvent) {
  const n = e.nativeEvent as unknown as TouchBits & { touches?: TouchBits[]; changedTouches?: TouchBits[] };
  const t = n.touches?.[0] ?? n.changedTouches?.[0];
  return { x: n.pageX ?? t?.pageX ?? t?.clientX ?? n.clientX ?? 0, y: n.pageY ?? t?.pageY ?? t?.clientY ?? n.clientY ?? 0 };
}

export function MatchStrike({
  onIgnite,
  onBurnOut,
  burnSeconds = 9,
  autoReset = true,
  haptics = true,
  children,
  size = 280,
  style,
}: MatchStrikeProps) {
  const buzz = useHaptics(haptics);
  const W = Math.max(160, size);
  const H = W * 1.3;
  const u = W / 280;
  const PAD = W * 0.5;
  const L = H * 0.34;
  const hr = 4.6 * u;
  const bx = W * 0.08;
  const bw = W * 0.84;
  const by = H * 0.74;
  const bh = H * 0.2;
  const sx0 = bx + bw * 0.05;
  const sx1 = bx + bw * 0.95;
  const sy0 = by + bh * 0.5;
  const sy1 = by + bh * 0.95;
  const restX = W * 0.5;
  const restY = H * 0.64;
  const restA = -Math.PI / 2 + 0.16;
  const vMin = W * 1.4;
  const lMin = W * 0.25;

  const onIgniteRef = useRef(onIgnite);
  onIgniteRef.current = onIgnite;
  const onOutRef = useRef(onBurnOut);
  onOutRef.current = onBurnOut;
  const fireIgnite = useCallback(() => onIgniteRef.current?.(), []);
  const fireOut = useCallback(() => onOutRef.current?.(), []);

  const inp = useSharedValue<Inp>({ fx: 0, fy: 0, held: 0, grip: L * 0.42 });
  const want = useSharedValue(0);
  const S = useSharedValue<Sim>({
    c: 0,
    tx: restX,
    ty: restY,
    ang: restA,
    curl: 1,
    fresh: 0,
    lit: 0,
    out: 0,
    outT: 0,
    b: 0,
    flare: 0,
    heat: 0,
    goodLen: 0,
    inStrip: 0,
    phx: 0,
    phy: 0,
    pfx: 0,
    pfy: 0,
    fvx: 0,
    fvy: 0,
    wasHeld: 0,
    fall: 0,
    sparkAcc: 0,
    smokeAcc: 0,
    emberAcc: 0,
  });
  const parts = useSharedValue<Parts>({
    sp: new Array(N_SPARK * 6).fill(0),
    sm: new Array(N_SMOKE * 7).fill(0),
    em: new Array(N_EMBER * 5).fill(0),
  });
  const geom = useSharedValue<Geom>({
    tx: restX,
    ty: restY,
    dx: 0,
    dy: -1,
    wx: restX,
    wy: restY,
    pts: [],
    hx: restX,
    hy: restY - L,
    b: 0,
    lit: 0,
    out: 0,
    heat: 0,
    flare: 0,
    fbx: 0,
    fby: 0,
    fw: 1,
    fh: 1,
    skew: 0,
    vis: 0,
    fl1: 1,
    fl2: 1,
    fl3: 1,
    gcx: restX,
    gcy: restY - L,
    glow: 0,
    eg: 0,
    fresh: 0,
    fall: 0,
  });

  useFrameCallback((fi) => {
    "worklet";
    const dt = Math.min(0.05, Math.max(0.001, (fi.timeSincePreviousFrame ?? 16) / 1000));
    const I = inp.value;
    const s: Sim = { ...S.value };
    const P = parts.value;
    const sp = P.sp.slice();
    const sm = P.sm.slice();
    const em = P.em.slice();
    s.c += dt;
    const c = s.c;

    // ---- spawners ----
    const spawnSpark = (x: number, y: number, vx: number, vy: number, life: number) => {
      for (let i = 0; i < N_SPARK; i++) {
        const o = i * 6;
        if (sp[o + 4] <= 0) {
          sp[o] = x;
          sp[o + 1] = y;
          sp[o + 2] = vx;
          sp[o + 3] = vy;
          sp[o + 4] = life;
          sp[o + 5] = life;
          return;
        }
      }
    };
    const spawnSmoke = (x: number, y: number, r0: number, life: number, vy: number) => {
      for (let i = 0; i < N_SMOKE; i++) {
        const o = i * 7;
        if (sm[o + 5] <= 0) {
          sm[o] = x;
          sm[o + 1] = y;
          sm[o + 2] = (Math.random() - 0.5) * 10 * u;
          sm[o + 3] = vy;
          sm[o + 4] = 0;
          sm[o + 5] = life;
          sm[o + 6] = r0 + Math.random() * 20;
          return;
        }
      }
    };
    const spawnEmber = (x: number, y: number) => {
      for (let i = 0; i < N_EMBER; i++) {
        const o = i * 5;
        if (em[o + 4] <= 0) {
          em[o] = x;
          em[o + 1] = y;
          em[o + 2] = (Math.random() - 0.5) * 30 * u;
          em[o + 3] = -(30 + Math.random() * 50) * u;
          em[o + 4] = 1 + Math.random() * 1.6;
          return;
        }
      }
    };

    // ---- fresh match / falling ----
    if (s.fresh < 1) s.fresh = Math.min(1, s.fresh + dt * 1.8);
    const wantNew = want.value > 0.5;
    if (s.out > 0.5 && ((autoReset && s.outT > 2.8) || wantNew || s.fall > 0)) {
      s.fall += dt * 1.5;
      if (s.fall >= 1) {
        s.tx = restX;
        s.ty = restY;
        s.ang = restA;
        s.curl = Math.random() < 0.5 ? -1 : 1;
        s.fresh = 0;
        s.lit = 0;
        s.out = 0;
        s.outT = 0;
        s.b = 0;
        s.flare = 0;
        s.heat = 0;
        s.goodLen = 0;
        s.inStrip = 0;
        s.fall = 0;
        s.wasHeld = 0;
        want.value = 0;
      }
    }

    // ---- pose: held by the finger, or standing at rest ----
    const held = I.held > 0.5 && s.out < 0.5 && s.fresh > 0.6;
    if (held) {
      if (s.wasHeld < 0.5) {
        s.pfx = I.fx;
        s.pfy = I.fy;
        s.fvx = 0;
        s.fvy = 0;
        s.wasHeld = 1;
      }
      const k = Math.min(1, dt * 12);
      s.fvx += ((I.fx - s.pfx) / dt - s.fvx) * k;
      s.fvy += ((I.fy - s.pfy) / dt - s.fvy) * k;
      s.pfx = I.fx;
      s.pfy = I.fy;
      const speed = Math.hypot(s.fvx, s.fvy);
      let target = s.ang;
      if (s.lit > 0.5) {
        target = Math.atan2(-1, Math.max(-0.6, Math.min(0.6, s.fvx / 1800)));
      } else if (speed > 120) {
        target = Math.atan2((s.fvy / speed) * 0.8 + 0.55, (s.fvx / speed) * 0.8);
      }
      let d = target - s.ang;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      s.ang += d * (1 - Math.exp(-10 * dt));
      s.tx = I.fx - Math.cos(s.ang) * (L - I.grip);
      s.ty = I.fy - Math.sin(s.ang) * (L - I.grip);
    } else {
      s.wasHeld = 0;
      s.fvx *= Math.exp(-dt * 6);
      s.fvy *= Math.exp(-dt * 6);
      if (s.out < 0.5) {
        const k = 1 - Math.exp(-dt * 7);
        const bob = s.lit > 0.5 ? 0 : Math.sin(c * 1.7) * 1.6 * u;
        s.tx += (restX - s.tx) * k;
        s.ty += (restY + bob - s.ty) * k;
        let d = restA - s.ang;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        s.ang += d * k;
      }
    }

    const ca = Math.cos(s.ang);
    const sa = Math.sin(s.ang);
    // head centre while the head is intact
    const hcx = s.tx + ca * (L - hr * 0.4);
    const hcy = s.ty + sa * (L - hr * 0.4);

    // ---- striking ----
    if (held && s.lit < 0.5) {
      const inStrip = hcx >= sx0 - 4 && hcx <= sx1 + 4 && hcy >= sy0 - 12 && hcy <= sy1 + 8;
      if (inStrip) {
        if (s.inStrip > 0.5) {
          const step = Math.abs(hcx - s.phx);
          const spd = Math.min(step / dt, Math.abs(s.fvx) * 1.15);
          if (spd > vMin) s.goodLen += step;
          else s.goodLen = Math.max(0, s.goodLen - step * 0.5);
          s.sparkAcc += step * (spd > vMin ? 0.2 : 0.06);
          s.heat = Math.max(s.heat, Math.min(1, s.goodLen / lMin));
          const mvx = s.fvx;
          const mvy = s.fvy;
          const ms = Math.max(1, Math.hypot(mvx, mvy));
          let n = Math.min(5, Math.floor(s.sparkAcc));
          s.sparkAcc -= n;
          while (n-- > 0) {
            const sp0 = (60 + Math.random() * 240) * u * (spd > vMin ? 1.3 : 0.7);
            const jitter = (Math.random() - 0.5) * 1.3;
            const cj = Math.cos(jitter);
            const sj = Math.sin(jitter);
            const rx = (-mvx / ms) * cj + (mvy / ms) * sj;
            const ry = (-mvy / ms) * cj - (mvx / ms) * sj;
            spawnSpark(hcx, hcy, rx * sp0, ry * sp0 - (40 + Math.random() * 140) * u, 0.22 + Math.random() * (spd > vMin ? 0.4 : 0.22));
          }
          if (s.goodLen >= lMin) {
            s.lit = 1;
            s.b = 0;
            s.flare = 1;
            s.heat = 1;
            for (let i = 0; i < 20; i++) {
              const a = Math.random() * Math.PI * 2;
              const v = (50 + Math.random() * 260) * u;
              spawnSpark(hcx, hcy, Math.cos(a) * v, Math.sin(a) * v - 90 * u, 0.25 + Math.random() * 0.45);
            }
            for (let i = 0; i < 5; i++) spawnSmoke(hcx, hcy, 2.5 * u, 1.4 + Math.random() * 0.8, -(24 + Math.random() * 26) * u);
            runOnJS(fireIgnite)();
            runOnJS(buzz)("heavy");
          }
        }
        s.inStrip = 1;
      } else {
        if (s.inStrip > 0.5 && s.goodLen > 0) {
          // leaving the strip without catching: a puff of smoke from the scratch
          for (let i = 0; i < 2; i++) spawnSmoke(hcx, hcy, 2 * u, 0.9 + Math.random() * 0.5, -(16 + Math.random() * 14) * u);
        }
        s.inStrip = 0;
        s.goodLen = 0;
      }
      s.phx = hcx;
      s.phy = hcy;
    } else if (s.lit < 0.5) {
      s.inStrip = 0;
      s.goodLen = 0;
    }
    if (s.inStrip < 0.5) s.heat = Math.max(0, s.heat - dt * 1.4);

    // ---- burning ----
    if (s.lit > 0.5) {
      s.b += dt / Math.max(1, burnSeconds);
      if (s.b >= 1) {
        s.b = 1;
        s.lit = 0;
        s.out = 1;
        s.outT = 0;
        runOnJS(fireOut)();
      }
    }
    if (s.out > 0.5) s.outT += dt;
    s.flare = Math.max(0, s.flare - dt * 2.4);

    // ---- stick geometry: wood up to the flame front, burnt wood above it ----
    const b = s.b;
    const sf = s.lit > 0.5 || s.out > 0.5 ? L * (1 - 0.8 * b) : L;
    const wx = s.tx + ca * sf;
    const wy = s.ty + sa * sf;
    const endS = s.lit > 0.5 || s.out > 0.5 ? sf + (L - sf) * (1 - 0.42 * b) : sf;
    const pts: number[] = [wx, wy];
    let px = wx;
    let py = wy;
    const span = endS - sf;
    for (let i = 1; i <= CURL_PTS; i++) {
      const f = i / CURL_PTS;
      const a = s.ang + s.curl * 1.4 * b * ((f * span) / L);
      px += Math.cos(a) * (span / CURL_PTS);
      py += Math.sin(a) * (span / CURL_PTS);
      pts.push(px, py);
    }
    const hx = s.lit > 0.5 || s.out > 0.5 ? px : hcx;
    const hy = s.lit > 0.5 || s.out > 0.5 ? py : hcy;

    // ---- flame ----
    let vis = 0;
    if (s.lit > 0.5) vis = b > 0.92 ? Math.max(0, (1 - b) / 0.08) : 1;
    const fl1 = 1 + 0.12 * Math.sin(c * 17) + 0.08 * Math.sin(c * 29 + 1.3) + 0.05 * Math.sin(c * 43 + 0.4);
    const fl2 = 1 + 0.16 * Math.sin(c * 23 + 2.1) + 0.1 * Math.sin(c * 37);
    const fl3 = 1 + 0.2 * Math.sin(c * 31 + 0.7) + 0.1 * Math.sin(c * 53 + 1.9);
    const gutter = b > 0.92 ? 1 + 0.35 * Math.sin(c * 50) : 1;
    const fs = vis * (1 + 0.9 * s.flare) * gutter;
    const fh = 44 * u * fs * fl1;
    const fw = 20 * u * (0.55 + 0.45 * fs) * (0.92 + 0.08 * fl2);
    const skew = Math.max(-0.6, Math.min(0.6, s.fvx * 0.0004)) + 0.07 * Math.sin(c * 4.3);
    const fbx = wx + ca * 2;
    const fby = wy + sa * 2;
    const ftx = fbx - Math.tan(skew) * fh;
    const fty = fby - fh;
    const eg = s.out > 0.5 ? Math.exp(-s.outT * 0.8) * (0.8 + 0.2 * Math.sin(c * 9)) : 0;

    // ---- emissions ----
    if (s.lit > 0.5 && vis > 0.2) {
      s.smokeAcc += dt * (b > 0.9 ? 9 : 4.5);
      s.emberAcc += dt * 3.2 * (1 + s.flare * 3);
    }
    if (s.out > 0.5) s.smokeAcc += dt * 26 * Math.exp(-s.outT * 0.95);
    while (s.smokeAcc >= 1) {
      s.smokeAcc -= 1;
      if (s.out > 0.5) spawnSmoke(hx, hy, 2 * u, 1.6 + Math.random() * 1.3, -(26 + Math.random() * 20) * u);
      else spawnSmoke(ftx, fty, 2.5 * u, 1.3 + Math.random() * 0.9, -(30 + Math.random() * 26) * u);
    }
    while (s.emberAcc >= 1) {
      s.emberAcc -= 1;
      spawnEmber(ftx + (Math.random() - 0.5) * 8 * u, fty + 4 * u);
    }

    // ---- integrate particles ----
    for (let i = 0; i < N_SPARK; i++) {
      const o = i * 6;
      if (sp[o + 4] > 0) {
        sp[o + 4] -= dt;
        sp[o + 3] += 520 * u * dt;
        sp[o] += sp[o + 2] * dt;
        sp[o + 1] += sp[o + 3] * dt;
        sp[o + 2] *= 0.985;
      }
    }
    for (let i = 0; i < N_SMOKE; i++) {
      const o = i * 7;
      if (sm[o + 5] > 0) {
        sm[o + 4] += dt;
        sm[o] += (sm[o + 2] + Math.sin(sm[o + 4] * 3.2 + sm[o + 6]) * 14 * u) * dt;
        sm[o + 1] += sm[o + 3] * dt;
        if (sm[o + 4] >= sm[o + 5]) sm[o + 5] = 0;
      }
    }
    for (let i = 0; i < N_EMBER; i++) {
      const o = i * 5;
      if (em[o + 4] > 0) {
        em[o + 4] -= dt;
        em[o] += (em[o + 2] + Math.sin(c * 5 + i * 2) * 16 * u) * dt;
        em[o + 1] += em[o + 3] * dt;
      }
    }

    S.value = s;
    parts.value = { sp, sm, em };
    geom.value = {
      tx: s.tx,
      ty: s.ty,
      dx: ca,
      dy: sa,
      wx,
      wy,
      pts,
      hx,
      hy,
      b,
      lit: s.lit,
      out: s.out,
      heat: s.heat,
      flare: s.flare,
      fbx,
      fby,
      fw,
      fh: Math.max(0.01, fh),
      skew,
      vis,
      fl1,
      fl2,
      fl3,
      gcx: fbx + (ftx - fbx) * 0.45,
      gcy: fby - fh * 0.45,
      glow: vis * (1 + 0.7 * s.flare) * (0.92 + 0.08 * fl1) + eg * 0.35,
      eg,
      fresh: s.fresh,
      fall: s.fall,
    };
  });

  // ---- static artwork ----
  const art = useMemo(() => {
    const unit = Skia.PathBuilder.Make();
    // teardrop: base (0,0), tip (0,-1), width 1
    unit.moveTo(0, -1);
    unit.cubicTo(0.1, -0.7, 0.5, -0.5, 0.5, -0.25);
    unit.cubicTo(0.5, -0.07, 0.28, 0, 0, 0);
    unit.cubicTo(-0.28, 0, -0.5, -0.07, -0.5, -0.25);
    unit.cubicTo(-0.5, -0.5, -0.1, -0.7, 0, -1);
    unit.close();
    let seed = 777;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const light: ReturnType<typeof vec>[] = [];
    const dark: ReturnType<typeof vec>[] = [];
    const w = sx1 - sx0;
    const h = sy1 - sy0;
    for (let i = 0; i < 260; i++) {
      const p = vec(sx0 + 3 + rnd() * (w - 6), sy0 + 3 + rnd() * (h - 6));
      (i % 3 === 0 ? light : dark).push(p);
    }
    const scratches = Skia.PathBuilder.Make();
    for (let i = 0; i < 7; i++) {
      const x = sx0 + w * (0.08 + rnd() * 0.8);
      const y = sy0 + h * (0.2 + rnd() * 0.6);
      scratches.moveTo(x, y);
      scratches.lineTo(x + w * (0.06 + rnd() * 0.12), y + (rnd() - 0.5) * 5);
    }
    return { unit: unit.build(), light, dark, scratches: scratches.build() };
  }, [sx0, sx1, sy0, sy1]);

  // ---- derived drawing ----
  const woodPath = useDerivedValue(() => {
    const g = geom.value;
    const b = Skia.PathBuilder.Make();
    b.moveTo(g.tx, g.ty);
    b.lineTo(g.wx, g.wy);
    return b.build();
  });
  const woodHiPath = useDerivedValue(() => {
    const g = geom.value;
    const b = Skia.PathBuilder.Make();
    const ox = g.dy * 1.4 * u;
    const oy = -g.dx * 1.4 * u;
    b.moveTo(g.tx + ox, g.ty + oy);
    b.lineTo(g.wx + ox, g.wy + oy);
    return b.build();
  });
  const charPath = useDerivedValue(() => {
    const g = geom.value;
    const b = Skia.PathBuilder.Make();
    const p = g.pts;
    b.moveTo(g.wx, g.wy);
    if (g.lit > 0.5 || g.out > 0.5) for (let i = 2; i < p.length; i += 2) b.lineTo(p[i], p[i + 1]);
    else b.lineTo(g.wx + 0.01, g.wy + 0.01);
    return b.build();
  });
  const frontGlowPath = useDerivedValue(() => {
    const g = geom.value;
    const b = Skia.PathBuilder.Make();
    const p = g.pts;
    b.moveTo(g.wx, g.wy);
    for (let i = 2; i <= 6 && i < p.length; i += 2) b.lineTo(p[i], p[i + 1]);
    if (p.length < 4) b.lineTo(g.wx + 0.01, g.wy + 0.01);
    return b.build();
  });
  const charWidth = useDerivedValue(() => (4.6 - 1.2 * geom.value.b) * u);
  const frontGlowOp = useDerivedValue(() => (geom.value.lit > 0.5 ? 0.9 * (0.75 + 0.25 * geom.value.fl2) : geom.value.eg * 0.7));
  const matchGroup = useDerivedValue(() => {
    const g = geom.value;
    const f = 1 - g.fresh;
    return [{ translateY: f * f * H * 0.2 + g.fall * g.fall * H * 0.3 }];
  });
  const matchOp = useDerivedValue(() => Math.min(1, geom.value.fresh * 1.6) * (1 - geom.value.fall));
  const headC = useDerivedValue(() => ({ x: geom.value.hx, y: geom.value.hy }));
  const headR = useDerivedValue(() => Math.max(0.5, hr * (1 - 0.3 * geom.value.b)));
  const headCharOp = useDerivedValue(() => {
    const g = geom.value;
    return g.lit > 0.5 || g.out > 0.5 ? Math.min(1, g.b * 18 + 0.35) : 0;
  });
  const headGlowOp = useDerivedValue(() => Math.min(1, geom.value.heat * 0.85 + geom.value.flare));
  const headGlowR = useDerivedValue(() => Math.max(1, hr * (2.2 + 3.5 * geom.value.flare)));
  const emberOp = useDerivedValue(() => Math.min(1, geom.value.eg * 1.3));
  const ringFlareOp = useDerivedValue(() => Math.max(0, geom.value.flare));
  const flareR = useDerivedValue(() => Math.max(1, (30 + 90 * (1 - geom.value.flare)) * u));

  const glowOp = useDerivedValue(() => Math.min(1, geom.value.glow));
  const glowC = useDerivedValue(() => ({ x: geom.value.gcx, y: geom.value.gcy }));
  const glowR = useDerivedValue(() => Math.max(1, (70 + 60 * Math.min(1.8, geom.value.glow)) * u * (0.95 + 0.05 * geom.value.fl1)));
  const lightR = useDerivedValue(() => Math.max(1, geom.value.glow * (150 + 140 * geom.value.flare) * u * (0.96 + 0.04 * geom.value.fl2)));
  const lightC = glowC;

  const sparkLines = useDerivedValue(() => {
    const a = parts.value.sp;
    const b = Skia.PathBuilder.Make();
    let any = false;
    for (let i = 0; i < N_SPARK; i++) {
      const o = i * 6;
      if (a[o + 4] > 0) {
        const f = Math.max(0.2, a[o + 4] / a[o + 5]);
        b.moveTo(a[o], a[o + 1]);
        b.lineTo(a[o] - a[o + 2] * 0.03 * f, a[o + 1] - a[o + 3] * 0.03 * f);
        any = true;
      }
    }
    if (!any) b.moveTo(-50, -50);
    return b.build();
  });
  const sparkHeads = useDerivedValue(() => {
    const a = parts.value.sp;
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < N_SPARK; i++) {
      const o = i * 6;
      if (a[o + 4] > 0) out.push({ x: a[o], y: a[o + 1] });
    }
    if (out.length === 0) out.push({ x: -50, y: -50 });
    return out;
  });
  const emberHot = useDerivedValue(() => {
    const a = parts.value.em;
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < N_EMBER; i++) {
      const o = i * 5;
      if (a[o + 4] > 0.6) out.push({ x: a[o], y: a[o + 1] });
    }
    if (out.length === 0) out.push({ x: -50, y: -50 });
    return out;
  });
  const emberCool = useDerivedValue(() => {
    const a = parts.value.em;
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < N_EMBER; i++) {
      const o = i * 5;
      if (a[o + 4] > 0 && a[o + 4] <= 0.6) out.push({ x: a[o], y: a[o + 1] });
    }
    if (out.length === 0) out.push({ x: -50, y: -50 });
    return out;
  });
  const smokeBin = (bin: number) => () => {
    "worklet";
    const a = parts.value.sm;
    const b = Skia.PathBuilder.Make();
    let any = false;
    for (let i = 0; i < N_SMOKE; i++) {
      const o = i * 7;
      if (a[o + 5] > 0) {
        const f = a[o + 4] / a[o + 5];
        const k = f < 0.3 ? 0 : f < 0.65 ? 1 : 2;
        if (k === bin) {
          b.addCircle(a[o], a[o + 1], Math.max(0.5, (a[o + 6] * 0.18 + a[o + 4] * 9) * u));
          any = true;
        }
      }
    }
    if (!any) b.addCircle(-50, -50, 1);
    return b.build();
  };
  const smoke0 = useDerivedValue(smokeBin(0));
  const smoke1 = useDerivedValue(smokeBin(1));
  const smoke2 = useDerivedValue(smokeBin(2));

  // ---- touch ----
  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef({ x: 0, y: 0 });
  const measure = useCallback(() => {
    rootRef.current?.measureInWindow((x, y) => {
      if (Number.isFinite(x) && Number.isFinite(y)) origin.current = { x, y };
    });
  }, []);
  const g = useRef({ grab: false, moved: 0, sx: 0, sy: 0, t0: 0, onBox: false });

  const onStart = (e: GestureResponderEvent) => {
    const p = pt(e);
    const x = p.x - origin.current.x;
    const y = p.y - origin.current.y;
    measure();
    const d = g.current;
    d.moved = 0;
    d.sx = x;
    d.sy = y;
    d.t0 = Date.now();
    d.grab = false;
    d.onBox = y >= by - 8 && x >= bx - 8 && x <= bx + bw + 8;
    const sim = S.value;
    if (sim.out > 0.5 || sim.fresh < 0.6) return;
    const ge = geom.value;
    const ax = ge.tx;
    const ay = ge.ty;
    const bxp = ge.hx;
    const byp = ge.hy;
    const vx = bxp - ax;
    const vy = byp - ay;
    const len2 = Math.max(1, vx * vx + vy * vy);
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len2));
    const dist = Math.hypot(x - (ax + vx * t), y - (ay + vy * t));
    if (dist < 38 * u) {
      d.grab = true;
      const grip = Math.max(L * 0.25, Math.min(L * 0.7, (1 - t) * L));
      inp.value = { fx: x, fy: y, held: 1, grip };
    }
  };
  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    const p = pt(e);
    const x = p.x - origin.current.x;
    const y = p.y - origin.current.y;
    d.moved = Math.max(d.moved, Math.abs(x - d.sx) + Math.abs(y - d.sy));
    if (d.grab) inp.value = { ...inp.value, fx: x, fy: y };
  };
  const onEnd = () => {
    const d = g.current;
    if (d.grab) {
      inp.value = { ...inp.value, held: 0 };
      d.grab = false;
      return;
    }
    if (d.moved < 12 && Date.now() - d.t0 < 500 && d.onBox && S.value.out > 0.5) want.value = 1;
  };

  const flat = StyleSheet.flatten([{ width: W, height: H }, style]);

  // dark room: children are only seen where the flame reaches
  const darkGrad = ["rgba(10,6,4,0)", "rgba(10,6,4,0.14)", "rgba(10,6,4,0.62)", "rgba(10,6,4,0.93)"];

  return (
    <View
      ref={rootRef}
      style={flat}
      onLayout={measure}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      {children ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "flex-start", paddingTop: H * 0.06 }]}>
          {children}
        </View>
      ) : null}
      {children ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <RoundedRect x={0} y={0} width={W} height={H} r={18}>
            <RadialGradient c={lightC} r={lightR} colors={darkGrad} positions={[0, 0.3, 0.68, 1]} />
          </RoundedRect>
        </Canvas>
      ) : null}

      {/* the box */}
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        <Oval x={bx - 4} y={by + bh - 8} width={bw + 8} height={18} color="rgba(0,0,0,0.4)">
          <Blur blur={6} />
        </Oval>
        <RoundedRect x={bx} y={by} width={bw} height={bh} r={7}>
          <LinearGradient start={vec(0, by)} end={vec(0, by + bh)} colors={["#a3231a", "#7a1610", "#4f0c09"]} />
        </RoundedRect>
        <RoundedRect x={bx + bw * 0.04} y={by + bh * 0.06} width={bw * 0.92} height={bh * 0.4} r={4}>
          <LinearGradient start={vec(bx, by)} end={vec(bx, by + bh * 0.5)} colors={["#f5e8c6", "#e6d2a2"]} />
        </RoundedRect>
        <RoundedRect x={bx + bw * 0.04} y={by + bh * 0.06} width={bw * 0.92} height={bh * 0.4} r={4} style="stroke" strokeWidth={1.2} color="rgba(90,30,16,0.55)" />
        <Group transform={[{ translateX: bx + bw * 0.14 }, { translateY: by + bh * 0.4 }, { scaleX: 14 * u }, { scaleY: 20 * u }]}>
          <Path path={art.unit} color="#c4301c" />
        </Group>
        <Group transform={[{ translateX: bx + bw * 0.14 }, { translateY: by + bh * 0.4 }, { scaleX: 6 * u }, { scaleY: 11 * u }]}>
          <Path path={art.unit} color="#f4b53a" />
        </Group>
        {/* striker */}
        <RoundedRect x={sx0} y={sy0} width={sx1 - sx0} height={sy1 - sy0} r={3}>
          <LinearGradient start={vec(0, sy0)} end={vec(0, sy1)} colors={["#6a3427", "#4b2219", "#3a1913"]} />
        </RoundedRect>
        <Points points={art.dark} mode="points" style="stroke" strokeWidth={1.6} strokeCap="round" color="rgba(10,0,0,0.5)" />
        <Points points={art.light} mode="points" style="stroke" strokeWidth={1.4} strokeCap="round" color="rgba(220,160,120,0.35)" />
        <Path path={art.scratches} style="stroke" strokeWidth={1.3} strokeCap="round" color="rgba(10,0,0,0.4)" />
        <Rect x={sx0} y={sy0} width={sx1 - sx0} height={1.2} color="rgba(255,200,160,0.25)" />
        <RoundedRect x={bx + 3} y={by + 3} width={bw - 6} height={2} r={1} color="rgba(255,190,170,0.22)" />
      </Canvas>
      <View pointerEvents="none" style={{ position: "absolute", left: bx + bw * 0.04, top: by + bh * 0.06, width: bw * 0.92, height: bh * 0.4, alignItems: "center", justifyContent: "center", paddingLeft: bw * 0.16 }}>
        <Text style={{ color: "#8a1c10", fontSize: 13 * u, fontWeight: "800", letterSpacing: 2.2 * u }}>SAFETY MATCHES</Text>
        <Text style={{ color: "#8a5a40", fontSize: 8 * u, letterSpacing: 1.6 * u, marginTop: 1 }}>STRIKE ON BOX ONLY</Text>
      </View>

      {/* match, flame and smoke */}
      <Canvas style={{ position: "absolute", left: -PAD, top: -PAD, width: W + PAD * 2, height: H + PAD * 2 }} pointerEvents="none">
        <Group transform={[{ translateX: PAD }, { translateY: PAD }]}>
        <Group opacity={glowOp}>
          <Circle c={glowC} r={glowR}>
            <RadialGradient c={glowC} r={glowR} colors={["rgba(255,190,90,0.6)", "rgba(255,130,40,0.22)", "rgba(255,100,30,0)"]} positions={[0, 0.45, 1]} />
          </Circle>
        </Group>
        <Group transform={matchGroup} opacity={matchOp}>
          <Path path={woodPath} style="stroke" strokeWidth={5.2 * u} strokeCap="butt" color="#c99c5b" />
          <Path path={woodHiPath} style="stroke" strokeWidth={1.5 * u} strokeCap="butt" color="rgba(250,228,170,0.75)" />
          <Path path={charPath} style="stroke" strokeWidth={charWidth} strokeCap="round" strokeJoin="round" color="#17110e" />
          <Path path={frontGlowPath} style="stroke" strokeWidth={5 * u} strokeCap="round" strokeJoin="round" opacity={frontGlowOp} color="#ff7a1c" />
          {/* head */}
          <Circle c={headC} r={headR}>
            <RadialGradient c={headC} r={headR} colors={["#ef6a3c", "#c42a1c", "#7a1410"]} positions={[0, 0.55, 1]} />
          </Circle>
          <Circle c={headC} r={headR} color="#17110e" opacity={headCharOp} />
          <Circle c={headC} r={headGlowR} opacity={headGlowOp}>
            <RadialGradient c={headC} r={headGlowR} colors={["rgba(255,244,200,0.95)", "rgba(255,160,60,0.5)", "rgba(255,120,30,0)"]} positions={[0, 0.4, 1]} />
          </Circle>
          <Circle c={headC} r={headGlowR} opacity={emberOp}>
            <RadialGradient c={headC} r={headGlowR} colors={["rgba(255,150,50,0.9)", "rgba(255,90,20,0)"]} />
          </Circle>
          <Flame geom={geom} unit={art.unit} />
        </Group>
        {/* strike flash */}
        <Circle c={headC} r={flareR} opacity={ringFlareOp}>
          <RadialGradient c={headC} r={flareR} colors={["rgba(255,255,235,0.95)", "rgba(255,210,120,0.4)", "rgba(255,170,60,0)"]} positions={[0, 0.35, 1]} />
        </Circle>
        {/* smoke wisps */}
        <Group>
          <Path path={smoke0} color="rgba(190,190,190,0.2)" />
          <Path path={smoke1} color="rgba(170,170,170,0.14)" />
          <Path path={smoke2} color="rgba(150,150,150,0.07)" />
          <Blur blur={3} />
        </Group>
        <Points points={emberCool} mode="points" style="stroke" strokeWidth={2} strokeCap="round" color="rgba(255,90,30,0.8)" />
        <Points points={emberHot} mode="points" style="stroke" strokeWidth={3} strokeCap="round" color="#ffa43a" />
        <Path path={sparkLines} style="stroke" strokeWidth={1.8} strokeCap="round" color="#ffcf6e" />
        <Points points={sparkHeads} mode="points" style="stroke" strokeWidth={3} strokeCap="round" color="#fff2c0" />
        </Group>
      </Canvas>
    </View>
  );
}

function Flame({ geom: sharedGeom, unit }: { geom: SharedValue<Geom>; unit: ReturnType<typeof Skia.Path.Make> }) {
  const outer = useDerivedValue(() => {
    const g = sharedGeom.value;
    return [{ translateX: g.fbx }, { translateY: g.fby }, { skewX: g.skew }, { scaleX: Math.max(0.01, g.fw) }, { scaleY: Math.max(0.01, g.fh) }];
  });
  const mid = useDerivedValue(() => {
    const g = sharedGeom.value;
    return [
      { translateX: g.fbx },
      { translateY: g.fby },
      { skewX: g.skew * 1.1 },
      { scaleX: Math.max(0.01, g.fw * 0.62) },
      { scaleY: Math.max(0.01, g.fh * 0.72 * g.fl2) },
    ];
  });
  const core = useDerivedValue(() => {
    const g = sharedGeom.value;
    return [
      { translateX: g.fbx },
      { translateY: g.fby },
      { skewX: g.skew * 1.2 },
      { scaleX: Math.max(0.01, g.fw * 0.3) },
      { scaleY: Math.max(0.01, g.fh * 0.4 * g.fl3) },
    ];
  });
  const sideA = useDerivedValue(() => {
    const g = sharedGeom.value;
    return [
      { translateX: g.fbx + g.fw * 0.28 },
      { translateY: g.fby },
      { skewX: g.skew + 0.3 + 0.12 * (g.fl3 - 1) },
      { scaleX: Math.max(0.01, g.fw * 0.34) },
      { scaleY: Math.max(0.01, g.fh * 0.5 * g.fl3) },
    ];
  });
  const sideB = useDerivedValue(() => {
    const g = sharedGeom.value;
    return [
      { translateX: g.fbx - g.fw * 0.28 },
      { translateY: g.fby },
      { skewX: g.skew - 0.3 - 0.12 * (g.fl2 - 1) },
      { scaleX: Math.max(0.01, g.fw * 0.3) },
      { scaleY: Math.max(0.01, g.fh * 0.44 * g.fl2) },
    ];
  });
  const blue = useDerivedValue(() => {
    const g = sharedGeom.value;
    return [{ translateX: g.fbx }, { translateY: g.fby + 1 }, { scaleX: Math.max(0.01, g.fw * 0.55) }, { scaleY: Math.max(0.01, g.fh * 0.22) }];
  });
  const vis = useDerivedValue(() => (sharedGeom.value.vis > 0.02 ? 1 : 0));
  return (
    <Group opacity={vis}>
      <Group transform={sideB}>
        <Path path={unit} color="rgba(255,120,30,0.75)" />
      </Group>
      <Group transform={sideA}>
        <Path path={unit} color="rgba(255,120,30,0.75)" />
      </Group>
      <Group transform={outer}>
        <Path path={unit} color="rgba(255,110,24,0.92)" />
      </Group>
      <Group transform={mid}>
        <Path path={unit} color="#ffc13a" />
      </Group>
      <Group transform={core}>
        <Path path={unit} color="#fff6cf" />
      </Group>
      <Group transform={blue}>
        <Path path={unit} color="rgba(70,120,255,0.6)" />
      </Group>
    </Group>
  );
}
