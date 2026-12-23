import { isValidElement, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import {
  Platform,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Blur, Canvas, Group, LinearGradient, Path, Skia } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  cancelAnimation,
  makeMutable,
  useAnimatedStyle,
  useDerivedValue,
    withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * PageCurl — a book page turn. Drag (or swipe) the page leftwards and it curls
 * over like real paper: a cylinder-shaded roll, the paper's back side, a shadow
 * on the page below and a darkening on the page being revealed. Let go past
 * halfway (or flick) and it carries on curling off the page; otherwise it
 * unrolls back. Swipe right (or tap the left edge) to turn back.
 *
 * Pure geometry + Skia gradients, no image shaders, runs on web too.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia, expo-haptics
 */

export type PageCurlPage = { title?: string; body?: string; color?: string };

export type PageCurlProps = {
  /** Pages: your own React nodes, or `{ title, body, color }` objects. */
  pages?: (ReactNode | PageCurlPage)[];
  width?: number;
  height?: number;
  borderRadius?: number;
  initialPage?: number;
  /** Radius of the paper roll, in px. */
  curlRadius?: number;
  /** How much of the next page edge is already curled at rest, in px. */
  peek?: number;
  /** Colour of the paper's back side. */
  backColor?: string;
  /** Background of custom (ReactNode) pages. */
  paperColor?: string;
  onPage?: (index: number) => void;
  /** Haptic feedback when a page has turned over. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const DEFAULT_PAGES: PageCurlPage[] = [
  { title: "The Quiet Hour", body: "Before the town wakes, the harbour keeps its own counsel. Gulls trade rumours over the nets.", color: "#f7f1e3" },
  { title: "Salt & Lamplight", body: "Every window along the quay holds a small yellow sun, and each one is waiting for a boat.", color: "#e6eedc" },
  { title: "Low Tide", body: "The sea steps back and leaves its pockets turned out: glass, rope, one blue button.", color: "#f6e1d9" },
  { title: "A Letter Home", body: "Tell them the lighthouse still turns. Tell them it still remembers every name it has warned.", color: "#dde9f3" },
  { title: "The Last Page", body: "Close the book gently. The story will keep, the way tides do.", color: "#f2e5c6" },
];

const PI = Math.PI;

// ---- geometry (all worklets) -------------------------------------------------
//
// Page coordinates: origin top-left, x right, y down (the container frame).
// The fold has a unit normal n = (cos phi, sin phi) pointing from the flat part
// towards the curled part, and a tangent t = (-sin phi, cos phi). Every point p
// gets (u, v) = (n.p, t.p). The tangent line of the roll sits at u = a, and
// L = umax - a is the paper length that is lifted (measured along n).
//   d = u - a                : unrolled distance from the tangent line
//   d <= 0                   : flat, untouched
//   0 < d < pi*r             : on the cylinder, screen u = a + r*sin(d/r)
//   d > pi*r                 : lying flat on top, mirrored: u = a + pi*r - d
// The front is visible for d < pi*r/2, the back of the paper beyond that.

function radiusAt(L: number, R: number) {
  "worklet";
  return Math.min(R, 6 + L * 0.16);
}

function uMaxAt(cs: number, sn: number, W: number, H: number) {
  "worklet";
  return Math.max(0, W * cs, H * sn, W * cs + H * sn);
}

type Geo = { a: number; r: number; c: number; S: number; umax: number; cs: number; sn: number; phi: number; L: number };

function geom(L: number, phi: number, W: number, H: number, R: number): Geo {
  "worklet";
  const cs = Math.cos(phi);
  const sn = Math.sin(phi);
  const umax = uMaxAt(cs, sn, W, H);
  const Lc = Math.max(L, 0);
  const r = radiusAt(Lc, R);
  const a = umax - Lc;
  const th = Lc / r;
  const c = a + r * Math.sin(Math.min(th, PI));
  const S = a + r * Math.sin(Math.min(th, PI / 2));
  return { a, r, c, S, umax, cs, sn, phi, L: Lc };
}

// Where a page point ends up on screen for the state (L, phi).
function mapPoint(L: number, phi: number, W: number, H: number, R: number, x: number, y: number) {
  "worklet";
  const g = geom(L, phi, W, H, R);
  const u = g.cs * x + g.sn * y;
  const v = -g.sn * x + g.cs * y;
  const d = u - g.a;
  let u2 = u;
  if (d > 0) u2 = d <= PI * g.r ? g.a + g.r * Math.sin(d / g.r) : g.a + PI * g.r - d;
  return { x: g.cs * u2 - g.sn * v, y: g.sn * u2 + g.cs * v };
}

// Fold state for a finger (fx, fy) dragging the grabbed corner p0 = (W, py0):
// the fold is the perpendicular bisector of the corner's original and current
// position, with the roll taking up the slack.
function foldFromFinger(fx: number, fy: number, py0: number, W: number, H: number, R: number, Lmax: number) {
  "worklet";
  const dxp = W - fx;
  const dyp = py0 - fy;
  let phi = Math.atan2(dyp, Math.max(dxp, 0) + 10);
  phi = Math.min(Math.max(phi, -0.9), 0.9);
  const cs = Math.cos(phi);
  const sn = Math.sin(phi);
  const umax = uMaxAt(cs, sn, W, H);
  const u0 = cs * W + sn * py0;
  const uf = cs * fx + sn * fy;
  const extra = umax - u0;
  let L0 = 0;
  if (uf < u0) {
    let lo = 0;
    let hi = Lmax * 1.5;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      const r = radiusAt(mid + extra, R);
      const e = mid <= PI * r ? u0 - mid + r * Math.sin(mid / r) : u0 - 2 * mid + PI * r;
      if (e > uf) lo = mid;
      else hi = mid;
    }
    L0 = (lo + hi) / 2;
  }
  return { L: Math.min(L0 + extra, Lmax), phi };
}

// Page rectangle in (u, v) space.
function rectUV(cs: number, sn: number, W: number, H: number): number[] {
  "worklet";
  const xs = [0, W, W, 0];
  const ys = [0, 0, H, H];
  const out: number[] = [];
  for (let i = 0; i < 4; i++) out.push(xs[i] * cs + ys[i] * sn, -xs[i] * sn + ys[i] * cs);
  return out;
}

// Sutherland-Hodgman against the line u = c.
function clipU(pts: number[], c: number, keepGreater: boolean): number[] {
  "worklet";
  const out: number[] = [];
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = pts[i * 2];
    const ay = pts[i * 2 + 1];
    const bx = pts[j * 2];
    const by = pts[j * 2 + 1];
    const da = keepGreater ? ax - c : c - ax;
    const db = keepGreater ? bx - c : c - bx;
    if (da >= 0) out.push(ax, ay);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
    }
  }
  return out;
}

// Insert points along long edges so the cylinder mapping bends them smoothly.
function subdivide(pts: number[], step: number): number[] {
  "worklet";
  const out: number[] = [];
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = pts[i * 2];
    const ay = pts[i * 2 + 1];
    const bx = pts[j * 2];
    const by = pts[j * 2 + 1];
    out.push(ax, ay);
    const k = Math.min(Math.floor(Math.abs(bx - ax) / step), 14);
    for (let m = 1; m <= k; m++) {
      const t = m / (k + 1);
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t);
    }
  }
  return out;
}

// mode 0: wrap onto the cylinder, 1: mirror flat on top, 2: as is. Output in screen px.
function polyPath(pts: number[], mode: number, g: Geo) {
  "worklet";
  const b = Skia.PathBuilder.Make();
  if (pts.length >= 6) {
    for (let i = 0; i < pts.length; i += 2) {
      const u = pts[i];
      const v = pts[i + 1];
      const u2 = mode === 0 ? g.a + g.r * Math.sin((u - g.a) / g.r) : mode === 1 ? g.a + PI * g.r - (u - g.a) : u;
      const x = g.cs * u2 - g.sn * v;
      const y = g.sn * u2 + g.cs * v;
      if (i === 0) b.moveTo(x, y);
      else b.lineTo(x, y);
    }
    b.close();
  }
  return b.build();
}

function along(g: Geo, u: number) {
  "worklet";
  return { x: g.cs * u, y: g.sn * u };
}

function bandLen(g: Geo) {
  "worklet";
  return 36 + g.r * 2.4;
}

// Shading of the roll: sampled from the back side's normal, seen from above
// with the light up and to the left. Position 0 is the top of the roll, 1 the
// silhouette edge.
const ARC = (() => {
  const pos: number[] = [];
  const shade: string[] = [];
  const spec: string[] = [];
  const ll = Math.hypot(-0.45, 0.9);
  const lx = -0.45 / ll;
  const lz = 0.9 / ll;
  const hl = Math.hypot(lx, lz + 1);
  const hx = lx / hl;
  const hz = (lz + 1) / hl;
  const N = 10;
  for (let k = 0; k <= N; k++) {
    const th = PI - (k / N) * (PI / 2);
    const nx = Math.sin(th);
    const nz = -Math.cos(th);
    const diff = Math.max(0, nx * lx + nz * lz);
    const sh = 0.44 * Math.pow(1 - diff, 1.5);
    const sp = 0.55 * Math.pow(Math.max(0, nx * hx + nz * hz), 12);
    pos.push(k === 0 ? 0 : k === N ? 1 : Math.sin(th));
    shade.push(`rgba(20,14,8,${sh.toFixed(3)})`);
    spec.push(`rgba(255,255,255,${sp.toFixed(3)})`);
  }
  return { pos, shade, spec };
})();

// ---- page layer ---------------------------------------------------------------

type LayerProps = {
  W: number;
  H: number;
  R: number;
  lend: number;
  L: SharedValue<number>;
  psi: SharedValue<number>;
  back: string;
  curl: boolean;
  children: ReactNode;
};

function PageLayer({ W, H, R, lend, L, psi, back, curl, children }: LayerProps) {
  const BOX = Math.hypot(W, H) * 2;
  const geo = useDerivedValue(() => geom(L.value, psi.value, W, H, R));
  const gone = useDerivedValue(() => (L.value >= lend && Math.abs(psi.value) < 0.03 ? 1 : 0));

  const shapes = useDerivedValue(() => {
    const g = geo.value;
    const pts = rectUV(g.cs, g.sn, W, H);
    const step = Math.max(g.r / 4, 1.5);
    let arc = clipU(pts, g.a + (PI * g.r) / 2, true);
    arc = clipU(arc, g.a + PI * g.r, false);
    const flap = clipU(pts, g.a + PI * g.r, true);
    let band = clipU(pts, g.S, true);
    band = clipU(band, g.S + bandLen(g), false);
    return {
      arc: polyPath(subdivide(arc, step), 0, g),
      flap: polyPath(flap, 1, g),
      band: polyPath(band, 2, g),
    };
  });
  const arcP = useDerivedValue(() => shapes.value.arc);
  const flapP = useDerivedValue(() => shapes.value.flap);
  const bandP = useDerivedValue(() => shapes.value.band);

  const arcS = useDerivedValue(() => along(geo.value, geo.value.a));
  const arcE = useDerivedValue(() => along(geo.value, geo.value.a + geo.value.r));
  const flapS = useDerivedValue(() => along(geo.value, geo.value.a));
  const flapE = useDerivedValue(() => {
    const g = geo.value;
    return along(g, g.a + PI * g.r - Math.max(g.L, 40));
  });
  const bandS = useDerivedValue(() => along(geo.value, geo.value.S));
  const bandE = useDerivedValue(() => along(geo.value, geo.value.S + bandLen(geo.value)));
  const lift = useDerivedValue(() => Math.min(1, L.value / 16));

  // Flat front: the page content is clipped to the half-plane u < c by a
  // rotated, overflow-hidden box with a counter-rotated copy of the content.
  const flatWrap = useAnimatedStyle(() => {
    const g = geo.value;
    const vc = -g.sn * (W / 2) + g.cs * (H / 2);
    const m = g.c - BOX / 2;
    return {
      opacity: gone.value ? 0 : 1,
      left: g.cs * m - g.sn * vc - BOX / 2,
      top: g.sn * m + g.cs * vc - BOX / 2,
      transform: [{ rotate: `${g.phi}rad` }],
    };
  });
  const flatInner = useAnimatedStyle(() => {
    const g = geo.value;
    const uc = g.cs * (W / 2) + g.sn * (H / 2);
    return {
      left: uc - g.c + BOX - W / 2,
      top: BOX / 2 - H / 2,
      transform: [{ rotate: `${-g.phi}rad` }],
    };
  });

  // The lifted flap: the page mirrored about the line u = a + pi*r/2, clipped
  // to u < a. Drawn as the back of the paper with the front print faintly
  // showing through, mirrored.
  const flapWrap = useAnimatedStyle(() => {
    const g = geo.value;
    const vc = -g.sn * (W / 2) + g.cs * (H / 2);
    const m = g.a - BOX / 2;
    return {
      opacity: !gone.value && g.L > PI * g.r + 0.5 ? 1 : 0,
      left: g.cs * m - g.sn * vc - BOX / 2,
      top: g.sn * m + g.cs * vc - BOX / 2,
      transform: [{ rotate: `${g.phi}rad` }],
    };
  });
  const flapInner = useAnimatedStyle(() => {
    const g = geo.value;
    const uc = g.cs * (W / 2) + g.sn * (H / 2);
    return {
      left: g.a + PI * g.r - uc + BOX - W / 2,
      top: BOX / 2 - H / 2,
      transform: [{ scaleX: -1 }, { rotate: `${-g.phi}rad` }],
    };
  });
  const canvasStyle = useAnimatedStyle(() => ({ opacity: gone.value ? 0 : 1 }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={[styles.wrap, { width: BOX, height: BOX }, flatWrap]}>
        <Animated.View style={[styles.inner, { width: W, height: H }, flatInner]}>{children}</Animated.View>
      </Animated.View>
      {curl ? (
        <>
          <Animated.View style={[StyleSheet.absoluteFill, canvasStyle]}>
            <Canvas style={StyleSheet.flatten(StyleSheet.absoluteFill)} pointerEvents="none">
              {/* the page being revealed darkens next to the roll */}
              <Path path={bandP} opacity={lift}>
                <LinearGradient
                  start={bandS}
                  end={bandE}
                  colors={["rgba(10,6,2,0.42)", "rgba(10,6,2,0.2)", "rgba(10,6,2,0.06)", "rgba(10,6,2,0)"]}
                  positions={[0, 0.22, 0.6, 1]}
                />
              </Path>
              {/* soft cast shadow of the lifted flap on the page below */}
              <Group transform={[{ translateX: -6 }, { translateY: 5 }]} opacity={lift}>
                <Path path={flapP} color="#000" opacity={0.34}>
                  <Blur blur={9} />
                </Path>
              </Group>
            </Canvas>
          </Animated.View>
          <Animated.View style={[styles.wrap, { width: BOX, height: BOX }, flapWrap]}>
            <Animated.View style={[styles.flap, { width: W, height: H, backgroundColor: back }, flapInner]}>
              <View style={styles.ghost}>{children}</View>
            </Animated.View>
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, canvasStyle]}>
            <Canvas style={StyleSheet.flatten(StyleSheet.absoluteFill)} pointerEvents="none">
              <Path path={flapP}>
                <LinearGradient
                  start={flapS}
                  end={flapE}
                  colors={["rgba(20,14,8,0.06)", "rgba(255,255,255,0)", "rgba(255,255,255,0.2)"]}
                  positions={[0, 0.3, 1]}
                />
              </Path>
              {/* the roll: base paper, shading, specular band */}
              <Path path={arcP} color={back} />
              <Path path={arcP}>
                <LinearGradient start={arcS} end={arcE} colors={ARC.shade} positions={ARC.pos} />
              </Path>
              <Path path={arcP}>
                <LinearGradient start={arcS} end={arcE} colors={ARC.spec} positions={ARC.pos} />
              </Path>
            </Canvas>
          </Animated.View>
        </>
      ) : null}
    </View>
  );
}

