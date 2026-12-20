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
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * PageCurl — a book page turn. Drag (or swipe) the page leftwards and it curls
 * over like real paper: a cylinder-shaded roll, the paper's back side, a shadow
 * on the page below and a darkening on the page being revealed. Let go past
 * halfway (or flick) and it carries on curling off the page; otherwise it
 * unrolls back. Swipe right (or tap the left edge) to turn back.
 *
 * Pure geometry + Skia gradients, no image shaders, runs on web too.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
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
// Work in a frame rotated by `psi` (the fold tilts a little with your finger
// height). `u` runs across the fold, `v` along it. The page wraps a cylinder of
// radius r whose axis sits at u = a; s = u - a is the unrolled arc length.
//   0 < s < pi*r      : paper on the cylinder, screen u = a + r*sin(s/r)
//   s > pi*r          : back side lying flat, screen u = a - (s - pi*r)
//   front content shows for u < c, the back side is visible for s > pi*r/2

function radiusAt(L: number, R: number) {
  "worklet";
  return Math.min(R, 6 + L * 0.16);
}

function edgeAt(L: number, uMax: number, R: number) {
  "worklet";
  const r = radiusAt(L, R);
  const a = uMax - L;
  return L <= PI * r ? a + r * Math.sin(L / r) : a - (L - PI * r);
}

function uMaxAt(psi: number, W: number, H: number) {
  "worklet";
  return (W / 2) * Math.cos(psi) + (H / 2) * Math.abs(Math.sin(psi));
}

