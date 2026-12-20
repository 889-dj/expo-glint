import { useEffect, useMemo, useRef, type ComponentRef } from "react";
import { Platform, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Circle,
  Fill,
  Group,
  LinearGradient,
  matchFont,
  Path,
  RadialGradient,
  Skia,
  Text as SkText,
  vec,
  type SkFont,
} from "@shopify/react-native-skia";
import {
  Easing,
  cancelAnimation,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * InkReveal — tap anywhere and an ink drop lands at your finger and bleeds
 * outward in an organic, irregular blob (wobbling edge, a few finger-like
 * tendrils, a darker wet rim), revealing the next theme underneath. Tap again
 * and the old theme bleeds back in from the new touch point.
 *
 * Both layers are drawn in Skia (background, art, text), so the blob can be a
 * real clip mask. No image shaders, so it runs on web too.
 *
 * Dependencies: react-native-reanimated, @shopify/react-native-skia
 */

export type InkTheme = {
  /** One colour, or two for a soft top-to-bottom gradient. */
  background: string | [string, string];
  title: string;
  subtitle?: string;
  /** Text colour. */
  textColor?: string;
  /** Little illustration above the title. */
  art?: "sun" | "moon" | "none";
};

export type InkRevealProps = {
  /** The theme shown first. */
  from?: InkTheme;
  /** The theme revealed by the first tap. */
  to?: InkTheme;
  /** How long the ink takes to spread, in ms. */
  duration?: number;
  /** Colour of the wet ink edge. */
  color?: string;
  /** Called after each tap with the new state (true = `to` is showing). */
  onReveal?: (revealed: boolean) => void;
  width?: number;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
};

const DEFAULT_FROM: InkTheme = {
  background: ["#fff6e0", "#ffd7a1"],
  title: "Daybreak",
  subtitle: "tap anywhere to drop ink",
  textColor: "#3b2410",
  art: "sun",
};
const DEFAULT_TO: InkTheme = {
  background: ["#120f2b", "#2e1f5e"],
  title: "Midnight",
  subtitle: "tap again to bleed back",
  textColor: "#ebe6ff",
  art: "moon",
};

const TAU = Math.PI * 2;
const SEGMENTS = 128;

function smooth(x: number, e0: number, e1: number) {
  "worklet";
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
}

// A closed, wobbling blob centred on (ox, oy). Radius per angle is layered sine
// harmonics plus gaussian bumps (tendrils) that shoot out mid-spread and are
// swallowed again as the blob closes in on the card edges.
function blobPath(ox: number, oy: number, p: number, w: number, h: number, seed: number) {
  "worklet";
  const b = Skia.PathBuilder.Make();
  if (p <= 0.0005) return b.build();
  const far = Math.max(Math.hypot(ox, oy), Math.hypot(w - ox, oy), Math.hypot(ox, h - oy), Math.hypot(w - ox, h - oy));
  const R = (far * 1.34) * p + 3;
  const amp = 0.35 + 0.65 * smooth(p, 0, 0.3);
  const tk = smooth(p, 0.02, 0.45) * (1 - smooth(p, 0.5, 0.95));

  const ang: number[] = [];
  const wid: number[] = [];
  const len: number[] = [];
  for (let k = 0; k < 5; k++) {
    ang.push((k / 5) * TAU + 0.9 * Math.sin(seed * 1.3 + k * 2.1));
    wid.push(0.12 + 0.06 * (0.5 + 0.5 * Math.sin(seed + k * 1.7)));
    len.push(0.3 + 0.24 * (0.5 + 0.5 * Math.sin(seed * 2.2 + k * 3.3)));
  }
  for (let j = 0; j < 7; j++) {
    ang.push((j / 7) * TAU + 2 * Math.sin(seed * 0.7 + j * 1.9));
    wid.push(0.045 + 0.02 * Math.sin(seed * 3 + j));
    len.push(0.12 + 0.08 * (0.5 + 0.5 * Math.sin(seed * 1.9 + j * 2.7)));
  }

  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const th = (i / SEGMENTS) * TAU;
    const noise =
      1 +
      amp *
        (0.11 * Math.sin(3 * th + seed * 1.7 + 1.5 * p) +
          0.07 * Math.sin(5 * th + seed * 2.9 - 2 * p) +
          0.045 * Math.sin(8 * th + seed * 4.1 + 3 * p) +
          0.025 * Math.sin(13 * th + seed * 5.3));
    let bump = 1;
    for (let k = 0; k < ang.length; k++) {
      const d = Math.atan2(Math.sin(th - ang[k]), Math.cos(th - ang[k]));
      const q = d / wid[k];
      bump += len[k] * tk * Math.exp(-q * q);
    }
    const r = R * noise * bump;
    xs.push(ox + Math.cos(th) * r);
    ys.push(oy + Math.sin(th) * r);
  }
  // Smooth closed curve through edge midpoints.
  const n = SEGMENTS;
  b.moveTo((xs[0] + xs[1]) / 2, (ys[0] + ys[1]) / 2);
  for (let i = 1; i <= n; i++) {
    const a = i % n;
    const c = (i + 1) % n;
    b.quadTo(xs[a], ys[a], (xs[a] + xs[c]) / 2, (ys[a] + ys[c]) / 2);
  }
  b.close();
  return b.build();
}

