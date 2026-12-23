import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  PixelRatio,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, Fill, ImageShader, matchFont, Shader, Skia, type SkImage } from "@shopify/react-native-skia";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * CrumpleDelete — swipe a note sideways and it screws itself up into a ball of
 * paper under your finger. Let go and the ball is lobbed into a bin that only
 * appears while you crumple. The lid pops, the bin gulps, the rows close up.
 *  - Short swipe: the paper smooths back out and springs home.
 *  - Long (or fast) swipe: it is thrown away.
 *
 * The note is one continuous surface drawn by a Skia shader: sharp folds that
 * form in patches, light that follows each fold, the printed text folding along
 * with the paper, and a lumpy outline. Native only (needs image runtime shaders).
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated, expo-haptics
 */

export type CrumpleItem = { id: string; title: string; subtitle?: string; color?: string };

export type CrumpleDeleteProps = {
  /** Notes to show. The list is kept in state; `onDelete` tells you what went. */
  items?: readonly CrumpleItem[];
  onDelete?: (id: string) => void;
  /** Width of the list in px. */
  width?: number;
  rowHeight?: number;
  gap?: number;
  /** Total height. Defaults to the rows plus the bin. */
  height?: number;
  /** Size of the paper ball in px. */
  ballSize?: number;
  /** Swipe distance (px) that fully crumples the paper. */
  threshold?: number;
  paperColor?: string;
  inkColor?: string;
  mutedColor?: string;
  binColor?: string;
  /** Show a Restore button when the list is empty. */
  restorable?: boolean;
  restoreLabel?: string;
  /** Haptic feedback when a note is thrown and when it lands in the bin. */
  haptics?: boolean;
  style?: StyleProp<ViewStyle>;
};

const DEFAULT_ITEMS: CrumpleItem[] = [
  { id: "1", title: "Buy oat milk", subtitle: "Today · 6pm", color: "#f59e0b" },
  { id: "2", title: "Call mum", subtitle: "Sunday", color: "#ec4899" },
  { id: "3", title: "Renew passport", subtitle: "Before March", color: "#38bdf8" },
  { id: "4", title: "Water the plants", subtitle: "Every Friday", color: "#4ade80" },
];