// ---- page faces ---------------------------------------------------------------

function isSpec(p: unknown): p is PageCurlPage {
  return typeof p === "object" && p !== null && !isValidElement(p) && !Array.isArray(p);
}

const SERIF = Platform.select({ ios: "Georgia", default: "serif" });

function PageFace({ page, index, total, paper }: { page: ReactNode | PageCurlPage; index: number; total: number; paper: string }) {
  if (!isSpec(page)) {
    return <View style={[styles.face, { backgroundColor: paper }]}>{page}</View>;
  }
  return (
    <View style={[styles.face, { backgroundColor: page.color ?? paper, padding: 26 }]}>
      <Text style={styles.eyebrow}>{`CHAPTER ${String(index + 1).padStart(2, "0")}`}</Text>
      {page.title ? <Text style={styles.title}>{page.title}</Text> : null}
      <View style={styles.rule} />
      {page.body ? <Text style={styles.body}>{page.body}</Text> : null}
      <Text style={styles.folio}>{`${index + 1} / ${total}`}</Text>
    </View>
  );
}

// ---- component ----------------------------------------------------------------

export function PageCurl({
  pages: pagesProp,
  width = 300,
  height = 420,
  borderRadius = 6,
  initialPage = 0,
  curlRadius = 24,
  peek = 30,
  backColor = "#eee8d8",
  paperColor = "#f7f1e3",
  onPage,
  haptics = true,
  style,
}: PageCurlProps) {
  const buzz = useHaptics(haptics);
  const pages = pagesProp && pagesProp.length > 0 ? pagesProp : DEFAULT_PAGES;
  const n = pages.length;
  const W = width;
  const H = height;
  const R = curlRadius;
  const LEND = W + R + 10 + 0.06 * H;
  const restOf = (i: number) => (i < n - 1 ? peek : 0);

  const [index, setIndex] = useState(() => Math.min(Math.max(initialPage, 0), n - 1));
  const indexRef = useRef(index);
  const first = useRef(index);

  const Ls = useMemo(
    () => pages.map((_, i) => makeMutable(i < first.current ? LEND : i === first.current ? (i < n - 1 ? peek : 0) : 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [n, LEND],
  );
  const Ps = useMemo(
    () => pages.map(() => makeMutable(0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [n],
  );

  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef({ x: 0, y: 0 });
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const g = useRef({
    active: false,
    busy: false,
    sx: 0,
    sy: 0,
    x: 0,
    y: 0,
    t: 0,
    vx: 0,
    mode: 0, // 0 undecided, 1 forward drag, 2 back drag
    py0: 0,
    f0x: 0,
    f0y: 0,
    q: 0,
    moved: 0,
    t0: 0,
  });

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
    },
    [],
  );

  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.current = timers.current.filter((t) => t !== id);
      fn();
    }, ms);
    timers.current.push(id);
  };

  const measure = () => {
    rootRef.current?.measureInWindow((x, y) => {
      origin.current = { x, y };
    });
  };

  const point = (e: GestureResponderEvent) => {
    const ne = e.nativeEvent as unknown as {
      pageX?: number;
      pageY?: number;
      touches?: { pageX?: number; pageY?: number; clientX?: number; clientY?: number }[];
      changedTouches?: { pageX?: number; pageY?: number; clientX?: number; clientY?: number }[];
    };
    const t = ne.touches?.[0] ?? ne.changedTouches?.[0];
    const x = ne.pageX ?? t?.pageX ?? t?.clientX;
    const y = ne.pageY ?? t?.pageY ?? t?.clientY;
    return { x: typeof x === "number" ? x : null, y: typeof y === "number" ? y : null };
  };

  // A page falling over: it gathers speed off the finger, then eases to a stop.
  const turnEase = Easing.bezier(0.3, 0.45, 0.35, 1);

  const finishForward = (i: number) => {
    const d = g.current;
    if (i >= n - 1) return;
    d.busy = true;
    const Lv = Ls[i];
    const dur = Math.min(Math.max(420 + (LEND - Lv.value) * 0.75, 540), 900);
    Lv.value = withTiming(LEND, { duration: dur, easing: turnEase });
    Ps[i].value = withTiming(0, { duration: dur * 0.75, easing: Easing.out(Easing.cubic) });
    later(() => {
      d.busy = false;
      buzz("light");
      indexRef.current = i + 1;
      setIndex(i + 1);
      onPage?.(i + 1);
      Ls[i + 1].value = withTiming(restOf(i + 1), { duration: 420, easing: Easing.out(Easing.cubic) });
    }, dur + 30);
  };

  const finishBack = (i: number) => {
    // i = the page that curls back in (index - 1)
    const d = g.current;
    d.busy = true;
    const Lv = Ls[i];
    const dur = Math.min(Math.max(420 + (Lv.value - restOf(i)) * 0.7, 540), 900);
    indexRef.current = i;
    setIndex(i);
    onPage?.(i);
    Lv.value = withTiming(restOf(i), { duration: dur, easing: turnEase });
    Ps[i].value = withTiming(0, { duration: dur * 0.75, easing: Easing.out(Easing.cubic) });
    if (i + 1 < n) Ls[i + 1].value = withTiming(0, { duration: 260 });
    later(() => {
      d.busy = false;
      buzz("light");
    }, dur + 30);
  };

  const settle = (i: number) => {
    // unroll back to rest
    const cfg = { damping: 22, stiffness: 150, mass: 1, overshootClamping: true };
    Ls[i].value = withSpring(restOf(i), cfg);
    Ps[i].value = withSpring(0, cfg);
  };

  const onStart = (e: GestureResponderEvent) => {
    measure();
    const d = g.current;
    const p = point(e);
    if (d.busy || p.x === null || p.y === null) {
      d.active = false;
      return;
    }
    const i = indexRef.current;
    cancelAnimation(Ls[i]);
    cancelAnimation(Ps[i]);
    d.active = true;
    d.sx = d.x = p.x;
    d.sy = d.y = p.y;
    d.t = d.t0 = Date.now();
    d.vx = 0;
    d.mode = 0;
    d.moved = 0;
    d.q = 0;
    // The grabbed point is the page corner at the touch height; the finger
    // moves it from wherever it currently is drawn.
    d.py0 = Math.min(Math.max(p.y - origin.current.y, H * 0.12), H);
    const f0 = mapPoint(Ls[i].value, Ps[i].value, W, H, R, W, d.py0);
    d.f0x = f0.x;
    d.f0y = f0.y;
  };

  const onMove = (e: GestureResponderEvent) => {
    const d = g.current;
    if (!d.active) return;
    const p = point(e);
    if (p.x === null || p.y === null) return;
    const i = indexRef.current;
    const now = Date.now();
    const dt = Math.max(now - d.t, 1);
    d.vx = d.vx * 0.6 + ((p.x - d.x) / dt) * 0.4;
    d.x = p.x;
    d.y = p.y;
    d.t = now;
    const dx = p.x - d.sx;
    const dy = p.y - d.sy;
    d.moved = Math.max(d.moved, Math.abs(dx) + Math.abs(dy));

    if (d.mode === 0) {
      if (Math.abs(dx) < 6) return;
      if (dx > 0 && i > 0) {
        d.mode = 2;
        cancelAnimation(Ls[i - 1]);
        cancelAnimation(Ps[i - 1]);
      } else {
        d.mode = 1;
      }
    }

    if (d.mode === 1) {
      const s = foldFromFinger(d.f0x + dx, d.f0y + dy * 0.9, d.py0, W, H, R, LEND);
      Ps[i].value = s.phi;
      Ls[i].value = i < n - 1 ? s.L : 34 * Math.tanh(s.L / 34);
    } else if (d.mode === 2) {
      const q = Math.min(Math.max(dx / (W * 0.75), 0), 1);
      d.q = q;
      const fe = -W - 2 * R - 30;
      const fr = mapPoint(restOf(i - 1), 0, W, H, R, W, d.py0).x;
      const s = foldFromFinger(fe + (fr - fe) * q, d.py0 + dy * 0.7, d.py0, W, H, R, LEND);
      Ps[i - 1].value = s.phi;
      Ls[i - 1].value = s.L;
    }
  };

  const onEnd = () => {
    const d = g.current;
    if (!d.active) return;
    d.active = false;
    const i = indexRef.current;

    if (d.mode === 0) {
      // tap: edges turn the page
      const lx = d.sx - origin.current.x;
      if (d.moved < 10 && Date.now() - d.t0 < 400) {
        if (lx > W * 0.6 && i < n - 1) {
          finishForward(i);
          return;
        }
        if (lx < W * 0.4 && i > 0) {
          Ls[i - 1].value = LEND;
          Ps[i - 1].value = 0;
          finishBack(i - 1);
          return;
        }
      }
      settle(i);
      return;
    }

    if (d.mode === 1) {
      const geo = geom(Ls[i].value, Ps[i].value, W, H, R);
      const flickLeft = d.vx < -0.5 && Ls[i].value > restOf(i) + 8;
      if (i < n - 1 && (geo.a < W * 0.5 || flickLeft) && !(d.vx > 0.6)) finishForward(i);
      else settle(i);
      return;
    }

    // back drag
    if (d.q > 0.3 || d.vx > 0.5) {
      finishBack(i - 1);
    } else {
      Ls[i - 1].value = withTiming(LEND, { duration: 340, easing: Easing.in(Easing.cubic) });
      Ps[i - 1].value = withTiming(0, { duration: 340 });
    }
  };

  // Window of mounted layers: next (bottom), current, previous (top, hidden
  // until you turn back).
  const win: number[] = [];
  if (index + 1 < n) win.push(index + 1);
  win.push(index);
  if (index - 1 >= 0) win.push(index - 1);

  return (
    <View
      ref={rootRef}
      onLayout={measure}
      style={[{ width: W, height: H, borderRadius, overflow: "hidden" }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onTouchCancel={onEnd}
    >
      {win.map((i) => (
        <PageLayer key={i} W={W} H={H} R={R} lend={LEND} L={Ls[i]} psi={Ps[i]} back={backColor} curl={i <= index}>
          <PageFace page={pages[i]} index={i} total={n} paper={paperColor} />
        </PageLayer>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", overflow: "hidden" },
  inner: { position: "absolute" },
  flap: { position: "absolute", overflow: "hidden" },
  ghost: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, opacity: 0.3 },
  face: { flex: 1 },
  eyebrow: { color: "rgba(60,40,20,0.5)", fontSize: 11, fontWeight: "700", letterSpacing: 3, marginBottom: 14 },
  title: { color: "#2a1d12", fontSize: 31, lineHeight: 36, fontWeight: "700", fontFamily: SERIF, letterSpacing: -0.4 },
  rule: { height: 2, width: 34, backgroundColor: "rgba(60,40,20,0.35)", marginVertical: 18, borderRadius: 1 },
  body: { color: "#4a3a2a", fontSize: 16, lineHeight: 25, fontFamily: SERIF },
  folio: {
    position: "absolute",
    bottom: 20,
    left: 26,
    color: "rgba(60,40,20,0.45)",
    fontSize: 12,
    letterSpacing: 1.5,
    fontWeight: "600",
  },
});