// Invert edgeAt by bisection (it is monotonic decreasing in L).
function solveL(e: number, uMax: number, R: number, Lmax: number) {
  "worklet";
  if (e >= uMax) return 0;
  let lo = 0;
  let hi = Lmax;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (edgeAt(mid, uMax, R) > e) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

type Geo = { a: number; r: number; c: number; S: number; xe: number; cs: number; sn: number; psi: number };

function geom(L: number, psi: number, W: number, H: number, R: number): Geo {
  "worklet";
  const cs = Math.cos(psi);
  const sn = Math.sin(psi);
  const uMax = uMaxAt(psi, W, H);
  const r = radiusAt(L, R);
  const a = uMax - L;
  const th = L / r;
  const c = a + r * Math.sin(Math.min(th, PI));
  const S = a + r * Math.sin(Math.min(th, PI / 2));
  const xe = L <= PI * r ? c : a - (L - PI * r);
  return { a, r, c, S, xe, cs, sn, psi };
}

function corners(cs: number, sn: number, W: number, H: number): number[] {
  "worklet";
  const xs = [-W / 2, W / 2, W / 2, -W / 2];
  const ys = [-H / 2, -H / 2, H / 2, H / 2];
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

// mode 0: wrap onto the cylinder, 1: reflect flat, 2: as is
function polyPath(pts: number[], mode: number, a: number, r: number) {
  "worklet";
  const b = Skia.PathBuilder.Make();
  if (pts.length >= 6) {
    for (let i = 0; i < pts.length; i += 2) {
      const u = pts[i];
      const v = pts[i + 1];
      const x = mode === 0 ? a + r * Math.sin((u - a) / r) : mode === 1 ? a - (u - a - PI * r) : u;
      if (i === 0) b.moveTo(x, v);
      else b.lineTo(x, v);
    }
    b.close();
  }
  return b.build();
}

const BIG = 2000;
function stripPath(x0: number, x1: number) {
  "worklet";
  const b = Skia.PathBuilder.Make();
  b.moveTo(x0, -BIG);
  b.lineTo(x1, -BIG);
  b.lineTo(x1, BIG);
  b.lineTo(x0, BIG);
  b.close();
  return b.build();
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
    const sh = 0.52 * Math.pow(1 - diff, 1.5);
    const sp = 0.6 * Math.pow(Math.max(0, nx * hx + nz * hz), 14);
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
  children: ReactNode;
};

function PageLayer({ W, H, R, lend, L, psi, back, children }: LayerProps) {
  const BOX = Math.hypot(W, H) * 2;
  const geo = useDerivedValue(() => geom(L.value, psi.value, W, H, R));

  const tf = useDerivedValue(() => [{ translateX: W / 2 }, { translateY: H / 2 }, { rotate: psi.value }]);

  const arcP = useDerivedValue(() => {
    const g = geo.value;
    let p = clipU(corners(g.cs, g.sn, W, H), g.a + (PI * g.r) / 2, true);
    p = clipU(p, g.a + PI * g.r, false);
    return polyPath(p, 0, g.a, g.r);
  });
  const flatP = useDerivedValue(() => {
    const g = geo.value;
    const p = clipU(corners(g.cs, g.sn, W, H), g.a + PI * g.r, true);
    return polyPath(p, 1, g.a, g.r);
  });
  const rightShadowP = useDerivedValue(() => stripPath(geo.value.S, geo.value.S + 96));
  const leftShadowP = useDerivedValue(() => stripPath(geo.value.xe - 30, geo.value.xe));

  const arcS = useDerivedValue(() => ({ x: geo.value.a, y: 0 }));
  const arcE = useDerivedValue(() => ({ x: geo.value.a + geo.value.r, y: 0 }));
  const flatS = useDerivedValue(() => ({ x: geo.value.a, y: 0 }));
  const flatE = useDerivedValue(() => ({ x: geo.value.xe, y: 0 }));
  const rsS = useDerivedValue(() => ({ x: geo.value.S, y: 0 }));
  const rsE = useDerivedValue(() => ({ x: geo.value.S + 96, y: 0 }));
  const lsS = useDerivedValue(() => ({ x: geo.value.xe, y: 0 }));
  const lsE = useDerivedValue(() => ({ x: geo.value.xe - 30, y: 0 }));
  const lift = useDerivedValue(() => Math.min(1, L.value / 22));

  // The page content is clipped to the half-plane u < c by a rotated,
  // overflow-hidden box with a counter-rotated copy of the content inside.
  const wrapStyle = useAnimatedStyle(() => {
    const g = geo.value;
    const mx = W / 2 + g.cs * g.c;
    const my = H / 2 + g.sn * g.c;
    const qx = mx - (g.cs * BOX) / 2;
    const qy = my - (g.sn * BOX) / 2;
    return {
      opacity: L.value >= lend ? 0 : 1,
      left: qx - BOX / 2,
      top: qy - BOX / 2,
      transform: [{ rotate: `${g.psi}rad` }],
    };
  });
  const innerStyle = useAnimatedStyle(() => {
    const g = geo.value;
    const mx = W / 2 + g.cs * g.c;
    const my = H / 2 + g.sn * g.c;
    const qx = mx - (g.cs * BOX) / 2;
    const qy = my - (g.sn * BOX) / 2;
    const dx = W / 2 - qx;
    const dy = H / 2 - qy;
    const lx = g.cs * dx + g.sn * dy;
    const ly = -g.sn * dx + g.cs * dy;
    return {
      left: BOX / 2 + lx - W / 2,
      top: BOX / 2 + ly - H / 2,
      transform: [{ rotate: `${-g.psi}rad` }],
    };
  });
  const canvasStyle = useAnimatedStyle(() => ({ opacity: L.value >= lend ? 0 : 1 }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Animated.View style={[styles.wrap, { width: BOX, height: BOX }, wrapStyle]}>
        <Animated.View style={[styles.inner, { width: W, height: H }, innerStyle]}>{children}</Animated.View>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, canvasStyle]}>
        <Canvas style={StyleSheet.flatten([StyleSheet.absoluteFill])} pointerEvents="none">
          <Group transform={tf}>
            {/* darkening on the page being revealed, next to the roll */}
            <Path path={rightShadowP} opacity={lift}>
              <LinearGradient start={rsS} end={rsE} colors={["rgba(10,6,2,0.55)", "rgba(10,6,2,0.18)", "rgba(10,6,2,0)"]} positions={[0, 0.35, 1]} />
            </Path>
            {/* shade on the page below, left of the lifted paper */}
            <Path path={leftShadowP} opacity={lift}>
              <LinearGradient start={lsS} end={lsE} colors={["rgba(10,6,2,0.34)", "rgba(10,6,2,0)"]} />
            </Path>
            <Group transform={[{ translateX: -7 }, { translateY: 5 }]} opacity={lift}>
              <Path path={flatP} color="#000" opacity={0.36}>
                <Blur blur={8} />
              </Path>
            </Group>
            {/* flat back side */}
            <Path path={flatP} color={back} />
            <Path path={flatP}>
              <LinearGradient
                start={flatS}
                end={flatE}
                colors={["rgba(20,14,8,0.14)", "rgba(255,255,255,0)", "rgba(255,255,255,0.22)"]}
                positions={[0, 0.4, 1]}
              />
            </Path>
            <Path path={flatP} style="stroke" strokeWidth={1} color="rgba(255,255,255,0.6)" />
            {/* the roll: base paper, shading, specular band */}
            <Path path={arcP} color={back} />
            <Path path={arcP}>
              <LinearGradient start={arcS} end={arcE} colors={ARC.shade} positions={ARC.pos} />
            </Path>
            <Path path={arcP}>
              <LinearGradient start={arcS} end={arcE} colors={ARC.spec} positions={ARC.pos} />
            </Path>
          </Group>
        </Canvas>
      </Animated.View>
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
  style,
}: PageCurlProps) {
  const pages = pagesProp && pagesProp.length > 0 ? pagesProp : DEFAULT_PAGES;
  const n = pages.length;
  const W = width;
  const H = height;
  const R = curlRadius;
  const LEND = W + 0.2 * H + R + 8;
  const restOf = (i: number) => (i < n - 1 ? peek : 0);

  const [index, setIndex] = useState(() => Math.min(Math.max(initialPage, 0), n - 1));
  const indexRef = useRef(index);
  const first = useRef(index);

  const Ls = useMemo(
    () => pages.map((_, i) => makeMutable(i < first.current ? LEND : i === first.current ? (i < n - 1 ? peek : 0) : 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [n, LEND],
  );
  const psi = useSharedValue(0);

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
    e0: 0,
    psiS: 0,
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

  const turnEase = Easing.bezier(0.25, 0.6, 0.35, 1);

  const finishForward = (i: number) => {
    const d = g.current;
    if (i >= n - 1) return;
    d.busy = true;
    const Lv = Ls[i];
    const dur = Math.min(Math.max(360 + (LEND - Lv.value) * 1.0, 460), 820);
    Lv.value = withTiming(LEND, { duration: dur, easing: turnEase });
    psi.value = withTiming(0, { duration: dur });
    later(() => {
      d.busy = false;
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
    const dur = Math.min(Math.max(360 + (Lv.value - restOf(i)) * 0.9, 460), 820);
    indexRef.current = i;
    setIndex(i);
    onPage?.(i);
    Lv.value = withTiming(restOf(i), { duration: dur, easing: turnEase });
    if (i + 1 < n) Ls[i + 1].value = withTiming(0, { duration: 260 });
    psi.value = withTiming(0, { duration: dur });
    later(() => {
      d.busy = false;
    }, dur + 30);
  };

  const settle = (i: number) => {
    // unroll back to rest
    const cfg = { damping: 20, stiffness: 170, mass: 0.9, overshootClamping: true };
    Ls[i].value = withSpring(restOf(i), cfg);
    psi.value = withTiming(0, { duration: 320 });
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
    cancelAnimation(psi);
    d.active = true;
    d.sx = d.x = p.x;
    d.sy = d.y = p.y;
    d.t = d.t0 = Date.now();
    d.vx = 0;
    d.mode = 0;
    d.moved = 0;
    d.psiS = psi.value;
    d.e0 = edgeAt(Ls[i].value, uMaxAt(psi.value, W, H), R);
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
    d.moved = Math.max(d.moved, Math.abs(dx) + Math.abs(p.y - d.sy));

    if (d.mode === 0) {
      if (Math.abs(dx) < 6) return;
      if (dx > 0 && i > 0) {
        d.mode = 2;
        cancelAnimation(Ls[i - 1]);
      } else {
        d.mode = 1;
      }
    }

    if (d.mode === 1) {
      const ly = p.y - origin.current.y;
      const target = Math.min(Math.max((ly - H / 2) / H, -0.5), 0.5) * 0.3;
      d.psiS += (target - d.psiS) * 0.3;
      psi.value = d.psiS;
      const uMax = uMaxAt(d.psiS, W, H);
      const raw = solveL(d.e0 + dx, uMax, R, LEND);
      Ls[i].value = i < n - 1 ? raw : 34 * Math.tanh(raw / 34);
    } else if (d.mode === 2) {
      const q = Math.min(Math.max(dx / (W * 0.8), 0), 1);
      d.q = q;
      const ly = p.y - origin.current.y;
      const target = Math.min(Math.max((ly - H / 2) / H, -0.5), 0.5) * 0.3;
      d.psiS += (target - d.psiS) * 0.3;
      psi.value = d.psiS;
      const uMax = uMaxAt(d.psiS, W, H);
      const eS = -3 * uMax - 4;
      const eR = edgeAt(restOf(i - 1), uMax, R);
      Ls[i - 1].value = solveL(eS + (eR - eS) * q, uMax, R, LEND);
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
          finishBack(i - 1);
          return;
        }
      }
      settle(i);
      return;
    }

    if (d.mode === 1) {
      const e = edgeAt(Ls[i].value, uMaxAt(psi.value, W, H), R);
      const flickLeft = d.vx < -0.55 && Ls[i].value > restOf(i) + 8;
      if (i < n - 1 && (e < 0 || flickLeft) && !(d.vx > 0.6)) finishForward(i);
      else settle(i);
      return;
    }

    // back drag
    if (d.q > 0.3 || d.vx > 0.5) {
      finishBack(i - 1);
    } else {
      Ls[i - 1].value = withTiming(LEND, { duration: 320, easing: Easing.in(Easing.cubic) });
      psi.value = withTiming(0, { duration: 320 });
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
        <PageLayer key={i} W={W} H={H} R={R} lend={LEND} L={Ls[i]} psi={psi} back={backColor}>
          <PageFace page={pages[i]} index={i} total={n} paper={paperColor} />
        </PageLayer>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", overflow: "hidden" },
  inner: { position: "absolute" },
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
