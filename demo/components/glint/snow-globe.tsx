import { useEffect, useMemo, useRef } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Blur, Canvas, Circle, Group, LinearGradient, Oval, Path, Points, RadialGradient, Skia, vec } from "@shopify/react-native-skia";
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

/**
 * SnowGlobe — a glass globe with a tiny cabin and pine trees inside and a
 * snowstorm of flakes. Drag or flick the globe (it follows your finger and
 * wobbles back) and the water drags the flakes into a swirl; shake the phone
 * and the whole drift lifts off the ground. Then everything slows to a lazy,
 * turbulent fall and the snow piles back up into a drift at the bottom,
 * flake for flake, so the drift you leave is the drift you get.
 *
 * Shake uses expo-sensors, loaded lazily inside a try/catch, so it simply does
 * nothing where there is no motion sensor (web, simulators).
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-sensors (optional, guarded)
 */

export type SnowGlobeProps = {
  /** How many flakes are in the water. */
  flakes?: number;
  /** Globe diameter in px. */
  size?: number;
  /** Colour of the cabin and tree silhouettes. */
  sceneColor?: string;
  snowColor?: string;
  /** Tint of the glass (rim, reflections). */
  glassColor?: string;
  /** React to the phone being shaken. */
  shake?: boolean;
  /** Called when a real shake is detected. */
  onShake?: () => void;
  style?: StyleProp<ViewStyle>;
};

type Sim = {
  n: number;
  t: number;
  energy: number;
  omega: number;
  x: number[];
  y: number[];
  vx: number[];
  vy: number[];
  ph: number[];
  cls: number[];
  k: number[];
  st: number[];
  bin: number[];
  h: number[];
};

type Frame = { a: { x: number; y: number }[]; b: { x: number; y: number }[]; c: { x: number; y: number }[]; h: number[] };