function ringPath(ox: number, oy: number, p: number, w: number, h: number, seed: number) {
  "worklet";
  return blobPath(ox, oy, p, w, h, seed);
}

type Fonts = { title: SkFont; sub: SkFont };

function makeFonts(w: number, themes: InkTheme[]): Fonts {
  const family = Platform.select({ ios: "Helvetica Neue", default: "sans-serif" }) as string;
  let size = 46;
  let font = matchFont({ fontFamily: family, fontSize: size, fontWeight: "bold" });
  for (const t of themes) {
    while (size > 22 && font.measureText(t.title).width > w - 48) {
      size -= 2;
      font = matchFont({ fontFamily: family, fontSize: size, fontWeight: "bold" });
    }
  }
  return { title: font, sub: matchFont({ fontFamily: family, fontSize: 15, fontWeight: "normal" }) };
}

const STARS = Array.from({ length: 22 }, (_, i) => {
  const s = Math.sin(i * 91.7) * 43758.5453;
  const t = Math.sin(i * 12.9898 + 4.1) * 23421.631;
  return { x: s - Math.floor(s), y: t - Math.floor(t), r: 0.8 + ((i * 7) % 5) * 0.35, o: 0.35 + ((i * 3) % 6) * 0.1 };
});

function SunArt({ cx, cy }: { cx: number; cy: number }) {
  const rays = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      const r0 = 60;
      const r1 = i % 2 ? 72 : 84;
      b.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      b.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    }
    return b.build();
  }, [cx, cy]);
  return (
    <>
      <Circle cx={cx} cy={cy} r={150}>
        <RadialGradient c={vec(cx, cy)} r={150} colors={["rgba(255,184,64,0.5)", "rgba(255,184,64,0)"]} />
      </Circle>
      <Path path={rays} style="stroke" strokeWidth={3} strokeCap="round" color="#f59e0b" opacity={0.8} />
      <Circle cx={cx} cy={cy} r={46}>
        <LinearGradient start={vec(cx, cy - 46)} end={vec(cx, cy + 46)} colors={["#ffe08a", "#ff9a3c"]} />
      </Circle>
    </>
  );
}

function MoonArt({ cx, cy, w, h }: { cx: number; cy: number; w: number; h: number }) {
  return (
    <>
      {STARS.map((s, i) => (
        <Circle key={i} cx={s.x * w} cy={s.y * h * 0.55} r={s.r} color="#fff" opacity={s.o} />
      ))}
      <Circle cx={cx} cy={cy} r={140}>
        <RadialGradient c={vec(cx, cy)} r={140} colors={["rgba(167,139,250,0.45)", "rgba(167,139,250,0)"]} />
      </Circle>
      <Circle cx={cx} cy={cy} r={46}>
        <LinearGradient start={vec(cx - 30, cy - 40)} end={vec(cx + 30, cy + 40)} colors={["#fbf8ec", "#bdb6e6"]} />
      </Circle>
      <Circle cx={cx - 14} cy={cy - 10} r={9} color="#6d63a8" opacity={0.28} />
      <Circle cx={cx + 16} cy={cy + 12} r={12} color="#6d63a8" opacity={0.24} />
      <Circle cx={cx + 8} cy={cy - 22} r={5} color="#6d63a8" opacity={0.26} />
    </>
  );
}

function ThemeLayer({ theme, w, h, fonts }: { theme: InkTheme; w: number; h: number; fonts: Fonts }) {
  const bg = Array.isArray(theme.background) ? theme.background : [theme.background, theme.background];
  const text = theme.textColor ?? "#111";
  const tw = fonts.title.measureText(theme.title).width;
  const sw = theme.subtitle ? fonts.sub.measureText(theme.subtitle).width : 0;
  const cx = w / 2;
  const cy = h * 0.32;
  return (
    <>
      <Fill>
        <LinearGradient start={vec(0, 0)} end={vec(w * 0.35, h)} colors={bg} />
      </Fill>
      {theme.art === "sun" ? <SunArt cx={cx} cy={cy} /> : null}
      {theme.art === "moon" ? <MoonArt cx={cx} cy={cy} w={w} h={h} /> : null}
      <SkText x={(w - tw) / 2} y={h * 0.68} text={theme.title} font={fonts.title} color={text} />
      {theme.subtitle ? (
        <SkText x={(w - sw) / 2} y={h * 0.68 + 30} text={theme.subtitle} font={fonts.sub} color={text} opacity={0.65} />
      ) : null}
    </>
  );
}