const SKSL = `
uniform float2 size;
uniform float c;
uniform float R;
uniform float rad;
uniform float seed;
uniform shader paper;

float h21(float2 p) { p = fract(p * float2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(float2 p) {
  float2 i = floor(p); float2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = h21(i); float b = h21(i + float2(1.0, 0.0));
  float cc = h21(i + float2(0.0, 1.0)); float d = h21(i + float2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(cc, d, f.x), f.y);
}
float fbm(float2 p) {
  float s = 0.0; float a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; }
  return s;
}
// Sharp folds: the valleys of |noise|, stacked at a few scales.
float folds(float2 p) {
  float2 w = float2(vnoise(p * 0.7 + 3.1), vnoise(p * 0.7 + 9.7)) - 0.5;
  p += w * 2.2;
  float s = 0.0; float a = 0.55;
  for (int i = 0; i < 4; i++) {
    float n = 1.0 - abs(2.0 * vnoise(p) - 1.0);
    s += a * n * n;
    p = float2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8) * 2.15 + 5.3;
    a *= 0.42;
  }
  return s;
}
float sdRR(float2 p, float2 b, float r) {
  float2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, float2(0.0))) - r;
}

half4 main(float2 xy) {
  float2 p = xy - size * 0.5;
  float2 h0 = size * 0.5;
  float e = 1.0 - (1.0 - c) * (1.0 - c);
  float2 h = mix(h0, float2(R), e);

  // The outline goes from a rounded card to a lumpy ball.
  float ang = atan(p.y, p.x);
  float2 dir = float2(cos(ang), sin(ang));
  float lump = ((fbm(dir * 1.6 + seed) - 0.5) * 0.7 + (vnoise(dir * 4.0 + seed * 1.7) - 0.5) * 0.3) * R * e;
  float r = min(mix(rad, R, e), min(h.x, h.y));
  float sdf = sdRR(p, h, r) - lump;

  // Folds form in patches, not everywhere at once.
  float dl = vnoise(p * 0.04 + seed * 5.0) * 0.55;
  float amp = clamp((e - dl) / (1.0 - dl), 0.0, 1.0);
  amp = amp * amp * (3.0 - 2.0 * amp);

  // Light the height field of folds to get creases and planes.
  float2 fp = p / 19.0 + seed * 7.0;
  float e0 = 0.12;
  float f0 = folds(fp);
  float fx = folds(fp + float2(e0, 0.0));
  float fy = folds(fp + float2(0.0, e0));
  float2 grad = float2(fx - f0, fy - f0) / e0;
  float3 N = normalize(float3(-grad * 1.25 * amp, 1.0));
  float3 L = normalize(float3(-0.45, -0.55, 0.7));
  float shade = max(dot(N, L), 0.0) / L.z;
  shade *= 1.0 - 0.28 * amp * smoothstep(0.55, 0.0, f0);

  // Rounded-ball shading and a darker rim.
  float ao = smoothstep(-R * 0.9, 0.0, sdf);
  shade *= 1.0 - 0.38 * ao * e;
  shade *= 1.0 + (-p.x * 0.35 - p.y * 0.45) / R * 0.14 * e;

  // The printed note folds along with the surface.
  float2 q = p * (h0 / h);
  float2 w = float2(fbm(p * 0.045 + seed), fbm(p * 0.045 + seed + 31.0)) - 0.5;
  q += w * 60.0 * e - grad * 6.0 * amp;
  half4 tex = paper.eval(q + h0);

  shade *= 1.0 + (h21(xy) - 0.5) * 0.03;
  shade = clamp(shade, 0.3, 1.08);
  float aa = clamp(0.5 - sdf, 0.0, 1.0);
  return half4(tex.rgb * shade * aa, aa);
}`;

const effect = Skia.RuntimeEffect.Make(SKSL);

const BIN_W = 60;
const BIN_H = 64;
const LID_H = 10;
const ARC = 120;
const RADIUS = 14;

/** Draws the note once into an image that the shader folds. */
function makeNote(W: number, H: number, item: CrumpleItem, paper: string, ink: string, muted: string): SkImage | null {
  try {
    const pr = Math.min(3, Math.max(1, PixelRatio.get()));
    const surface = Skia.Surface.MakeOffscreen(Math.round(W * pr), Math.round(H * pr));
    if (!surface) return null;
    const canvas = surface.getCanvas();
    canvas.scale(pr, pr);
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(Skia.Color(paper));
    canvas.drawRect(Skia.XYWHRect(0, 0, W, H), paint);
    paint.setColor(Skia.Color(item.color ?? "#a1a1aa"));
    canvas.drawCircle(28, H / 2, 5, paint);
    const family = Platform.select({ ios: "Helvetica Neue", default: "sans-serif" }) as string;
    const titleFont = matchFont({ fontFamily: family, fontSize: 16, fontWeight: "600" });
    const subFont = matchFont({ fontFamily: family, fontSize: 12, fontWeight: "normal" });
    paint.setColor(Skia.Color(ink));
    canvas.drawText(item.title, 46, item.subtitle ? H / 2 - 3 : H / 2 + 5, paint, titleFont);
    paint.setColor(Skia.Color(muted));
    if (item.subtitle) canvas.drawText(item.subtitle, 46, H / 2 + 14, paint, subFont);
    const hint = "‹ swipe";
    canvas.drawText(hint, W - 18 - subFont.measureText(hint).width, H / 2 + 4, paint, subFont);
    surface.flush();
    const snap = surface.makeImageSnapshot();
    // A texture-backed snapshot belongs to the offscreen GPU context and draws blank
    // elsewhere, so copy it to a plain raster image (what Skia's own helpers do).
    return snap.makeNonTextureImage() ?? snap;
  } catch {
    return null;
  }
}