const BINS = 36;

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgba(hex: string, a: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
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

export function SnowGlobe({
  flakes = 140,
  size = 240,
  sceneColor = "#0b1a2c",
  snowColor = "#f4f9ff",
  glassColor = "#cfe8ff",
  shake = true,
  onShake,
  style,
}: SnowGlobeProps) {
  const N = Math.max(10, Math.min(500, Math.round(flakes)));
  const PAD = 12;
  const R = size * 0.47;
  const W = size + PAD * 2;
  const cx = W / 2;
  const cy = PAD + R + 2;
  const gy = cy + R * 0.58; // snow floor
  const baseTop = cy + R * 0.9;
  const baseH = R * 0.62;
  const H = baseTop + baseH + 20;
  const u = R / 100;
  const spanHalf = R * 0.8;
  const bx0 = cx - spanHalf;
  const binW = (spanHalf * 2) / BINS;
  const unit = (0.11 * R * BINS) / N; // height one settled flake adds to the drift

  const sim = useSharedValue<Sim>({
    n: -1, t: 0, energy: 0, omega: 0, x: [], y: [], vx: [], vy: [], ph: [], cls: [], k: [], st: [], bin: [], h: [],
  });
  const frame = useSharedValue<Frame>({ a: [], b: [], c: [], h: new Array(BINS).fill(0) });
  const impX = useSharedValue(0);
  const impY = useSharedValue(0);
  const poke = useSharedValue(0);
  const shakeE = useSharedValue(0);
  const ox = useSharedValue(0);
  const oy = useSharedValue(0);

  const onShakeRef = useRef(onShake);
  onShakeRef.current = onShake;

  useFrameCallback((info) => {
    "worklet";
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    if (dt <= 0) return;
    const ix = impX.value;
    const iy = impY.value;
    impX.value = 0;
    impY.value = 0;
    const pk = poke.value;
    poke.value = 0;
    const se = shakeE.value;
    const out: Frame = { a: [], b: [], c: [], h: [] };
    sim.modify((s: Sim) => {
      "worklet";
      if (s.n !== N) {
        s.n = N;
        s.energy = 0.9;
        s.omega = 1.2;
        s.x = [];
        s.y = [];
        s.vx = [];
        s.vy = [];
        s.ph = [];
        s.cls = [];
        s.k = [];
        s.st = [];
        s.bin = [];
        s.h = new Array(BINS).fill(0);
        for (let i = 0; i < N; i++) {
          let px = 0;
          let py = 0;
          for (let tries = 0; tries < 20; tries++) {
            const a = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random()) * (R - 6);
            px = cx + Math.cos(a) * r;
            py = cy + Math.sin(a) * r;
            if (py < gy - 8) break;
          }
          s.x.push(px);
          s.y.push(py);
          s.vx.push((Math.random() - 0.5) * 30);
          s.vy.push(Math.random() * 14);
          s.ph.push(Math.random() * 6.283);
          const r3 = Math.random();
          s.cls.push(r3 < 0.5 ? 0 : r3 < 0.85 ? 1 : 2);
          s.k.push(0.6 + Math.random() * 0.8);
          s.st.push(0);
          s.bin.push(0);
        }
      }
      const t = s.t + dt;
      s.t = t;
      const h = s.h;
      const sc = R / 110;
      const KER = [1, 2, 3, 4, 3, 2, 1];
      const addKernel = (b: number, sign: number) => {
        for (let q = -3; q <= 3; q++) {
          const j = b + q;
          if (j < 0 || j >= BINS) continue;
          h[j] = Math.max(0, h[j] + (sign * unit * KER[q + 3]) / 16);
        }
      };
      const hAt = (x: number) => {
        const fb = (x - bx0) / binW - 0.5;
        const i0 = Math.floor(fb);
        const f = fb - i0;
        const a = h[Math.min(BINS - 1, Math.max(0, i0))];
        const b = h[Math.min(BINS - 1, Math.max(0, i0 + 1))];
        return a + (b - a) * f;
      };

      let en = s.energy;
      let om = s.omega;
      const sp = Math.sqrt(ix * ix + iy * iy);
      if (sp > 0) {
        en = Math.min(2, en + sp * 0.016);
        om = Math.max(-3, Math.min(3, om + ix * 0.018));
      }
      if (pk > 0) {
        en = Math.max(en, 0.8);
        om += Math.random() < 0.5 ? -1.3 : 1.3;
      }
      if (se > 0.25) {
        en = Math.max(en, Math.min(1.8, se * 1.1));
        om = Math.max(-3, Math.min(3, om + (Math.random() - 0.5) * se * 1.2));
      }
      const fvx = sp > 0 ? ix / dt : 0;
      const fvy = sp > 0 ? iy / dt : 0;
      const pull = Math.min(1, dt * 9);
      const drag = 1.15;
      const rel = Math.max(0, en - 0.14) * 5.5 * dt;
      const settleOk = en <= 0.5;

      for (let i = 0; i < N; i++) {
        if (s.st[i] === 1) {
          if (rel > 0 && Math.random() < rel) {
            const b = s.bin[i];
            addKernel(b, -1);
            const nx = bx0 + (b + 0.5) * binW + (Math.random() - 0.5) * binW;
            s.x[i] = nx;
            s.y[i] = gy - 3 - hAt(nx);
            const e = Math.min(en, 1.5);
            s.vx[i] = (Math.random() - 0.5) * 70 * e;
            s.vy[i] = -(25 + Math.random() * 95) * e;
            s.st[i] = 0;
          }
          continue;
        }
        let x = s.x[i];
        let y = s.y[i];
        let vx = s.vx[i];
        let vy = s.vy[i];
        const c = s.cls[i];
        const ph = s.ph[i];
        const fall = (7 + c * 4.5) * sc;
        const tx = Math.sin(t * 1.3 + ph + y * 0.045) * 13 * sc + Math.cos(t * 0.8 + ph * 2.1 + x * 0.03) * 7 * sc;
        const ty = Math.sin(t * 1.1 + ph * 1.3 + x * 0.04) * 5 * sc;
        const rx = x - cx;
        const ry = y - cy;
        vx += (-om * ry * 0.5 - vx) * drag * dt + tx * dt;
        vy += (fall + om * rx * 0.5 - vy) * drag * dt + ty * dt;
        if (sp > 0) {
          const shear = Math.max(0.4, Math.min(1.6, 1 + (cy - y) / R * 0.5));
          vx += (fvx * 0.55 * s.k[i] * shear - vx) * pull;
          vy += (fvy * 0.45 * s.k[i] - vy) * pull;
        }
        if (se > 0.25) {
          vx += (Math.random() - 0.5) * se * 4500 * dt;
          vy += (Math.random() - 0.5) * se * 4500 * dt;
        }
        x += vx * dt;
        y += vy * dt;
        // glass wall
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.sqrt(dx * dx + dy * dy);
        const lim = R - 3;
        if (d > lim) {
          const nx = dx / d;
          const ny = dy / d;
          x = cx + nx * lim;
          y = cy + ny * lim;
          const vn = vx * nx + vy * ny;
          if (vn > 0) {
            vx -= 1.6 * vn * nx;
            vy -= 1.6 * vn * ny;
          }
        }
        // floor / drift
        const gl = gy - 2 - hAt(x);
        if (y >= gl) {
          if (!settleOk) {
            y = gl;
            vy = -Math.abs(vy) * 0.35 - 4;
            vx *= 0.8;
          } else {
            let b = Math.min(BINS - 1, Math.max(0, Math.floor((x - bx0) / binW)));
            const slope = unit * 0.7;
            for (let q = 0; q < 10; q++) {
              const l = b > 0 ? h[b - 1] : 1e9;
              const r = b < BINS - 1 ? h[b + 1] : 1e9;
              const cur = h[b];
              if (l < cur - slope && l <= r) b--;
              else if (r < cur - slope) b++;
              else break;
            }
            s.st[i] = 1;
            s.bin[i] = b;
            addKernel(b, 1);
            continue;
          }
        }
        s.x[i] = x;
        s.y[i] = y;
        s.vx[i] = vx;
        s.vy[i] = vy;
        const p = { x, y };
        if (c === 0) out.a.push(p);
        else if (c === 1) out.b.push(p);
        else out.c.push(p);
      }
      s.energy = en * Math.exp(-dt * 0.85);
      s.omega = om * Math.exp(-dt * 1.0);
      out.h = h.slice();
      return s;
    });
    frame.value = out;
  });

  const ptsA = useDerivedValue(() => frame.value.a);
  const ptsB = useDerivedValue(() => frame.value.b);
  const ptsC = useDerivedValue(() => frame.value.c);
  const pile = useDerivedValue(() => {
    const hs = frame.value.h;
    const b = Skia.PathBuilder.Make();
    const n = hs.length;
    if (n === 0) {
      b.addRect({ x: cx - R, y: gy - 3, width: R * 2, height: R * 1.2 });
      return b.build();
    }
    const px: number[] = [];
    const py: number[] = [];
    for (let i = 0; i < n; i++) {
      px.push(bx0 + (i + 0.5) * binW);
      py.push(gy - 3 - hs[i]);
    }
    b.moveTo(cx - R, gy + R);
    b.lineTo(cx - R, py[0]);
    b.lineTo(px[0], py[0]);
    for (let i = 0; i < n - 1; i++) b.quadTo(px[i], py[i], (px[i] + px[i + 1]) / 2, (py[i] + py[i + 1]) / 2);
    b.lineTo(px[n - 1], py[n - 1]);
    b.lineTo(cx + R, py[n - 1]);
    b.lineTo(cx + R, gy + R);
    b.close();
    return b.build();
  });

  // Shake: lazy, guarded, silent on failure.
  useEffect(() => {
    if (!shake) return;
    let live = true;
    let sub: { remove: () => void } | null = null;
    let hits = 0;
    let lastHit = 0;
    let lastFire = 0;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Acc = require("expo-sensors")?.Accelerometer;
      if (Acc) {
        Promise.resolve(Acc.isAvailableAsync())
          .then((ok: boolean) => {
            if (!live || !ok) return;
            Acc.setUpdateInterval(50);
            sub = Acc.addListener(({ x, y, z }: { x: number; y: number; z: number }) => {
              const dev = Math.abs(Math.sqrt(x * x + y * y + z * z) - 1);
              shakeE.value = dev > 0.3 ? Math.min(dev, 3) : 0;
              if (dev > 0.6) {
                const now = Date.now();
                hits = now - lastHit < 600 ? hits + 1 : 1;
                lastHit = now;
                if (hits >= 3 && now - lastFire > 1200) {
                  lastFire = now;
                  hits = 0;
                  onShakeRef.current?.();
                }
              }
            });
          })
          .catch(() => {});
      }
    } catch {
      // no motion sensor here: shaking just does nothing
    }
    return () => {
      live = false;
      try {
        sub?.remove();
      } catch {
        // ignore
      }
      shakeE.value = 0;
    };
  }, [shake, shakeE]);

  const g = useRef({ x: 0, y: 0, sx: 0, sy: 0, moved: 0 });
  const onStart = (e: GestureResponderEvent) => {
    const p = pt(e);
    const d = g.current;
    d.x = d.sx = p.x;
    d.y = d.sy = p.y;
    d.moved = 0;
    cancelAnimation(ox);
    cancelAnimation(oy);
  };
  const onMove = (e: GestureResponderEvent) => {
    const p = pt(e);
    const d = g.current;
    const dx = p.x - d.x;
    const dy = p.y - d.y;
    d.x = p.x;
    d.y = p.y;
    d.moved += Math.abs(dx) + Math.abs(dy);
    impX.value += dx;
    impY.value += dy;
    ox.value = Math.max(-22, Math.min(22, (p.x - d.sx) * 0.4));
    oy.value = Math.max(-14, Math.min(14, (p.y - d.sy) * 0.3));
  };
  const onEnd = () => {
    const d = g.current;
    if (d.moved < 6) poke.value = 1;
    else {
      // The globe snaps back; the water sloshes the other way.
      impX.value += -ox.value * 0.22;
      impY.value += -oy.value * 0.22;
    }
    ox.value = withSpring(0, { damping: 12, stiffness: 200, mass: 0.8 });
    oy.value = withSpring(0, { damping: 12, stiffness: 200, mass: 0.8 });
  };

  const wrap = useAnimatedStyle(() => ({
    transform: [{ translateX: ox.value }, { translateY: oy.value }, { rotate: `${ox.value * 0.3}deg` }],
  }));

  // ---- static artwork ---------------------------------------------------
  const art = useMemo(() => {
    const X = (v: number) => cx + v * u;
    const Y = (v: number) => gy + v * u; // v is negative above the floor

    const pine = (b: ReturnType<typeof Skia.PathBuilder.Make>, caps: ReturnType<typeof Skia.PathBuilder.Make>, x: number, h: number, w: number) => {
      const fh = h * 0.92;
      for (let k = 0; k < 4; k++) {
        const tipY = -h + k * fh * 0.22;
        const botY = tipY + fh * 0.4;
        const hw = w * (0.3 + 0.2 * k) * 0.5;
        b.moveTo(X(x), Y(tipY));
        b.lineTo(X(x + hw), Y(botY));
        b.lineTo(X(x - hw), Y(botY));
        b.close();
        const f = 0.46;
        const yf = tipY + (botY - tipY) * f;
        caps.moveTo(X(x), Y(tipY - 0.5));
        caps.lineTo(X(x + hw * f), Y(yf));
        caps.quadTo(X(x + hw * f * 0.3), Y(yf + 3.2), X(x), Y(yf + 1.2));
        caps.quadTo(X(x - hw * f * 0.3), Y(yf + 3.2), X(x - hw * f), Y(yf));
        caps.close();
      }
      b.addRect({ x: X(x - 2), y: Y(-0.12 * h), width: 4 * u, height: 0.14 * h * u });
    };

    const trees = Skia.PathBuilder.Make();
    const caps = Skia.PathBuilder.Make();
    pine(trees, caps, 50, 66, 38);
    pine(trees, caps, 74, 44, 28);
    pine(trees, caps, -68, 42, 28);
    pine(trees, caps, -86, 28, 20);
    pine(trees, caps, 26, 30, 20);

    const cabin = Skia.PathBuilder.Make();
    cabin.addRect({ x: X(-42), y: Y(-24), width: 38 * u, height: 24 * u });
    cabin.moveTo(X(-50), Y(-23));
    cabin.lineTo(X(-23), Y(-47));
    cabin.lineTo(X(4), Y(-23));
    cabin.close();
    cabin.addRect({ x: X(-11), y: Y(-46), width: 7 * u, height: 18 * u });
    const roofSnow = Skia.PathBuilder.Make();
    roofSnow.moveTo(X(-51), Y(-22.6));
    roofSnow.lineTo(X(-23), Y(-48));
    roofSnow.lineTo(X(5), Y(-22.6));
    roofSnow.addOval({ x: X(-11.8), y: Y(-48.2), width: 8.6 * u, height: 4.2 * u });

    const hills = Skia.PathBuilder.Make();
    hills.moveTo(X(-110), Y(0));
    hills.lineTo(X(-110), Y(-24));
    hills.quadTo(X(-78), Y(-46), X(-40), Y(-31));
    hills.quadTo(X(-5), Y(-17), X(30), Y(-35));
    hills.quadTo(X(66), Y(-54), X(110), Y(-28));
    hills.lineTo(X(110), Y(0));
    hills.close();

    const door = Skia.PathBuilder.Make();
    door.addRRect({ rect: { x: X(-16), y: Y(-14), width: 6.5 * u, height: 14 * u }, rx: 1 * u, ry: 1 * u });

    const stars: { x: number; y: number }[] = [];
    const seed = (n: number) => {
      const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    for (let i = 0; i < 12; i++) {
      const a = seed(i + 1) * Math.PI * 2;
      const r = Math.sqrt(seed(i + 40)) * R * 0.85;
      const px = cx + Math.cos(a) * r;
      const py = cy - R * 0.1 + Math.sin(a) * r * 0.8;
      if (py < gy - 40 * u) stars.push({ x: px, y: py });
    }

    // Pedestal.
    const base = Skia.PathBuilder.Make();
    const bt = baseTop + R * 0.02;
    const bb = baseTop + baseH;
    base.moveTo(cx - R * 0.66, bt);
    base.lineTo(cx + R * 0.66, bt);
    base.cubicTo(cx + R * 0.72, bt + baseH * 0.35, cx + R * 0.98, bt + baseH * 0.55, cx + R * 1.0, bb);
    base.lineTo(cx - R * 1.0, bb);
    base.cubicTo(cx - R * 0.98, bt + baseH * 0.55, cx - R * 0.72, bt + baseH * 0.35, cx - R * 0.66, bt);
    base.close();

    const arc = Skia.PathBuilder.Make();
    arc.addArc({ x: cx - R + 5, y: cy - R + 5, width: (R - 5) * 2, height: (R - 5) * 2 }, 118, 70);
    const arc2 = Skia.PathBuilder.Make();
    arc2.addArc({ x: cx - R + 4, y: cy - R + 4, width: (R - 4) * 2, height: (R - 4) * 2 }, 296, 48);

    const clipC = Skia.PathBuilder.Make();
    clipC.addCircle(cx, cy, R);
    const win = Skia.PathBuilder.Make();
    win.addRect({ x: cx - 33 * u, y: gy - 17 * u, width: 8 * u, height: 8 * u });

    return { clipC: clipC.build(), win: win.build(), trees: trees.build(), caps: caps.build(), cabin: cabin.build(), roofSnow: roofSnow.build(), hills: hills.build(), door: door.build(), stars, base: base.build(), arc: arc.build(), arc2: arc2.build(), bt, bb };
  }, [R, cx, cy, gy, u, baseTop, baseH]);

  const flat = StyleSheet.flatten([{ width: W, height: H }, style]) as ViewStyle;
  const flakeBase = Math.max(1.2, size / 140);
  const wood = "#3a2519";
  const gold = "#d9b25a";

  return (
    <View style={flat}>
      <Animated.View
        style={[{ width: W, height: H, transformOrigin: "50% 92%" }, wrap]}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
      >
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          {/* contact shadow */}
          <Oval x={cx - R * 1.12} y={art.bb - R * 0.06} width={R * 2.24} height={R * 0.24} color="rgba(0,0,0,0.5)">
            <Blur blur={7} />
          </Oval>

          {/* pedestal */}
          <Path path={art.base}>
            <LinearGradient start={vec(cx - R, 0)} end={vec(cx + R, 0)} colors={[mix(wood, "#000000", 0.4), mix(wood, "#ffffff", 0.16), wood, mix(wood, "#000000", 0.55)]} positions={[0, 0.3, 0.6, 1]} />
          </Path>
          <Path path={art.base} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.08)" />
          <Group>
            <Oval x={cx - R * 0.98} y={art.bb - R * 0.07} width={R * 1.96} height={R * 0.1} color={gold} opacity={0.9}>
              <LinearGradient start={vec(cx - R, 0)} end={vec(cx + R, 0)} colors={[mix(gold, "#000000", 0.4), "#fff1c2", gold, mix(gold, "#000000", 0.45)]} positions={[0, 0.3, 0.6, 1]} />
            </Oval>
            {/* brass plaque */}
            <Oval x={cx - R * 0.2} y={art.bt + baseH * 0.42} width={R * 0.4} height={R * 0.12} color={gold} opacity={0.85} />
          </Group>
          {/* collar */}
          <Oval x={cx - R * 0.7} y={art.bt - R * 0.07} width={R * 1.4} height={R * 0.14} color={gold}>
            <LinearGradient start={vec(cx - R * 0.7, 0)} end={vec(cx + R * 0.7, 0)} colors={[mix(gold, "#000000", 0.45), "#fff1c2", gold, mix(gold, "#000000", 0.5)]} positions={[0, 0.3, 0.62, 1]} />
          </Oval>

          {/* inside the water */}
          <Group clip={art.clipC}>
            <Circle c={vec(cx, cy)} r={R}>
              <LinearGradient start={vec(0, cy - R)} end={vec(0, gy)} colors={["#101f3d", "#25497c", "#7fb0d8"]} positions={[0, 0.58, 1]} />
            </Circle>
            <Points points={art.stars} mode="points" style="stroke" strokeCap="round" strokeWidth={1.6 * u} color="rgba(255,255,255,0.8)" />
            <Circle c={vec(cx + R * 0.42, cy - R * 0.45)} r={R * 0.2} color="rgba(255,243,214,0.35)">
              <Blur blur={R * 0.1} />
            </Circle>
            <Circle c={vec(cx + R * 0.42, cy - R * 0.45)} r={R * 0.085} color="#fff3d6" />
            <Path path={art.hills} color={mix(sceneColor, "#7da3c9", 0.42)} />
            <Path path={art.trees} color={sceneColor} />
            <Path path={art.cabin} color={sceneColor} />
            <Path path={art.door} color="rgba(0,0,0,0.45)" />
            {/* warm window */}
            <Circle c={vec(cx - 29 * u, gy - 13 * u)} r={18 * u}>
              <RadialGradient c={vec(cx - 29 * u, gy - 13 * u)} r={18 * u} colors={["rgba(255,196,110,0.55)", "rgba(255,196,110,0)"]} />
            </Circle>
            <Path path={art.win} color="#ffd58a" />
            <Path path={art.caps} color={snowColor} opacity={0.92} />
            <Path path={art.roofSnow} color={snowColor} style="stroke" strokeWidth={3.4 * u} strokeJoin="round" strokeCap="round" />

            {/* drift (also the ground) */}
            <Path path={pile}>
              <LinearGradient start={vec(0, gy - R * 0.3)} end={vec(0, gy + R * 0.45)} colors={[snowColor, mix(snowColor, "#7aa0cc", 0.55)]} />
            </Path>

            {/* flakes */}
            <Points points={ptsA} mode="points" style="stroke" strokeCap="round" strokeWidth={flakeBase * 0.95} color={snowColor} opacity={0.55} />
            <Points points={ptsB} mode="points" style="stroke" strokeCap="round" strokeWidth={flakeBase * 1.5} color={snowColor} opacity={0.85} />
            <Points points={ptsC} mode="points" style="stroke" strokeCap="round" strokeWidth={flakeBase * 2.2} color={snowColor} />

            {/* depth: the water is a little darker toward the edge */}
            <Circle c={vec(cx, cy)} r={R}>
              <RadialGradient c={vec(cx, cy)} r={R} colors={["rgba(0,0,0,0)", "rgba(0,0,0,0)", rgba(glassColor, 0.26)]} positions={[0, 0.74, 1]} />
            </Circle>
          </Group>

          {/* glass */}
          <Circle c={vec(cx, cy)} r={R} style="stroke" strokeWidth={2.2}>
            <LinearGradient start={vec(cx - R, cy - R)} end={vec(cx + R, cy + R)} colors={[rgba(glassColor, 0.95), rgba(glassColor, 0.25), rgba(glassColor, 0.7)]} />
          </Circle>
          <Circle c={vec(cx, cy)} r={R - 3} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.1)" />
          <Group transform={[{ rotate: -0.62 }]} origin={vec(cx - R * 0.42, cy - R * 0.55)}>
            <Oval x={cx - R * 0.42 - R * 0.3} y={cy - R * 0.55 - R * 0.1} width={R * 0.6} height={R * 0.2} color="rgba(255,255,255,0.5)">
              <Blur blur={4} />
            </Oval>
          </Group>
          <Path path={art.arc} style="stroke" strokeWidth={3.4} strokeCap="round" color="rgba(255,255,255,0.55)">
            <Blur blur={1.2} />
          </Path>
          <Path path={art.arc2} style="stroke" strokeWidth={2.4} strokeCap="round" color={rgba(glassColor, 0.5)}>
            <Blur blur={1.4} />
          </Path>
          <Circle c={vec(cx - R * 0.66, cy - R * 0.28)} r={2.4} color="rgba(255,255,255,0.8)" />
        </Canvas>
      </Animated.View>
    </View>
  );
}
