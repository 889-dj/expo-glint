import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image as RNImage, Platform, Pressable, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import {
  Canvas,
  Fill,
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
 *  - A noise field pushes each image sideways while the two blend, so the
 *    pictures seem to flow into each other instead of just fading.
 *  - On the web build (no runtime shaders over images) it falls back to a
 *    plain crossfade.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type MorphSliderProps = {
  /** Remote urls (string) or `require()`d assets (number). */
  images: readonly (string | number)[];
  width?: number;
  height?: number;
  borderRadius?: number;
  /** How far the pictures are pushed while they melt, in px. */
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

float hash(float2 p) {
  return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453);
}
float noise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + float2(1.0, 0.0)), f.x),
             mix(hash(i + float2(0.0, 1.0)), hash(i + float2(1.0, 1.0)), f.x), f.y);
}

half4 main(float2 xy) {
  float2 uv = xy / size;
  float n = noise(uv * float2(3.0, 5.0)) * 0.6 + noise(uv * float2(7.0, 11.0)) * 0.4;
  float p = progress;
  // Each picture is pushed along the noise field; the one leaving moves away, the one arriving settles in.
  float2 push = float2(n - 0.5, (n - 0.5) * 0.4) * strength;
  half4 from = a.eval(xy + push * p * 2.0);
  half4 to = b.eval(xy - push * (1.0 - p) * 2.0);
  // The blend edge follows the noise so it melts in patches.
  float edge = smoothstep(0.0, 1.0, clamp((p * 1.6 - n * 0.6) * 1.4, 0.0, 1.0));
  return mix(from, to, half(edge));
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
  strength = 90,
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
                <ImageShader image={a} fit="cover" rect={{ x: 0, y: 0, width, height }} />
                <ImageShader image={b} fit="cover" rect={{ x: 0, y: 0, width, height }} />
              </Shader>
            </Fill>
          ) : (
            <>
              {a ? <SkImage image={a} x={0} y={0} width={width} height={height} fit="cover" /> : null}
              {b ? <SkImage image={b} x={0} y={0} width={width} height={height} fit="cover" opacity={fade} /> : null}
            </>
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
