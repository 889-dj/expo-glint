import { useMemo, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Fill, Shader, Skia, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useSharedValue } from "react-native-reanimated";
import { useDragScrub } from "./use-drag-scrub";

/**
 * AuroraBackground — soft, drifting aurora curtains rendered with a Skia shader.
 * Transparent where there is no aurora, so `background` (or what's behind) shows through.
 *
 * `quality` renders the shader at a lower resolution and scales it up. The
 * effect is smooth by nature, so 0.5 looks the same and costs ~4x less GPU.
 *
 * Drag up or down and the aurora flows with your finger (then coasts back to
 * its idle drift). Set `interactive={false}` to turn that off.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 * Also copy: use-drag-scrub.ts
 */

const SKSL = `
uniform float2 resolution;
uniform float time;
uniform float amplitude;
uniform float blend;
uniform float3 colorA;
uniform float3 colorB;
uniform float3 colorC;

float3 mod289v3(float3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
float2 mod289v2(float2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
float3 permute(float3 x) { return mod289v3(((x * 34.0) + 1.0) * x); }

// 2D simplex noise (McEwan / Gustavson, MIT).
float snoise(float2 v) {
  const float4 C = float4(0.211324865405187, 0.366025403784439,
                         -0.577350269189626, 0.024390243902439);
  float2 i = floor(v + dot(v, C.yy));
  float2 x0 = v - i + dot(i, C.xx);
  float2 i1 = (x0.x > x0.y) ? float2(1.0, 0.0) : float2(0.0, 1.0);
  float4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289v2(i);
  float3 p = permute(permute(i.y + float3(0.0, i1.y, 1.0)) + i.x + float3(0.0, i1.x, 1.0));
  float3 m = max(0.5 - float3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  float3 x = 2.0 * fract(p * C.www) - 1.0;
  float3 h = abs(x) - 0.5;
  float3 ox = floor(x + 0.5);
  float3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  float3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

half4 main(float2 xy) {
  float2 uv = xy / resolution;
  float t = time;

  // Horizontal color ramp: A -> B -> C.
  float3 ramp = uv.x < 0.5
    ? mix(colorA, colorB, uv.x * 2.0)
    : mix(colorB, colorC, (uv.x - 0.5) * 2.0);

  // Slow large waves + finer ripples decide where the curtain's lower edge sits.
  float wave = snoise(float2(uv.x * 1.6 + t * 0.07, t * 0.18)) * amplitude;
  float ripple = snoise(float2(uv.x * 5.0 - t * 0.11, t * 0.32)) * 0.07 * amplitude;
  float edge = 0.50 + 0.22 * wave + ripple;

  // Bright at the lower edge, fading up (slowly) and down (quickly).
  float d = edge - uv.y;
  float up = exp(-max(d, 0.0) * 2.4);
  float down = smoothstep(-0.02 - 0.22 * blend, 0.0, d);
  float body = up * down;

  // Vertical light rays inside the curtain.
  float rays = 0.62 + 0.38 * snoise(float2(uv.x * 24.0 + wave * 2.0, t * 0.28));

  float3 rgb = ramp * body * rays * 1.35;
  float a = clamp(max(rgb.r, max(rgb.g, rgb.b)), 0.0, 1.0);
  return half4(half3(min(rgb, float3(a))), half(a));
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] AuroraBackground shader failed to compile");

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export type AuroraBackgroundProps = {
  /** Three ramp colors (hex), left to right. */
  colors?: [string, string, string];
  /** Animation speed multiplier. */
  speed?: number;
  /** Height of the waves, ~0.5–1.5. */
  amplitude?: number;
  /** Softness of the curtain's lower edge, 0–1. */
  blend?: number;
  /** Render scale, 0.25–1. Lower is cheaper; 0.5 is visually identical. */
  quality?: number;
  /** Let dragging scrub the animation. */
  interactive?: boolean;
  background?: string;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

export function AuroraBackground({
  colors = ["#34d399", "#6366f1", "#a855f7"],
  speed = 1,
  amplitude = 1,
  blend = 0.6,
  quality = 0.5,
  interactive = true,
  background = "#04040c",
  style,
  children,
}: AuroraBackgroundProps) {
  const clock = useClock();
  const drag = useDragScrub({ axis: "y", enabled: interactive });
  const [a, b, c] = useMemo(() => colors.map(hexToRgb), [colors]);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const q = Math.min(Math.max(quality, 0.25), 1);
  const cw = box.w * q;
  const ch = box.h * q;
  const res = useSharedValue({ w: 1, h: 1 });
  res.value = { w: Math.max(cw, 1), h: Math.max(ch, 1) };

  const uniforms = useDerivedValue(() => ({
    resolution: vec(res.value.w, res.value.h),
    time: (clock.value / 1000) * speed + drag.offset.value * 0.006,
    amplitude,
    blend,
    colorA: a,
    colorB: b,
    colorC: c,
  }));

  return (
    <View
      style={[styles.root, { backgroundColor: background }, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      {...drag.handlers}
    >
      {effect && box.w > 0 ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: cw,
            height: ch,
            transform: [
              { translateX: (box.w - cw) / 2 },
              { translateY: (box.h - ch) / 2 },
              { scale: 1 / q },
            ],
          }}
        >
        <Canvas style={{ width: cw, height: ch }}>
          <Fill>
            <Shader source={effect} uniforms={uniforms} />
          </Fill>
        </Canvas>
        </View>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ root: { flex: 1, overflow: "hidden" } });
