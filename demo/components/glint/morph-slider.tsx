import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image as RNImage, Platform, Pressable, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Blur,
  Canvas,
  Fill,
  Group,
  Paint,
  Image as SkImage,
  ImageShader,
  Shader,
  Skia,
  type SkImage as SkImageType,
} from "@shopify/react-native-skia";
import { Easing, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";

/**
 * MorphSlider — an image slider that melts from one picture into the next.
 *  - Swipe left or right, tap a dot, or let it autoplay.
 *  - Each picture is smeared along a swirl and its colours are split while the
 *    two blend, then both settle sharp again.
 *  - On the web build (no runtime shaders over images) it falls back to a
 *    blurred crossfade.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type MorphSliderProps = {
  /** Remote urls (string) or `require()`d assets (number). */
  images: readonly (string | number)[];
  width?: number;
  height?: number;
  borderRadius?: number;
  /** How hard the pictures swirl and split colour mid-transition, 0–1. */
  strength?: number;
  /** Transition time in ms. */
  duration?: number;
  /** Autoplay delay in ms. 0 turns autoplay off. */
  interval?: number;
  /** Show the dots. */
  dots?: boolean;
  onChange?: (index: number) => void;
  style?: StyleProp<ViewStyle>;
};

// ---------- image loading (one decode per url) ----------

const cache = new Map<string, Promise<SkImageType | null>>();

function load(source: string | number) {
  const uri = typeof source === "number" ? RNImage.resolveAssetSource(source)?.uri : source;
  if (!uri) return Promise.resolve(null);
  let p = cache.get(uri);
  if (!p) {
    p = Skia.Data.fromURI(uri)
      .then((d) => Skia.Image.MakeImageFromEncoded(d))
      .catch(() => null);
    cache.set(uri, p);
  }
  return p;
}

function useImages(sources: readonly (string | number)[]) {
  const [imgs, setImgs] = useState<(SkImageType | null)[]>(() => sources.map(() => null));
  useEffect(() => {
    let live = true;
    Promise.all(sources.map(load)).then((r) => live && setImgs(r));
    return () => {
      live = false;
    };
  }, [sources]);
  return imgs;
}

// ---------- melt shader ----------

const MELT_SKSL = `
uniform shader a;
uniform shader b;
uniform float2 size;
uniform float progress;
uniform float strength;

float2 rot(float2 d, float ang) {
  float c = cos(ang);
  float s = sin(ang);
  return float2(d.x * c - d.y * s, d.x * s + d.y * c);
}

// Each picture is blurred along a swirl around the centre. The red, green and
// blue channels use slightly different angles, which splits the colours.
half4 main(float2 xy) {
  float p = progress;
  // 0 at both ends, 1 in the middle, so the picture rests sharp.
  float peak = sin(p * 3.14159265);
  float amt = peak * strength * 0.8;
  float split = peak * strength * 0.03;
  float2 c = size * 0.5;
  float2 d = xy - c;
  half3 fa = half3(0.0);
  half3 fb = half3(0.0);
  for (int i = 0; i < 12; i++) {
    float t = float(i) / 11.0 - 0.5;
    float zoom = 1.0 + amt * abs(t) * 0.2;
    float2 pa0 = c + rot(d, amt * t + split) * zoom;
    float2 pa1 = c + rot(d, amt * t) * zoom;
    float2 pa2 = c + rot(d, amt * t - split) * zoom;
    fa += half3(a.eval(pa0).r, a.eval(pa1).g, a.eval(pa2).b);
    float2 pb0 = c + rot(d, -amt * t + split) * zoom;
    float2 pb1 = c + rot(d, -amt * t) * zoom;
    float2 pb2 = c + rot(d, -amt * t - split) * zoom;
    fb += half3(b.eval(pb0).r, b.eval(pb1).g, b.eval(pb2).b);
  }
  return half4(mix(fa, fb, half(smoothstep(0.25, 0.75, p))) / 12.0, 1.0);
}
`;
const meltEffect = Platform.OS === "web" ? null : Skia.RuntimeEffect.Make(MELT_SKSL);
if (Platform.OS !== "web" && !meltEffect && __DEV__) console.warn("[expo-glint] MorphSlider shader failed to compile");

