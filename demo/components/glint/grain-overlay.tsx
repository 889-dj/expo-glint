import { StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Fill, Shader, Skia, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useSharedValue } from "react-native-reanimated";
import { useState } from "react";
import { View } from "react-native";

/**
 * GrainOverlay — animated film grain laid over whatever is behind it. Place
 * it as a sibling after your content; it ignores touches.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform float2 resolution;
uniform float time;
uniform float amount;
uniform float grainSize;
uniform float fps;

float hash(float2 p) {
  p = fract(p * float2(443.897, 441.423));
  p += dot(p, p + 19.19);
  return fract(p.x * p.y);
}

half4 main(float2 xy) {
  float2 cell = floor(xy / grainSize);
  float frame = floor(time * fps);
  float n = hash(cell + frame * 37.7);
  float a = amount * abs(n - 0.5) * 2.0;
  float lum = n > 0.5 ? 1.0 : 0.0;
  return half4(half3(lum * a), half(a));
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] GrainOverlay shader failed to compile");

export type GrainOverlayProps = {
  /** Grain strength, 0–1. */
  amount?: number;
  /** Size of each grain speck, in px. */
  grainSize?: number;
  /** How many times per second the grain changes. */
  fps?: number;
  style?: StyleProp<ViewStyle>;
};

export function GrainOverlay({ amount = 0.18, grainSize = 1.5, fps = 24, style }: GrainOverlayProps) {
  const clock = useClock();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const res = useSharedValue({ w: 1, h: 1 });
  res.value = { w: Math.max(box.w, 1), h: Math.max(box.h, 1) };

  const uniforms = useDerivedValue(() => ({
    resolution: vec(res.value.w, res.value.h),
    time: clock.value / 1000,
    amount,
    grainSize,
    fps,
  }));

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {effect && box.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Fill>
            <Shader source={effect} uniforms={uniforms} />
          </Fill>
        </Canvas>
      ) : null}
    </View>
  );
}
