import { useMemo, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Fill, Shader, Skia, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useSharedValue } from "react-native-reanimated";
import { useDragScrub } from "./use-drag-scrub";

/**
 * StarfieldBackground — three layers of twinkling stars drifting at different
 * speeds (parallax), rendered with a cheap Skia shader. Transparent between
 * stars, so `background` shows through.
 *
 * Drag up or down and the stars glide with you, with the near layers moving
 * faster than the far ones. They coast, then return to their slow drift.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 * Also copy: use-drag-scrub.ts
 */

const SKSL = `
uniform float2 resolution;
uniform float time;
uniform float density;
uniform float speed;
uniform float scroll;
uniform float3 tint;

float hash21(float2 p) {
  p = fract(p * float2(233.34, 851.73));
  p += dot(p, p + 23.45);
  return fract(p.x * p.y);
}

float starLayer(float2 uv, float scale, float t) {
  float2 g = uv * scale;
  float2 id = floor(g);
  float2 f = fract(g) - 0.5;
  float h = hash21(id);
  float2 off = (float2(hash21(id + 7.1), hash21(id + 13.7)) - 0.5) * 0.6;
  float d = length(f - off);
  float size = mix(0.02, 0.075, fract(h * 17.0));
  float star = smoothstep(size, 0.0, d);
  float glow = smoothstep(size * 4.0, 0.0, d) * 0.25;
  float tw = 0.55 + 0.45 * sin(t * (1.0 + 3.0 * fract(h * 31.0)) + h * 6.2831);
  float keep = step(1.0 - density, h);
  return (star + glow) * tw * keep;
}

half4 main(float2 xy) {
  float2 uv = xy / resolution.y;
  float3 col = float3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float2 p = uv + float2(fi * 3.7, time * speed * 0.02 * (1.0 + fi) - scroll * (0.45 + 0.35 * fi));
    float s = starLayer(p, 8.0 + fi * 9.0, time);
    float3 c = mix(float3(1.0), tint, fract(fi * 0.37 + 0.2));
    col += c * s * (0.55 + 0.15 * fi);
  }
  float a = clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
  return half4(half3(min(col, float3(a))), half(a));
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] StarfieldBackground shader failed to compile");

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export type StarfieldBackgroundProps = {
  /** Fraction of grid cells that contain a star, 0–1. */
  density?: number;
  /** Drift speed multiplier. Negative drifts the other way. */
  speed?: number;
  /** Let dragging scroll the sky. */
  interactive?: boolean;
  /** Secondary star color (hex) mixed in for variety. */
  tint?: string;
  background?: string;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

export function StarfieldBackground({
  density = 0.35,
  speed = 1,
  interactive = true,
  tint = "#93c5fd",
  background = "#03030a",
  style,
  children,
}: StarfieldBackgroundProps) {
  const clock = useClock();
  const drag = useDragScrub({ axis: "y", enabled: interactive });
  const tintRgb = useMemo(() => hexToRgb(tint), [tint]);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const res = useSharedValue({ w: 1, h: 1 });
  res.value = { w: Math.max(box.w, 1), h: Math.max(box.h, 1) };

  const uniforms = useDerivedValue(() => ({
    resolution: vec(res.value.w, res.value.h),
    time: clock.value / 1000,
    density,
    speed,
    scroll: drag.offset.value / res.value.h,
    tint: tintRgb,
  }));

  return (
    <View
      style={[styles.root, { backgroundColor: background }, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      {...drag.handlers}
    >
      {effect && box.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Fill>
            <Shader source={effect} uniforms={uniforms} />
          </Fill>
        </Canvas>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, overflow: "hidden" } });
