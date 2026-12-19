import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Fill, Image as SkImage, ImageShader, Shader, Skia } from "@shopify/react-native-skia";
import { Easing, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";
import { useSkImages, type ImageSource } from "./use-skia-images";

/**
 * PixelTransition — one picture breaks into blocks, the blocks flip over in a
 * random order, and the next picture shows through. Tap or swipe to advance,
 * tap a dot to jump, or let it autoplay.
 *
 * Runs on a phone. In a browser the Skia build can't run shaders over images,
 * so it falls back to a plain crossfade.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform shader a;
uniform shader b;
uniform float progress;
uniform float block;

float hash(float2 p) {
  return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453);
}

half4 main(float2 xy) {
  float2 cell = floor(xy / block);
  float n = hash(cell);
  // Each block starts at its own moment, then takes 40% of the transition.
  float t = clamp((progress - n * 0.6) / 0.4, 0.0, 1.0);
  float mid = sin(t * 3.14159265);
  // Mid-flip the block is pixelated: it samples from its own centre.
  float2 snap = (cell + 0.5) * block;
  float2 p = mix(xy, snap, mid * 0.92);
  half4 from = a.eval(p);
  half4 to = b.eval(p);
  half4 col = mix(from, to, half(step(0.5, t)));
  col.rgb += half(mid * 0.14);
  return col;
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] PixelTransition shader failed to compile");

export type PixelTransitionProps = {
  images: readonly ImageSource[];
  width?: number;
  height?: number;
  borderRadius?: number;
  /** Block size in px. */
  block?: number;
  /** Transition time in ms. */
  duration?: number;
  /** Autoplay delay in ms. 0 turns autoplay off. */
  interval?: number;
  dots?: boolean;
  onChange?: (index: number) => void;
  style?: StyleProp<ViewStyle>;
};

export function PixelTransition({
  images,
  width = 320,
  height = 400,
  borderRadius = 24,
  block = 28,
  duration = 1100,
  interval = 0,
  dots = true,
  onChange,
  style,
}: PixelTransitionProps) {
  const imgs = useSkImages(images);
  const count = images.length;
  const [pair, setPair] = useState({ from: 0, to: 0 });
  const progress = useSharedValue(0);
  const busy = useRef(false);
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
    progress.value = withTiming(1, { duration, easing: Easing.inOut(Easing.quad) });
    onChange?.(pair.to);
    const id = setTimeout(() => {
      setPair({ from: pair.to, to: pair.to });
      progress.value = 0;
      busy.current = false;
    }, duration + 30);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pair.from, pair.to]);

  useEffect(() => {
    if (!interval || count < 2) return;
    const id = setInterval(() => goTo(current + 1), interval);
    return () => clearInterval(id);
  }, [interval, count, current, goTo]);

  const uniforms = useDerivedValue(() => ({ progress: progress.value, block }));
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
    else goTo(current + 1);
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
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          {a && b && effect ? (
            <Fill>
              <Shader source={effect} uniforms={uniforms}>
                <ImageShader image={a} fit="cover" tx="clamp" ty="clamp" rect={{ x: 0, y: 0, width, height }} />
                <ImageShader image={b} fit="cover" tx="clamp" ty="clamp" rect={{ x: 0, y: 0, width, height }} />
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