const seedOf = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
  return 0.15 + (h / 997) * 0.7;
};

export function CrumpleDelete({
  items,
  onDelete,
  width = 320,
  rowHeight = 62,
  gap = 10,
  height,
  ballSize = 46,
  threshold,
  paperColor = "#fafaf9",
  inkColor = "#18181b",
  mutedColor = "#71717a",
  binColor = "#3f3f46",
  restorable = true,
  restoreLabel = "Restore notes",
  haptics = true,
  style,
}: CrumpleDeleteProps) {
  const initial = useRef<readonly CrumpleItem[]>(items ?? DEFAULT_ITEMS).current;
  const [list, setList] = useState<readonly CrumpleItem[]>(initial);
  const step = rowHeight + gap;
  const H = height ?? initial.length * step + BIN_H + LID_H + 26;
  const thresh = threshold ?? width * 0.38;
  const binTop = H - BIN_H - LID_H;
  const mouthY = binTop + 12;

  const near = useSharedValue(0); // a ball is close: open the lid
  const gulp = useSharedValue(0); // the bin swallowed something
  const show = useSharedValue(0); // the bin only appears once paper is being crumpled

  const gone = useCallback(
    (id: string) => {
      setList((l) => l.filter((x) => x.id !== id));
      onDelete?.(id);
    },
    [onDelete],
  );

  return (
    <View style={[{ width, height: H }, style]}>
      <Bin near={near} gulp={gulp} show={show} color={binColor} left={(width - BIN_W) / 2} top={binTop} />
      {list.map((it, i) => (
        <Row
          key={it.id}
          item={it}
          index={i}
          W={width}
          rowH={rowHeight}
          step={step}
          thresh={thresh}
          ballSize={ballSize}
          mouthY={mouthY}
          paper={paperColor}
          ink={inkColor}
          muted={mutedColor}
          near={near}
          gulp={gulp}
          show={show}
          onGone={gone}
          haptics={haptics}
        />
      ))}
      {list.length === 0 && restorable ? (
        <View pointerEvents="box-none" style={[styles.empty, { height: binTop }]}>
          <Text style={[styles.emptyTitle, { color: inkColor }]}>All clear</Text>
          <Pressable onPress={() => setList(initial)} style={[styles.restore, { borderColor: mutedColor }]}>
            <Text style={[styles.restoreText, { color: inkColor }]}>{restoreLabel}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

type RowProps = {
  item: CrumpleItem;
  index: number;
  W: number;
  rowH: number;
  step: number;
  thresh: number;
  ballSize: number;
  mouthY: number;
  paper: string;
  ink: string;
  muted: string;
  near: SharedValue<number>;
  gulp: SharedValue<number>;
  show: SharedValue<number>;
  onGone: (id: string) => void;
  haptics: boolean;
};

function Row({ item, index, W, rowH, step, thresh, ballSize, mouthY, paper, ink, muted, near, gulp, show, onGone, haptics }: RowProps) {
  const buzz = useHaptics(haptics);
  const dx = useSharedValue(0); // finger offset
  const fly = useSharedValue(0); // 0..1 flight to the bin
  const x0 = useSharedValue(0); // where the flight started
  const ty = useSharedValue(0); // vertical distance to the bin mouth
  const y = useSharedValue(index * step);
  const appear = useSharedValue(0);
  const drag = useRef({ start: 0, last: 0, lastT: 0, vx: 0, dx: 0, busy: false });
  const indexRef = useRef(index);
  indexRef.current = index;
  const first = useRef(true);

  const image = useMemo(
    () => (Platform.OS === "web" ? null : makeNote(W, rowH, item, paper, ink, muted)),
    [W, rowH, item, paper, ink, muted],
  );
  const seed = useMemo(() => seedOf(item.id), [item.id]);

  useEffect(() => {
    appear.value = withTiming(1, { duration: 320 });
  }, [appear]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    y.value = withSpring(index * step, { damping: 18, stiffness: 170 });
  }, [index, step, y]);

  // 0 flat paper … 1 ball.
  const c = useDerivedValue(() =>
    Math.max(Math.min(1, Math.abs(dx.value) / thresh), Math.min(1, fly.value * 4)),
  );

  useAnimatedReaction(
    () => c.value > 0.1,
    (v, prev) => {
      if (v !== prev) show.value = v ? 1 : 0;
    },
  );
  useAnimatedReaction(
    () => c.value > 0.5,
    (v, prev) => {
      if (v !== prev) near.value = v ? 1 : 0;
    },
  );
  useAnimatedReaction(
    () => fly.value >= 0.9,
    (v, prev) => {
      if (v && !prev) {
        runOnJS(buzz)("success");
        near.value = 0;
        show.value = withDelay(700, withTiming(0, { duration: 10 }));
        gulp.value = withSequence(withTiming(1, { duration: 70 }), withSpring(0, { damping: 4, stiffness: 300, mass: 0.5 }));
      }
    },
  );

  const fire = () => {
    const d = drag.current;
    d.busy = true;
    buzz("light");
    x0.value = d.dx;
    ty.value = mouthY - (indexRef.current * step + rowH / 2);
    fly.value = withTiming(1, { duration: 720, easing: Easing.bezier(0.35, 0, 0.6, 1) }, (done) => {
      if (done) runOnJS(onGone)(item.id);
    });
  };

  const down = (e: GestureResponderEvent) => {
    const d = drag.current;
    if (d.busy) return;
    d.start = e.nativeEvent.pageX;
    d.last = d.start;
    d.lastT = Date.now();
    d.vx = 0;
    d.dx = 0;
  };
  const move = (e: GestureResponderEvent) => {
    const d = drag.current;
    if (d.busy) return;
    const x = e.nativeEvent.pageX;
    const now = Date.now();
    d.vx = (x - d.last) / Math.max(1, now - d.lastT);
    d.last = x;
    d.lastT = now;
    d.dx = x - d.start;
    dx.value = d.dx;
  };
  const up = () => {
    const d = drag.current;
    if (d.busy) return;
    const a = Math.abs(d.dx);
    if (a >= thresh * 0.7 || (Math.abs(d.vx) > 0.8 && a > 36)) {
      fire();
    } else {
      dx.value = withSpring(0, { damping: 16, stiffness: 200 });
      d.dx = 0;
    }
  };

  const rowStyle = useAnimatedStyle(() => {
    const t = fly.value;
    const cc = c.value;
    const sgn = (x0.value !== 0 ? Math.sign(x0.value) : Math.sign(dx.value)) || 1;
    let x = dx.value;
    let yy = -cc * 6;
    if (t > 0) {
      x = x0.value * (1 - t);
      yy = ty.value * t * t - ARC * 4 * t * (1 - t);
    }
    const fade = t > 0.92 ? 1 - (t - 0.92) / 0.08 : 1;
    return {
      top: y.value,
      zIndex: cc > 0 || t > 0 ? 20 : 0,
      opacity: appear.value * fade,
      transform: [
        { translateX: x },
        { translateY: yy },
        { rotate: `${sgn * (cc * 14 + t * 540)}deg` },
        { scale: 1 - 0.5 * t },
      ],
    };
  });

  const uniforms = useDerivedValue(() => ({
    size: [W, rowH],
    c: c.value,
    R: ballSize / 2,
    rad: RADIUS,
    seed,
  }));
  // Without Skia shaders (web) the note is a plain card that shrinks away.
  const plain = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.55 * c.value }], opacity: 1 - 0.3 * c.value }));

  return (
    <Animated.View
      style={[styles.row, { width: W, height: rowH }, rowStyle]}
      onTouchStart={down}
      onTouchMove={move}
      onTouchEnd={up}
      onTouchCancel={up}
    >
      {image && effect ? (
        <Canvas style={{ width: W, height: rowH }} pointerEvents="none">
          <Fill>
            <Shader source={effect} uniforms={uniforms}>
              <ImageShader image={image} fit="fill" tx="clamp" ty="clamp" rect={{ x: 0, y: 0, width: W, height: rowH }} />
            </Shader>
          </Fill>
        </Canvas>
      ) : (
        <Animated.View style={[styles.plain, { width: W, height: rowH, backgroundColor: paper }, plain]}>
          <View style={[styles.dot, { backgroundColor: item.color ?? "#a1a1aa" }]} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={[styles.title, { color: ink }]}>
              {item.title}
            </Text>
            {item.subtitle ? (
              <Text numberOfLines={1} style={[styles.sub, { color: muted }]}>
                {item.subtitle}
              </Text>
            ) : null}
          </View>
        </Animated.View>
      )}
    </Animated.View>
  );
}