type InkLayerProps = {
  theme: InkTheme;
  w: number;
  h: number;
  fonts: Fonts;
  p: SharedValue<number>;
  ox: SharedValue<number>;
  oy: SharedValue<number>;
  seed: SharedValue<number>;
  ink: string;
};

// `theme` drawn only inside the blob, plus the wet ink rim around it.
function InkLayer({ theme, w, h, fonts, p, ox, oy, seed, ink }: InkLayerProps) {
  const blob = useDerivedValue(() => blobPath(ox.value, oy.value, p.value, w, h, seed.value));
  const rim = useDerivedValue(() => ringPath(ox.value, oy.value, p.value, w, h, seed.value));
  const fade = useDerivedValue(() => 1 - smooth(p.value, 0.72, 1));
  const pool = useDerivedValue(() => 0.3 * (1 - smooth(p.value, 0.72, 1)));
  return (
    <>
      <Group clip={blob}>
        <ThemeLayer theme={theme} w={w} h={h} fonts={fonts} />
        {/* pigment pooling just inside the edge */}
        <Path path={rim} style="stroke" strokeWidth={30} color={ink} opacity={pool}>
          <Blur blur={11} />
        </Path>
      </Group>
      <Path path={rim} style="stroke" strokeWidth={18} color={ink} opacity={fade}>
        <Blur blur={9} />
      </Path>
      <Path path={rim} style="stroke" strokeWidth={3.4} color={ink} opacity={fade} />
      <Path path={rim} style="stroke" strokeWidth={1.1} color="rgba(255,255,255,0.35)" opacity={fade} />
    </>
  );
}

export function InkReveal({
  from = DEFAULT_FROM,
  to = DEFAULT_TO,
  duration = 1500,
  color = "#1b1038",
  onReveal,
  width = 300,
  height = 400,
  borderRadius = 28,
  style,
}: InkRevealProps) {
  const w = width;
  const h = height;
  const fonts = useMemo(() => makeFonts(w, [from, to]), [w, from, to]);

  // Forward blob (reveals `to`) and backward blob (re-covers with `from`).
  const fp = useSharedValue(0);
  const fx = useSharedValue(w / 2);
  const fy = useSharedValue(h / 2);
  const fs = useSharedValue(1);
  const bp = useSharedValue(0);
  const bx = useSharedValue(w / 2);
  const by = useSharedValue(h / 2);
  const bs = useSharedValue(2);

  const rootRef = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef({ x: 0, y: 0 });
  const g = useRef({ x: 0, y: 0, sx: 0, sy: 0, moved: 0, revealed: false, busy: false });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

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

  const trigger = (lx: number, ly: number) => {
    const d = g.current;
    if (d.busy) return;
    d.busy = true;
    const x = Math.min(Math.max(lx, 0), w);
    const y = Math.min(Math.max(ly, 0), h);
    const cfg = { duration, easing: Easing.bezier(0.22, 0.6, 0.3, 1) };
    if (!d.revealed) {
      // hidden state is "from" everywhere, so clearing the back blob changes nothing visible
      cancelAnimation(bp);
      bp.value = 0;
      fx.value = x;
      fy.value = y;
      fs.value = 1 + Math.random() * 60;
      fp.value = 0;
      fp.value = withTiming(1, cfg);
    } else {
      cancelAnimation(bp);
      bx.value = x;
      by.value = y;
      bs.value = 1 + Math.random() * 60;
      bp.value = 0;
      bp.value = withTiming(1, cfg);
    }
    d.revealed = !d.revealed;
    onReveal?.(d.revealed);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      d.busy = false;
    }, duration + 60);
  };

  const onStart = (e: GestureResponderEvent) => {
    measure();
    const p = point(e);
    const d = g.current;
    d.sx = d.x = p.x ?? 0;
    d.sy = d.y = p.y ?? 0;
    d.moved = 0;
  };
  const onMove = (e: GestureResponderEvent) => {
    const p = point(e);
    const d = g.current;
    if (p.x === null || p.y === null) return;
    d.x = p.x;
    d.y = p.y;
    d.moved = Math.max(d.moved, Math.abs(p.x - d.sx) + Math.abs(p.y - d.sy));
  };
  const onEnd = () => {
    const d = g.current;
    if (d.moved > 14) return;
    trigger(d.sx - origin.current.x, d.sy - origin.current.y);
  };

  return (
    <View
      ref={rootRef}
      onLayout={measure}
      style={[{ width: w, height: h, borderRadius, overflow: "hidden" }, style]}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
    >
      <Canvas style={StyleSheet.flatten([StyleSheet.absoluteFill])} pointerEvents="none">
        <ThemeLayer theme={from} w={w} h={h} fonts={fonts} />
        <InkLayer theme={to} w={w} h={h} fonts={fonts} p={fp} ox={fx} oy={fy} seed={fs} ink={color} />
        <InkLayer theme={from} w={w} h={h} fonts={fonts} p={bp} ox={bx} oy={by} seed={bs} ink={color} />
      </Canvas>
    </View>
  );
}
