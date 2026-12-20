import { useMemo, useState } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { BlurMask, Canvas, Group, LinearGradient, Path, RadialGradient, Skia, vec } from "@shopify/react-native-skia";
import type { SkPath } from "@shopify/react-native-skia";
import Animated, { useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";

/**
 * WaterDrops — rain on a window. Droplets sit on the glass, then start to slide,
 * merge with any drop they meet and leave a trail of tiny beads. Each drop is a
 * little lens: it shows an upside-down, magnified copy of the content behind it.
 * Tap the glass to add a drop.
 *
 * Each drop is an organic Skia path (flattened blob at rest, teardrop while
 * sliding) with a dark rim, caustic crescent, window-shaped specular highlight
 * and a contact shadow. Merging drops tween into one body.
 *
 * The refraction is faked (no shaders): `children` is rendered once as the
 * background and once more inside each drop, so it also works on web. Keep
 * `children` static, and keep `maxDrops` modest since each slot is another copy.
 * Touches go to the glass, not to `children`.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type WaterDropsProps = {
  /** The scene seen through the glass. Rendered `maxDrops + 1` times. */
  children?: React.ReactNode;
  /** Most drops on the glass at once (each is one extra copy of children). */
  maxDrops?: number;
  /** How strongly drops magnify what is behind them. */
  magnify?: number;
  /** Flip the picture inside each drop, like real water. */
  invert?: boolean;
  /** Radius of the biggest drops, in px. */
  maxRadius?: number;
  /** New drops per second falling by themselves. 0 = tap only. */
  rain?: number;
  /** Drops on the glass at the start. */
  initial?: number;
  /** Colour of trails and highlights. */
  tint?: string;
  style?: StyleProp<ViewStyle>;
};

type Drop = {
  on: boolean;
  x: number;
  y: number;
  /** target radius */
  r: number;
  /** displayed radius, eases toward r (grow-in, merge swell) */
  rd: number;
  vy: number;
  /** seconds until it next starts sliding */
  wait: number;
  /** seconds left in the current slide */
  run: number;
  push: number;
  drift: number;
  trail: number;
  /** smoothed 0..1 elongation (teardrop amount) */
  e: number;
  /** merge: displayed centre offset easing to 0 */
  ox: number;
  oy: number;
  /** merge wobble amount and phase */
  jig: number;
  ph: number;
  /** absorbed drop ghost: offset from head, radius, remaining 1..0 */
  gdx: number;
  gdy: number;
  gr: number;
  gt: number;
  /** last trail point, for the wet streak */
  lx: number;
  ly: number;
  /** outline wobble seeds */
  s1: number;
  s2: number;
  s3: number;
};
type Bead = { x: number; y: number; r: number; x0: number; y0: number };

const MAX_BEADS = 320;
const BASE_R = 30; // everything is drawn in a BASE_R unit space, then scaled
const TAU = Math.PI * 2;

const blank = (): Drop => ({
  on: false, x: 0, y: 0, r: 0, rd: 0, vy: 0, wait: 0, run: 0, push: 0, drift: 0, trail: 0,
  e: 0, ox: 0, oy: 0, jig: 0, ph: 0, gdx: 0, gdy: 0, gr: 0, gt: 0, lx: -1, ly: -1, s1: 0, s2: 0, s3: 0,
});

function spawn(d: Drop, x: number, y: number, r: number) {
  "worklet";
  d.on = true;
  d.x = x;
  d.y = y;
  d.r = r;
  d.rd = r * 0.3;
  d.vy = 0;
  d.wait = 0.3 + Math.random() * 2.2;
  d.run = 0;
  d.push = 0;
  d.drift = 0;
  d.trail = 0;
  d.e = 0;
  d.ox = 0;
  d.oy = 0;
  d.jig = 0;
  d.ph = 0;
  d.gt = 0;
  d.lx = -1;
  d.ly = -1;
  d.s1 = Math.random() * TAU;
  d.s2 = Math.random() * TAU;
  d.s3 = Math.random() * TAU;
}

