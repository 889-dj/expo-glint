import type { ReactNode } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Fill, Shader, Skia, useClock, vec } from "@shopify/react-native-skia";
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withSpring } from "react-native-reanimated";

/**
 * HolographicCard — a card with a rainbow foil sheen and tiny glints that slide
 * across it as it tilts. Drag on the card to tilt it; it sways gently on its own
 * when left alone, so the foil always catches the light.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform float2 size;
uniform float2 tilt;
uniform float time;
uniform float intensity;

float hash(float2 p) {
  return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453);
}

half4 main(float2 xy) {
  float2 uv = xy / size;
  // Foil bands run diagonally and slide with the tilt.
  float band = dot(uv - 0.5, float2(0.85, 0.55)) * 3.2 + tilt.x * 1.7 + tilt.y * 0.9;
  float3 rainbow = mix(0.5 + 0.5 * cos(6.2831853 * (band + float3(0.0, 0.33, 0.67))), float3(1.0), 0.28);

  // A soft hot spot follows the tilt.
  float2 hot = 0.5 + tilt * 0.55;
  float2 dh = uv - hot;
  float spot = exp(-dot(dh, dh) * 5.5);

  // Fine glints, brightest inside the hot spot.
  float2 cell = floor(xy / 2.5);
  float n = hash(cell);
  float twinkle = 0.5 + 0.5 * sin(time * 2.4 + n * 40.0 + band * 6.0);
  float glint = step(0.985, n) * twinkle * (0.15 + 0.85 * spot);

  float a = (0.05 + 0.30 * spot) * intensity;
  float3 col = rainbow * a + float3(glint * 0.7 * intensity);
  float alpha = clamp(a + glint * intensity, 0.0, 1.0);
  return half4(half3(col), half(alpha));
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] HolographicCard shader failed to compile");

export type HolographicCardProps = {
  children?: ReactNode;
  width?: number;
  height?: number;
  borderRadius?: number;
  backgroundColor?: string;
  /** Foil strength, 0–1.5. */
  intensity?: number;
  /** How far the card leans, in degrees. */
  maxTilt?: number;
  /** Sway on its own when not touched. */
  idle?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function HolographicCard({
  children,
  width = 300,
  height = 190,
  borderRadius = 22,
  backgroundColor = "#0b0b12",
  intensity = 1,
  maxTilt = 14,
  idle = true,
  style,
}: HolographicCardProps) {
  const clock = useClock();
  const tilt = useSharedValue({ x: 0, y: 0 });
  const held = useSharedValue(0);

  const set = (e: GestureResponderEvent) => {
    const x = Math.min(Math.max(e.nativeEvent.locationX / width, 0), 1) * 2 - 1;
    const y = Math.min(Math.max(e.nativeEvent.locationY / height, 0), 1) * 2 - 1;
    tilt.value = { x, y };
  };
  const down = (e: GestureResponderEvent) => {
    held.value = withSpring(1, { damping: 18, stiffness: 200 });
    set(e);
  };
  const up = () => {
    // Fading `held` back to 0 eases the lean away; the tilt value itself can stay put.
    held.value = withSpring(0, { damping: 14, stiffness: 90 });
  };

  // The tilt the shader and the 3D lean both read: finger first, sway when idle.
  const effective = useDerivedValue(() => {
    const t = clock.value / 1000;
    const sway = idle ? 1 - held.value : 0;
    return {
      x: tilt.value.x * held.value + Math.sin(t * 0.9) * 0.55 * sway,
      y: tilt.value.y * held.value + Math.cos(t * 0.7) * 0.4 * sway,
    };
  });

  const lean = useAnimatedStyle(() => ({
    transform: [
      { perspective: 900 },
      { rotateX: `${-effective.value.y * maxTilt}deg` },
      { rotateY: `${effective.value.x * maxTilt}deg` },
    ],
  }));

  const uniforms = useDerivedValue(() => ({
    size: vec(width, height),
    tilt: vec(effective.value.x, effective.value.y),
    time: clock.value / 1000,
    intensity,
  }));

  return (
    <Animated.View style={[{ width, height }, lean, style]}>
      <View
        style={[styles.card, { width, height, borderRadius, backgroundColor }]}
        onTouchStart={down}
        onTouchMove={set}
        onTouchEnd={up}
        onTouchCancel={up}
      >
        {children}
        {effect ? (
          <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <Fill blendMode="screen">
              <Shader source={effect} uniforms={uniforms} />
            </Fill>
          </Canvas>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.18)",
  },
});
