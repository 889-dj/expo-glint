import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Image as RNImage,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  Canvas,
  ColorMatrix,
  Group,
  Image as SkImage,
  Paint,
  RoundedRect,
  RuntimeShader,
  Skia,
  rect,
  rrect,
  vec,
  type SkImage as SkImageType,
} from "@shopify/react-native-skia";
import Animated, {
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * FlowGallery — a drifting, curved wall of images.
 *  - Drag up/down to scroll the wall; it coasts, then goes back to drifting.
 *  - Dragging also smudges the images under your finger.
 *  - Press and hold a card to pause the wall and lift that card.
 *
 * Smoothness notes:
 *  - Each image is downloaded and decoded once and shared by every tile.
 *  - Images are pre-loaded into React Native's cache too, so the lifted card
 *    never flashes empty.
 *  - The lifted card matches the wall tile's position and curvature exactly,
 *    and the wall stays frozen until it has been put back.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type FlowGalleryItem = {
  /** Remote url (string) or a `require()`d asset (number). */
  source: string | number;
  title?: string;
  onPress?: () => void;
};

export type FlowGalleryProps = {
  items: readonly FlowGalleryItem[];
  /** Content centered above the wall. */
  children?: React.ReactNode;
  /** Target card width in px (cards keep an 8:5 ratio). */
  tileWidth?: number;
  gap?: number;
  borderRadius?: number;
  /** 0 = flat, ~1.3 = strongly bent toward the viewer. */
  curvature?: number;
  /** Idle vertical drift in px/second. Negative moves up, 0 stops. */
  speed?: number;
  opacity?: number;
  /** Fraction of the shorter side that fades at the edges. */
  fade?: number;
  /** Smear strength. 0 disables smudging. */
  smudge?: number;
  /** Smear brush radius in px. */
  brushSize?: number;
  /** Press-and-hold time (ms) before a card lifts. */
  holdDelay?: number;
  /** How far the held card rises, in px. */
  lift?: number;
  /** Let dragging scroll the wall. */
  scrollable?: boolean;
  grayscale?: boolean;
  dark?: boolean;
  style?: StyleProp<ViewStyle>;
};

// ---------- shared image loading (one decode per url) ----------

const imageCache = new Map<string, Promise<SkImageType | null>>();

function uriOf(source: string | number) {
  return typeof source === "number" ? RNImage.resolveAssetSource(source)?.uri : source;
}

function loadImage(source: string | number): Promise<SkImageType | null> {
  const uri = uriOf(source);
  if (!uri) return Promise.resolve(null);
  let p = imageCache.get(uri);
  if (!p) {
    p = Skia.Data.fromURI(uri)
      .then((d) => Skia.Image.MakeImageFromEncoded(d))
      .catch(() => null);
    imageCache.set(uri, p);
  }
  return p;
}

function useSkImage(source: string | number) {
  const [img, setImg] = useState<SkImageType | null>(null);
  useEffect(() => {
    let live = true;
    loadImage(source).then((i) => live && setImg(i));
    return () => {
      live = false;
    };
  }, [source]);
  return img;
}

// ---------- smudge shader ----------

const SMUDGE_SKSL = `
uniform shader image;
uniform float2 head;
uniform float2 tail;
uniform float2 disp;
uniform float radius;

float segDist(float2 p, float2 a, float2 b) {
  float2 ab = b - a;
  float l = dot(ab, ab);
  float t = l > 0.0001 ? clamp(dot(p - a, ab) / l, 0.0, 1.0) : 0.0;
  return distance(p, a + ab * t);
}

half4 main(float2 xy) {
  float d = segDist(xy, tail, head);
  float f = exp(-(d * d) / (radius * radius));
  return image.eval(xy - disp * f);
}
`;
const smudgeEffect = Skia.RuntimeEffect.Make(SMUDGE_SKSL);
if (!smudgeEffect && __DEV__) console.warn("[expo-glint] FlowGallery smudge shader failed to compile");

const GRAY = [
  0.2126, 0.7152, 0.0722, 0, 0,
  0.2126, 0.7152, 0.0722, 0, 0,
  0.2126, 0.7152, 0.0722, 0, 0,
  0, 0, 0, 1, 0,
];

// ---------- geometry ----------

const RATIO = 5 / 8;

function mod(n: number, m: number) {
  "worklet";
  return ((n % m) + m) % m;
}

type Geometry = {
  cols: number;
  rows: number;
  tw: number;
  th: number;
  gap: number;
  stride: number;
  wallH: number;
  W: number;
  H: number;
};

function computeGeometry(W: number, H: number, tileWidth: number, gap: number): Geometry {
  const cols = Math.max(1, Math.round((W + gap) / (tileWidth + gap)));
  const tw = (W + gap) / cols - gap;
  const th = tw * RATIO;
  const stride = th + gap;
  const rows = Math.ceil(H / stride) + 3;
  return { cols, rows, tw, th, gap, stride, wallH: rows * stride, W, H };
}

/** Where a tile is drawn: center, scale and edge fade. Used on both threads. */
function tileFrame(g: Geometry, row: number, col: number, offset: number, curvature: number, fade: number) {
  "worklet";
  const shift = (col % 2) * (g.stride / 2);
  const y = mod(row * g.stride + shift - offset, g.wallH) - g.stride;
  const x = col * (g.tw + g.gap);
  const cx = x + g.tw / 2;
  const cy = y + g.th / 2;

  // Edges bend toward the viewer: bigger and pushed outward as r grows.
  const nx = (cx - g.W / 2) / (g.W / 2);
  const ny = (cy - g.H / 2) / (g.H / 2);
  const r2 = Math.min(nx * nx + ny * ny, 2);
  const s = 1 + curvature * 0.14 * r2;
  const px = g.W / 2 + (cx - g.W / 2) * (1 + curvature * 0.06 * r2);
  const py = g.H / 2 + (cy - g.H / 2) * (1 + curvature * 0.06 * r2);

  const fadePx = fade * Math.min(g.W, g.H);
  const edge = Math.min(cx, g.W - cx, cy, g.H - cy);
  const t = fadePx > 0 ? Math.max(0, Math.min(1, edge / fadePx)) : 1;
  return { px, py, s, a: t * t * (3 - 2 * t) };
}

type TileProps = {
  g: Geometry;
  row: number;
  col: number;
  item: FlowGalleryItem;
  offset: SharedValue<number>;
  borderRadius: number;
  curvature: number;
  opacity: number;
  fade: number;
  grayscale: boolean;
  dark: boolean;
};

const Tile = memo(function Tile({
  g, row, col, item, offset, borderRadius, curvature, opacity, fade, grayscale, dark,
}: TileProps) {
  const image = useSkImage(item.source);
  const { tw, th } = g;
  const loaded = useSharedValue(0);

  useEffect(() => {
    if (image) loaded.value = withTiming(1, { duration: 650 });
  }, [image, loaded]);

  const state = useDerivedValue(() => tileFrame(g, row, col, offset.value, curvature, fade));

  const transform = useDerivedValue(() => [
    { translateX: state.value.px },
    { translateY: state.value.py },
    { scale: state.value.s },
  ]);
  const alpha = useDerivedValue(() => state.value.a * opacity);
  // Placeholder fades out as the image fades in (no pop).
  const placeholderAlpha = useDerivedValue(() => 1 - loaded.value);
  const imageAlpha = useDerivedValue(() => loaded.value);

  const clip = useMemo(
    () => rrect(rect(-tw / 2, -th / 2, tw, th), borderRadius, borderRadius),
    [tw, th, borderRadius],
  );

  return (
    <Group transform={transform} opacity={alpha}>
      <Group clip={clip}>
        <RoundedRect
          x={-tw / 2}
          y={-th / 2}
          width={tw}
          height={th}
          r={0}
          color={dark ? "#14141c" : "#e5e7eb"}
          opacity={placeholderAlpha}
        />
        {image ? (
          <SkImage
            image={image}
            x={-tw / 2}
            y={-th / 2}
            width={tw}
            height={th}
            fit="cover"
            opacity={imageAlpha}
          >
            {grayscale ? <ColorMatrix matrix={GRAY} /> : null}
          </SkImage>
        ) : null}
      </Group>
    </Group>
  );
});

type Focus = { px: number; py: number; s: number; item: FlowGalleryItem };

// ---------- component ----------

export function FlowGallery({
  items,
  children,
  tileWidth = 180,
  gap = 14,
  borderRadius = 10,
  curvature = 1,
  speed = 12,
  opacity = 1,
  fade = 0.15,
  smudge = 1,
  brushSize = 88,
  holdDelay = 380,
  lift = 54,
  scrollable = true,
  grayscale = false,
  dark = false,
  style,
}: FlowGalleryProps) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [focus, setFocus] = useState<Focus | null>(null);

  const offset = useSharedValue(0);
  const run = useSharedValue(1); // idle drift on/off
  const fling = useSharedValue(0); // extra px/s left over from a released scroll
  const touching = useSharedValue(0);
  const speedSV = useSharedValue(speed);
  const target = useSharedValue({ x: -10000, y: -10000 });
  const cur = useSharedValue({ x: -10000, y: -10000 });
  const vel = useSharedValue({ x: 0, y: 0 });
  const liftSV = useSharedValue(0);

  useEffect(() => {
    speedSV.value = speed;
  }, [speed, speedSV]);

  // Warm React Native's image cache so the lifted card never flashes empty.
  useEffect(() => {
    items.forEach((it) => {
      const uri = uriOf(it.source);
      if (uri && typeof it.source === "string") RNImage.prefetch(uri).catch(() => {});
    });
  }, [items]);

  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    offset.value += (speedSV.value * run.value + fling.value) * dt;
    if (!touching.value) fling.value *= Math.exp(-dt * 2.4);

    // Ease the brush toward the finger on the UI thread; derive velocity from
    // the eased path so the smear is smooth and decays naturally at rest.
    const c = cur.value;
    const t = target.value;
    const k = 1 - Math.exp(-dt * 24);
    const nx = c.x + (t.x - c.x) * k;
    const ny = c.y + (t.y - c.y) * k;
    const inv = 1 / Math.max(dt, 0.001);
    const s = 1 - Math.exp(-dt * 12);
    vel.value = {
      x: vel.value.x + ((nx - c.x) * inv - vel.value.x) * s,
      y: vel.value.y + ((ny - c.y) * inv - vel.value.y) * s,
    };
    cur.value = { x: nx, y: ny };
  });

  const g = useMemo(
    () => (size.w > 0 ? computeGeometry(size.w, size.h, tileWidth, gap) : null),
    [size, tileWidth, gap],
  );

  const uniforms = useDerivedValue(() => {
    let dx = vel.value.x * 0.05 * smudge;
    let dy = vel.value.y * 0.05 * smudge;
    const cap = brushSize * 1.1;
    const m = Math.hypot(dx, dy);
    if (m > cap) {
      dx *= cap / m;
      dy *= cap / m;
    }
    return {
      head: vec(cur.value.x, cur.value.y),
      tail: vec(cur.value.x - vel.value.x * 0.07, cur.value.y - vel.value.y * 0.07),
      disp: vec(dx, dy),
      radius: Math.max(brushSize, 1),
    };
  });

  // --- touch: drag scrolls + smudges, hold lifts, tap presses ---
  const touch = useRef({
    startX: 0,
    startY: 0,
    lastY: 0,
    lastT: 0,
    scrollV: 0,
    moved: false,
    held: false,
    timer: null as ReturnType<typeof setTimeout> | null,
    releaseTimer: null as ReturnType<typeof setTimeout> | null,
  });

  const hitTest = useCallback(
    (x: number, y: number): { row: number; col: number; frame: ReturnType<typeof tileFrame> } | null => {
      if (!g || items.length === 0) return null;
      let best: { row: number; col: number; frame: ReturnType<typeof tileFrame> } | null = null;
      let bestD = Infinity;
      for (let row = 0; row < g.rows; row++) {
        for (let col = 0; col < g.cols; col++) {
          const f = tileFrame(g, row, col, offset.value, curvature, fade);
          if (Math.abs(x - f.px) <= (g.tw * f.s) / 2 && Math.abs(y - f.py) <= (g.th * f.s) / 2) {
            const d = Math.hypot(x - f.px, y - f.py);
            if (d < bestD) {
              bestD = d;
              best = { row, col, frame: f };
            }
          }
        }
      }
      return best;
    },
    [g, items.length, offset, curvature, fade],
  );

  const clearHold = () => {
    const t = touch.current;
    if (t.timer) clearTimeout(t.timer);
    t.timer = null;
  };

  const onGrant = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y, timestamp } = e.nativeEvent;
    const t = touch.current;
    if (t.releaseTimer) {
      clearTimeout(t.releaseTimer);
      t.releaseTimer = null;
    }
    Object.assign(t, { startX: x, startY: y, lastY: y, lastT: timestamp, scrollV: 0, moved: false, held: false });

    touching.value = 1;
    fling.value = 0; // catch a coasting wall
    run.value = withTiming(0, { duration: 140 });

    // Start the brush at the finger with no residual velocity.
    target.value = { x, y };
    cur.value = { x, y };
    vel.value = { x: 0, y: 0 };

    clearHold();
    t.timer = setTimeout(() => {
      if (t.moved || !g) return;
      const hit = hitTest(x, y);
      if (!hit) return;
      t.held = true;
      setFocus({ px: hit.frame.px, py: hit.frame.py, s: hit.frame.s, item: items[(hit.row * g.cols + hit.col) % items.length] });
      liftSV.value = withSpring(1, { damping: 15, stiffness: 170, mass: 0.8 });
    }, holdDelay);
  };

  const onMove = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y, timestamp } = e.nativeEvent;
    const t = touch.current;
    target.value = { x, y };
    if (Math.hypot(x - t.startX, y - t.startY) > 10 && !t.held) {
      t.moved = true;
      clearHold();
    }
    if (scrollable && !t.held) {
      const dy = y - t.lastY;
      offset.value -= dy; // the wall follows the finger
      const dt = Math.max(timestamp - t.lastT, 1);
      t.scrollV = t.scrollV * 0.4 + ((-dy / dt) * 1000) * 0.6;
    }
    t.lastY = y;
    t.lastT = timestamp;
  };

  const onRelease = () => {
    const t = touch.current;
    clearHold();
    touching.value = 0;
    if (t.held) {
      liftSV.value = withSpring(0, { damping: 18, stiffness: 190 });
      // Keep the wall frozen until the card is back exactly on its tile.
      run.value = withDelay(500, withTiming(1, { duration: 900 }));
      t.releaseTimer = setTimeout(() => setFocus(null), 480);
    } else {
      if (!t.moved) {
        const hit = hitTest(t.startX, t.startY);
        if (hit && g) items[(hit.row * g.cols + hit.col) % items.length].onPress?.();
      } else if (scrollable && Math.abs(t.scrollV) > 40) {
        fling.value = t.scrollV; // coast, then settle back into the drift
      }
      run.value = withDelay(250, withTiming(1, { duration: 900 }));
    }
    t.held = false;
  };

  useEffect(
    () => () => {
      const t = touch.current;
      if (t.timer) clearTimeout(t.timer);
      if (t.releaseTimer) clearTimeout(t.releaseTimer);
    },
    [],
  );

  const liftStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -lift * liftSV.value },
      { scale: (focus?.s ?? 1) * (1 + 0.12 * liftSV.value) },
    ],
    shadowOpacity: 0.5 * Math.min(liftSV.value, 1),
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, (liftSV.value - 0.3) / 0.7)),
  }));

  const useSmudge = smudge > 0 && smudgeEffect != null;
  const wall = g
    ? Array.from({ length: g.rows * g.cols }, (_, i) => {
        const row = Math.floor(i / g.cols);
        const col = i % g.cols;
        return (
          <Tile
            key={`${row}-${col}`}
            g={g}
            row={row}
            col={col}
            item={items[i % Math.max(items.length, 1)]}
            offset={offset}
            borderRadius={borderRadius}
            curvature={curvature}
            opacity={opacity}
            fade={fade}
            grayscale={grayscale}
            dark={dark}
          />
        );
      })
    : null;

  return (
    <View
      style={[styles.root, { backgroundColor: dark ? "#07070c" : "#f4f4f5" }, style]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={onGrant}
      onResponderMove={onMove}
      onResponderRelease={onRelease}
      onResponderTerminate={onRelease}
    >
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* Always the same tree: the layer never mounts or unmounts, so nothing flashes. */}
        <Group
          layer={
            useSmudge ? (
              <Paint>
                <RuntimeShader source={smudgeEffect!} uniforms={uniforms} />
              </Paint>
            ) : undefined
          }
        >
          {wall}
        </Group>
      </Canvas>

      {focus && g ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.lifted,
            {
              left: focus.px - g.tw / 2,
              top: focus.py - g.th / 2,
              width: g.tw,
              height: g.th,
              borderRadius,
            },
            liftStyle,
          ]}
        >
          <RNImage
            source={typeof focus.item.source === "string" ? { uri: focus.item.source } : focus.item.source}
            style={{ width: g.tw, height: g.th, borderRadius }}
            resizeMode="cover"
          />
          {focus.item.title ? (
            <Animated.View style={[styles.titleWrap, titleStyle]}>
              <Text style={[styles.title, { color: dark ? "white" : "#111" }]} numberOfLines={1}>
                {focus.item.title}
              </Text>
            </Animated.View>
          ) : null}
        </Animated.View>
      ) : null}

      {children ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {children}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: "hidden" },
  lifted: {
    position: "absolute",
    shadowColor: "#000",
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 16 },
    elevation: 16,
  },
  titleWrap: { position: "absolute", left: 0, right: 0, top: "100%", paddingTop: 10 },
  title: { fontSize: 14, fontWeight: "600", textAlign: "center" },
});