/** Head ellipse radii and tail length, in px. Flattened at rest, teardrop when sliding. */
function geom(d: Drop) {
  "worklet";
  const r = d.rd;
  const j = d.jig * Math.cos(d.ph);
  return {
    rx: r * (1.05 - 0.1 * d.e + 0.12 * j),
    ry: r * (0.93 + 0.1 * d.e - 0.12 * j),
    tail: r * 0.8 * d.e,
  };
}

/** Closed organic outline (BASE_R units, centred on the head), shifted by dx,dy. */
function blob(d: Drop, dx: number, dy: number): SkPath {
  "worklet";
  const p = Skia.PathBuilder.Make();
  if (!d.on || d.rd < 0.5) return p.build();
  const g = geom(d);
  const u = BASE_R / d.rd;
  const e = d.e;
  const N = 18;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < N; i++) {
    const th = (i / N) * TAU;
    const c = Math.cos(th);
    const s = Math.sin(th);
    const up = Math.max(0, -s);
    const wob = 1 + (0.035 * Math.sin(2 * th + d.s1) + 0.025 * Math.sin(3 * th + d.s2) + 0.014 * Math.sin(5 * th + d.s3)) * (1 - 0.6 * e);
    const px = g.rx * c * wob * (1 - 0.5 * e * up * up);
    const py = s < 0 ? -g.ry * up * (1 + (g.tail / g.ry) * up * up * up) * wob : g.ry * s * wob;
    xs.push(px * u + dx);
    ys.push(py * u + dy);
  }
  p.moveTo(xs[0], ys[0]);
  for (let i = 0; i < N; i++) {
    const i0 = (i + N - 1) % N;
    const i1 = i;
    const i2 = (i + 1) % N;
    const i3 = (i + 2) % N;
    p.cubicTo(
      xs[i1] + (xs[i2] - xs[i0]) / 6, ys[i1] + (ys[i2] - ys[i0]) / 6,
      xs[i2] - (xs[i3] - xs[i1]) / 6, ys[i2] - (ys[i3] - ys[i1]) / 6,
      xs[i2], ys[i2],
    );
  }
  p.close();
  return p.build();
}

/** Window-like highlight: a short thick arc near the top-left rim, or a faint one bottom-right. */
function specArc(d: Drop, main: boolean): SkPath {
  "worklet";
  const p = Skia.PathBuilder.Make();
  if (!d.on || d.rd < 3) return p.build();
  const g = geom(d);
  const u = BASE_R / d.rd;
  const k = main ? 0.64 : 0.7;
  const rx = g.rx * u * k;
  const ry = g.ry * u * k;
  const cy = main ? 0 : 0;
  p.addArc(Skia.XYWHRect(-rx, cy - ry, rx * 2, ry * 2), main ? 202 : 28, main ? 58 : 40);
  return p.build();
}

function ghostCircle(d: Drop): SkPath {
  "worklet";
  const p = Skia.PathBuilder.Make();
  if (!d.on || d.gt <= 0) return p.build();
  const u = BASE_R / Math.max(d.rd, 1);
  const t = d.gt * d.gt * (3 - 2 * d.gt);
  p.addCircle(d.gdx * u * t, d.gdy * u * t, Math.max(d.gr * u * t * 0.9, 0.1));
  return p.build();
}

function ghostNeck(d: Drop): SkPath {
  "worklet";
  const p = Skia.PathBuilder.Make();
  if (!d.on || d.gt <= 0) return p.build();
  const u = BASE_R / Math.max(d.rd, 1);
  const t = d.gt * d.gt * (3 - 2 * d.gt);
  p.moveTo(0, 0);
  p.lineTo(d.gdx * u * t, d.gdy * u * t);
  return p.build();
}

type SlotProps = {
  index: number;
  drops: SharedValue<Drop[]>;
  children?: React.ReactNode;
  w: number;
  h: number;
  k: number;
};