// ---------- component ----------

export function MorphSlider({
  images,
  width = 320,
  height = 400,
  borderRadius = 24,
  strength = 0.7,
  duration = 1100,
  interval = 0,
  dots = true,
  onChange,
  style,
}: MorphSliderProps) {
  const imgs = useImages(images);
  const count = images.length;
  const [pair, setPair] = useState({ from: 0, to: 0 });
  const progress = useSharedValue(0);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchX = useRef<number | null>(null);
  const current = pair.to;

  const goTo = useCallback(
    (target: number) => {
      if (busy.current || count < 2) return;
      const next = ((target % count) + count) % count;
      if (next === pair.to) return;
      busy.current = true;
      setPair({ from: pair.to, to: next });
    },
    [count, pair.to],
  );

  // Run the transition once the new pair has been rendered.
  useEffect(() => {
    if (pair.from === pair.to) return;
    progress.value = 0;
    progress.value = withTiming(1, { duration, easing: Easing.inOut(Easing.cubic) });
    onChange?.(pair.to);
    timer.current = setTimeout(() => {
      setPair({ from: pair.to, to: pair.to });
      progress.value = 0;
      busy.current = false;
    }, duration + 30);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pair.from, pair.to]);

  // Autoplay.
  useEffect(() => {
    if (!interval || count < 2) return;
    const id = setInterval(() => goTo(current + 1), interval);
    return () => clearInterval(id);
  }, [interval, count, current, goTo]);

  const uniforms = useDerivedValue(() => ({
    size: [width, height],
    progress: progress.value,
    strength,
  }));
  const fade = useDerivedValue(() => progress.value);
  const blur = useDerivedValue(() => Math.sin(progress.value * Math.PI) * strength * 14);

  const onStart = (e: GestureResponderEvent) => {
    touchX.current = e.nativeEvent.pageX;
  };
  const onEnd = (e: GestureResponderEvent) => {
    if (touchX.current == null) return;
    const dx = e.nativeEvent.pageX - touchX.current;
    touchX.current = null;
    if (dx < -30) goTo(current + 1);
    else if (dx > 30) goTo(current - 1);
  };

  const a = imgs[pair.from];
  const b = imgs[pair.to];

  return (
    <View style={style}>
      <View
        style={{ width, height, borderRadius, overflow: "hidden", backgroundColor: "#18181b" }}
        onTouchStart={onStart}
        onTouchEnd={onEnd}
      >
        <Canvas style={{ width, height }} pointerEvents="none">
          {a && b && meltEffect ? (
            <Fill>
              <Shader source={meltEffect} uniforms={uniforms}>
                <ImageShader image={a} fit="cover" tx="clamp" ty="clamp" rect={{ x: 0, y: 0, width, height }} />
                <ImageShader image={b} fit="cover" tx="clamp" ty="clamp" rect={{ x: 0, y: 0, width, height }} />
              </Shader>
            </Fill>
          ) : (
            <Group layer={<Paint><Blur blur={blur} /></Paint>}>
              {a ? <SkImage image={a} x={0} y={0} width={width} height={height} fit="cover" /> : null}
              {b ? <SkImage image={b} x={0} y={0} width={width} height={height} fit="cover" opacity={fade} /> : null}
            </Group>
          )}
        </Canvas>
      </View>
      {dots && count > 1 ? (
        <View style={styles.dots}>
          {images.map((_, i) => (
            <Pressable key={i} hitSlop={10} onPress={() => goTo(i)}>
              <View style={[styles.dot, i === current && styles.dotOn]} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: "row", justifyContent: "center", gap: 8, marginTop: 16 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "rgba(255,255,255,0.28)" },
  dotOn: { width: 22, backgroundColor: "#fafafa" },
});