function Bin({
  near,
  gulp,
  show,
  color,
  left,
  top,
}: {
  near: SharedValue<number>;
  gulp: SharedValue<number>;
  show: SharedValue<number>;
  color: string;
  left: number;
  top: number;
}) {
  const open = useDerivedValue(() => withSpring(near.value, { damping: 12, stiffness: 160 }));
  const lid = useAnimatedStyle(() => ({ transform: [{ rotate: `${-open.value * 58}deg` }] }));
  const vis = useDerivedValue(() => withTiming(show.value, { duration: 240 }));
  const wrap = useAnimatedStyle(() => ({
    opacity: vis.value,
    transform: [{ translateY: (1 - vis.value) * 18 }, { scale: 0.88 + 0.12 * vis.value }],
  }));
  const body = useAnimatedStyle(() => ({
    transform: [{ scaleY: 1 - 0.09 * gulp.value }, { scaleX: 1 + 0.06 * gulp.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", left, top, width: BIN_W, height: BIN_H + LID_H }, wrap]}
    >
      <Animated.View style={[styles.lid, { backgroundColor: color }, lid]}>
        <View style={styles.lidHandle} />
      </Animated.View>
      <Animated.View style={[styles.bin, { backgroundColor: color }, body]}>
        <View style={styles.rib} />
        <View style={styles.rib} />
        <View style={styles.rib} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { position: "absolute", left: 0, alignItems: "center", justifyContent: "center" },
  plain: { flexDirection: "row", alignItems: "center", paddingHorizontal: 18, gap: 12, borderRadius: RADIUS },
  dot: { width: 10, height: 10, borderRadius: 5 },
  title: { fontSize: 16, fontWeight: "600" },
  sub: { fontSize: 12, marginTop: 2 },
  lid: {
    position: "absolute",
    left: -5,
    top: 0,
    width: BIN_W + 10,
    height: LID_H - 1,
    borderRadius: 5,
    alignItems: "center",
    transformOrigin: "0% 100%",
    zIndex: 2,
  },
  lidHandle: { position: "absolute", top: -5, width: 18, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.28)" },
  bin: {
    position: "absolute",
    left: 0,
    top: LID_H,
    width: BIN_W,
    height: BIN_H,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 14,
    flexDirection: "row",
    justifyContent: "space-evenly",
    paddingVertical: 10,
    transformOrigin: "50% 100%",
  },
  rib: { width: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.14)" },
  empty: { position: "absolute", left: 0, right: 0, top: 0, alignItems: "center", justifyContent: "center", gap: 14 },
  emptyTitle: { fontSize: 18, fontWeight: "700" },
  restore: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999, borderWidth: 1 },
  restoreText: { fontSize: 13, fontWeight: "600" },
});