/** The refracted copy of children, clipped to the drop's head ellipse (just inside its outline). */
function Slot({ index, drops, children, w, h, k }: SlotProps) {
  const slot = useAnimatedStyle(() => {
    const d = drops.value[index];
    if (!d || !d.on || d.rd < 1) return { opacity: 0, transform: [{ translateX: -999 }, { translateY: -999 }] };
    const g = geom(d);
    return {
      opacity: 1,
      transform: [
        { translateX: d.x + d.ox - BASE_R },
        { translateY: d.y + d.oy - BASE_R },
        { scaleX: (g.rx * 0.96) / BASE_R },
        { scaleY: (g.ry * 0.96) / BASE_R },
      ],
    };
  });
  const inner = useAnimatedStyle(() => {
    const d = drops.value[index];
    if (!d || !d.on || d.rd < 1) return { transform: [{ scale: 1 }] };
    const g = geom(d);
    // Counter the slot scale so the zoom is `k` in screen terms.
    const kx = k / ((g.rx * 0.96) / BASE_R);
    const ky = k / ((g.ry * 0.96) / BASE_R);
    const cx = w / 2;
    const cy = h / 2;
    const px = d.x + d.ox;
    const py = d.y + d.oy;
    return {
      transform: [
        { translateX: BASE_R - cx - kx * (px - cx) },
        { translateY: BASE_R - cy - ky * (py - cy) },
        { scaleX: kx },
        { scaleY: ky },
      ],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.slot, slot]}>
      <Animated.View style={[{ width: w, height: h }, inner]}>{children}</Animated.View>
    </Animated.View>
  );
}

const WHITE0 = "rgba(255,255,255,0)";

function DropShine({ index, drops, tint }: { index: number; drops: SharedValue<Drop[]>; tint: string }) {
  const R = BASE_R;
  const transform = useDerivedValue(() => {
    const d = drops.value[index];
    if (!d || !d.on || d.rd < 1) return [{ translateX: -999 }, { translateY: -999 }, { scale: 0 }];
    return [{ translateX: d.x + d.ox }, { translateY: d.y + d.oy }, { scale: d.rd / BASE_R }];
  });
  const outline = useDerivedValue(() => blob(drops.value[index], 0, 0));
  const shifted = useDerivedValue(() => blob(drops.value[index], -R * 0.26, -R * 0.3));
  const spec = useDerivedValue(() => specArc(drops.value[index], true));
  const spec2 = useDerivedValue(() => specArc(drops.value[index], false));
  const gCircle = useDerivedValue(() => ghostCircle(drops.value[index]));
  const gNeck = useDerivedValue(() => ghostNeck(drops.value[index]));
  // Strokes keep a readable pixel width even when the drop is tiny.
  const rimW = useDerivedValue(() => {
    const d = drops.value[index];
    return d && d.rd > 1 ? (Math.max(1.5, d.rd * 0.11) * 2 * R) / d.rd : 1;
  });
  const hairW = useDerivedValue(() => {
    const d = drops.value[index];
    return d && d.rd > 1 ? (1.1 * R) / d.rd : 1;
  });
  const specW = useDerivedValue(() => {
    const d = drops.value[index];
    return d && d.rd > 1 ? (Math.max(1.6, d.rd * 0.13) * R) / d.rd : 1;
  });
  const neckW = useDerivedValue(() => {
    const d = drops.value[index];
    if (!d || d.gt <= 0) return 0;
    const t = d.gt * d.gt * (3 - 2 * d.gt);
    return (d.gr * t * 1.1 * R) / Math.max(d.rd, 1);
  });
  const shadowT = useDerivedValue(() => [{ translateX: R * 0.06 }, { translateY: R * 0.17 }]);
  const dot = useDerivedValue(() => {
    const d = drops.value[index];
    const p = Skia.PathBuilder.Make();
    if (d && d.on && d.rd > 3) {
      const g = geom(d);
      const u = R / d.rd;
      p.addCircle(-g.rx * u * 0.36, -g.ry * u * 0.2, Math.max(R * 0.03, 0.7 * R / d.rd));
    }
    return p.build();
  });

  return (
    <Group transform={transform}>
      {/* contact shadow on the glass, outside the drop only */}
      <Group clip={outline} invertClip>
        <Group transform={shadowT}>
          <Path path={outline} color="rgba(0,0,0,0.42)">
            <BlurMask blur={R * 0.16} style="normal" />
          </Path>
        </Group>
      </Group>

      {/* an absorbed drop flowing in (merge) */}
      <Path path={gNeck} style="stroke" strokeWidth={neckW} strokeCap="round" color="rgba(210,230,255,0.16)" />
      <Path path={gCircle} color="rgba(210,230,255,0.2)" />
      <Path path={gCircle} style="stroke" strokeWidth={1.4} color="rgba(0,0,0,0.35)" />

      <Group clip={outline}>
        {/* body: faint cool tint, darker toward the edge */}
        <Path path={outline}>
          <RadialGradient
            c={vec(-R * 0.08, -R * 0.12)}
            r={R * 1.15}
            colors={["rgba(190,215,255,0.07)", "rgba(190,215,255,0.04)", "rgba(0,8,24,0.42)"]}
            positions={[0, 0.58, 1]}
          />
        </Path>
        {/* caustic: bright crescent opposite the light */}
        <Group clip={shifted} invertClip>
          <Path path={outline}>
            <LinearGradient start={vec(R * 0.7, R * 0.8)} end={vec(-R * 0.1, -R * 0.1)} colors={[tint, "rgba(255,255,255,0.12)", WHITE0]} positions={[0, 0.4, 1]} />
            <BlurMask blur={1.2} style="normal" />
          </Path>
        </Group>
        {/* dark rim, heaviest on the side away from the light */}
        <Path path={outline} style="stroke" strokeWidth={rimW}>
          <LinearGradient start={vec(-R, -R)} end={vec(R, R)} colors={["rgba(0,0,0,0.28)", "rgba(0,0,0,0.5)", "rgba(0,0,0,0.82)"]} positions={[0, 0.5, 1]} />
          <BlurMask blur={0.7} style="normal" />
        </Path>
        {/* faint secondary highlight, bottom-right */}
        <Path path={spec2} style="stroke" strokeWidth={specW} strokeCap="round" color="rgba(255,255,255,0.3)">
          <BlurMask blur={0.8} style="normal" />
        </Path>
      </Group>

      {/* thin light line just outside the lit-from-below edge */}
      <Group clip={outline} invertClip>
        <Path path={outline} style="stroke" strokeWidth={hairW}>
          <LinearGradient start={vec(-R, -R)} end={vec(R, R)} colors={["rgba(255,255,255,0.05)", "rgba(255,255,255,0.28)"]} />
        </Path>
      </Group>

      {/* bright window-shaped specular, top-left */}
      <Path path={spec} style="stroke" strokeWidth={specW} strokeCap="round" color="rgba(255,255,255,0.96)" />
      <Path path={dot} color="rgba(255,255,255,0.9)" />
    </Group>
  );
}

type Layers = { body: SkPath; hi: SkPath; lo: SkPath; lines: SkPath };

/** Tiny beads: round body, a dark lower edge, a bright pinpoint. Plus wet streaks between trail points. */
function beadLayers(bs: Bead[]): Layers {
  "worklet";
  const body = Skia.PathBuilder.Make();
  const hi = Skia.PathBuilder.Make();
  const lo = Skia.PathBuilder.Make();
  const lines = Skia.PathBuilder.Make();
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (b.x0 >= 0) {
      lines.moveTo(b.x0, b.y0);
      lines.lineTo(b.x, b.y);
    }
    if (b.r > 0) {
      body.addCircle(b.x, b.y, b.r);
      lo.addCircle(b.x + b.r * 0.15, b.y + b.r * 0.22, b.r * 0.92);
      hi.addCircle(b.x - b.r * 0.3, b.y - b.r * 0.35, Math.max(b.r * 0.28, 0.35));
    }
  }
  return { body: body.build(), hi: hi.build(), lo: lo.build(), lines: lines.build() };
}

type PathProp = SkPath | SharedValue<SkPath>;

function BeadView({ body, hi, lo, lines }: { body: PathProp; hi: PathProp; lo: PathProp; lines: PathProp }) {
  return (
    <>
      <Path path={lines} style="stroke" strokeWidth={1.5} strokeCap="round" color="rgba(255,255,255,0.045)" />
      <Path path={lines} style="stroke" strokeWidth={0.6} strokeCap="round" color="rgba(255,255,255,0.1)" />
      <Path path={body} color="rgba(215,232,255,0.14)" />
      <Path path={lo} style="stroke" strokeWidth={0.7} color="rgba(0,0,0,0.4)" />
      <Path path={hi} color="rgba(255,255,255,0.85)" />
    </>
  );
}

function TrailBeads({ beads }: { beads: SharedValue<Bead[]> }) {
  const all = useDerivedValue(() => beadLayers(beads.value));
  const body = useDerivedValue(() => all.value.body);
  const hi = useDerivedValue(() => all.value.hi);
  const lo = useDerivedValue(() => all.value.lo);
  const lines = useDerivedValue(() => all.value.lines);
  return <BeadView body={body} hi={hi} lo={lo} lines={lines} />;
}

/** Static mist: tiny beads scattered over the glass. */
function Mist({ w, h }: { w: number; h: number }) {
  const layers = useMemo(() => {
    let seed = 1337;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const bs: Bead[] = [];
    const n = Math.min(220, Math.round((w * h) / 2600));
    for (let i = 0; i < n; i++) bs.push({ x: rnd() * w, y: rnd() * h, r: 0.6 + rnd() * rnd() * 1.9, x0: -1, y0: -1 });
    return beadLayers(bs);
  }, [w, h]);
  return <BeadView {...layers} />;
}

export function WaterDrops({
  children,
  maxDrops = 8,
  magnify = 1.7,
  invert = true,
  maxRadius = 26,
  rain = 0.35,
  initial = 5,
  tint = "rgba(255,255,255,0.55)",
  style,
}: WaterDropsProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const drops = useSharedValue<Drop[]>(Array.from({ length: maxDrops }, blank));
  const beads = useSharedValue<Bead[]>([]);
  const size = useSharedValue({ w: 0, h: 0 });
  const rainClock = useSharedValue(0);
  const k = invert ? -magnify : magnify;

  useFrameCallback((info) => {
    const { w, h } = size.value;
    if (w === 0) return;
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.04);
    const list = drops.value.slice();
    let bs = beads.value;
    let beadsChanged = false;
    const addBead = (x: number, y: number, r: number, x0: number, y0: number) => {
      if (!beadsChanged) {
        bs = bs.slice();
        beadsChanged = true;
      }
      bs.push({ x, y, r, x0, y0 });
      if (bs.length > MAX_BEADS) bs.shift();
    };

    if (rain > 0) {
      rainClock.value += dt * rain;
      if (rainClock.value >= 1) {
        rainClock.value -= 1;
        const free = list.findIndex((d) => !d.on);
        if (free >= 0) {
          const d = { ...list[free] };
          spawn(d, 12 + Math.random() * (w - 24), 12 + Math.random() * h * 0.6, 6 + Math.random() * maxRadius * 0.5);
          list[free] = d;
        }
      }
    }

    for (let i = 0; i < list.length; i++) {
      if (!list[i].on) continue;
      const d = { ...list[i] };
      list[i] = d;
      // Ease the visual state: size, merge offset, wobble, teardrop amount.
      d.rd += (d.r - d.rd) * Math.min(1, dt * 9);
      d.ox *= Math.max(0, 1 - dt * 10);
      d.oy *= Math.max(0, 1 - dt * 10);
      d.jig *= Math.max(0, 1 - dt * 4.5);
      d.ph += dt * 30;
      d.gt = Math.max(0, d.gt - dt / 0.3);
      d.e += (Math.min(1, Math.abs(d.vy) / 150) - d.e) * Math.min(1, dt * 7);
      // Sliding: heavier drops go faster. Smaller ones get a stop-start crawl.
      if (d.run > 0) {
        d.run -= dt;
        const g = 160 + d.r * 22;
        d.vy += (g * (d.r / maxRadius) + d.push) * dt;
        d.vy *= 1 - Math.min(dt * 2.4, 0.9);
        d.drift += (Math.random() - 0.5) * 60 * dt;
        d.drift *= 1 - Math.min(dt * 3, 0.9);
        d.x += d.drift * dt;
        d.y += d.vy * dt;
        // Leave beads behind, shrinking the drop a touch.
        d.trail += Math.abs(d.vy) * dt;
        if (d.trail > 5) {
          d.trail = 0;
          const bx = d.x + (Math.random() - 0.5) * 1.2;
          const by = d.y - d.r * 0.85;
          const bead = Math.random() < 0.4;
          addBead(bx, by, bead ? Math.max(d.r * (0.05 + Math.random() * 0.07), 0.8) : 0, d.lx, d.ly);
          d.lx = bx;
          d.ly = by;
          d.r = Math.max(d.r - 0.012 * d.r, 5);
        }
        if (d.run <= 0) {
          d.wait = 0.4 + Math.random() * 2.6;
        }
      } else {
        d.vy *= 1 - Math.min(dt * 8, 1);
        d.wait -= dt;
        if (d.wait <= 0) {
          d.run = 0.5 + Math.random() * 1.6;
          d.push = 40 + Math.random() * 160;
          d.vy = 20;
        }
      }
      if (d.y - d.r > h + 4 || d.x < -d.r - 4 || d.x > w + d.r + 4) d.on = false;
    }

    // Merge drops that touch: the bigger one swallows the smaller one.
    for (let i = 0; i < list.length; i++) {
      if (!list[i].on) continue;
      for (let j = i + 1; j < list.length; j++) {
        if (!list[i].on || !list[j].on) continue;
        const a = list[i];
        const b = list[j];
        if (Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.72) {
          const big = a.r >= b.r ? a : b;
          const small = big === a ? b : a;
          const m = { ...big };
          const area = big.r * big.r + small.r * small.r;
          m.ox = big.x - (big.x * big.r * big.r + small.x * small.r * small.r) / area;
          m.oy = big.y - (big.y * big.r * big.r + small.y * small.r * small.r) / area;
          m.gdx = small.x - big.x;
          m.gdy = small.y - big.y;
          m.gr = small.rd;
          m.gt = 1;
          m.jig = 1;
          m.ph = 0;
          m.lx = -1;
          m.x = (big.x * big.r * big.r + small.x * small.r * small.r) / area;
          m.y = (big.y * big.r * big.r + small.y * small.r * small.r) / area;
          m.r = Math.min(Math.sqrt(area), maxRadius * 1.15);
          m.vy = Math.max(big.vy, small.vy) + 40;
          m.run = Math.max(big.run, 0.9);
          m.push = Math.max(big.push, 120);
          list[big === a ? i : j] = m;
          list[big === a ? j : i] = { ...small, on: false };
        }
      }
    }

    drops.value = list;
    if (beadsChanged) beads.value = bs;
  });

  const onLayout = (e: { nativeEvent: { layout: { width: number; height: number } } }) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (size.value.w === 0) {
      const list = drops.value.slice();
      for (let i = 0; i < Math.min(initial, list.length); i++) {
        const d = blank();
        spawn(d, 20 + Math.random() * (w - 40), 20 + Math.random() * h * 0.7, 8 + Math.random() * (maxRadius - 8));
        list[i] = d;
      }
      drops.value = list;
    }
    size.value = { w, h };
    setBox({ w, h });
  };

  const tap = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    const list = drops.value.slice();
    let idx = list.findIndex((d) => !d.on);
    if (idx < 0) {
      // Glass is full: replace the smallest drop.
      idx = 0;
      for (let i = 1; i < list.length; i++) if (list[i].r < list[idx].r) idx = i;
    }
    const d = blank();
    spawn(d, x, y, maxRadius * (0.6 + Math.random() * 0.4));
    d.wait = 0.5;
    list[idx] = d;
    drops.value = list;
  };

  const slots = Array.from({ length: maxDrops }, (_, i) => i);

  return (
    <View style={[styles.root, style]} onLayout={onLayout} onTouchStart={tap}>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {children}
      </View>
      {box.w > 0 ? (
        <>
          {slots.map((i) => (
            <Slot key={i} index={i} drops={drops} w={box.w} h={box.h} k={k}>
              {children}
            </Slot>
          ))}
          <Canvas style={StyleSheet.flatten(StyleSheet.absoluteFill)} pointerEvents="none">
            <Mist w={box.w} h={box.h} />
            <TrailBeads beads={beads} />
            {slots.map((i) => (
              <DropShine key={i} index={i} drops={drops} tint={tint} />
            ))}
          </Canvas>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  slot: {
    position: "absolute",
    left: 0,
    top: 0,
    width: BASE_R * 2,
    height: BASE_R * 2,
    borderRadius: BASE_R,
    overflow: "hidden",
  },
});
