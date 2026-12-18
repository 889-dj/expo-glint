import { useMemo, useState } from "react";
import { Dimensions, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Fill, Shader, Skia, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue } from "react-native-reanimated";

/**
 * MeshGradient — four colors drift slowly and melt into each other, like a
 * soft mesh gradient. Quiet by design: good behind text.
 *
 * Rendered at reduced resolution (`quality`) and scaled up; the result is
 * smooth anyway, so it looks the same and costs a fraction as much.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform float2 resolution;
uniform float time;
uniform float3 c0;
uniform float3 c1;
uniform float3 c2;
uniform float3 c3;

float wgt(float2 uv, float2 p) {
  float d = distance(uv, p);
  float k = d * d + 0.02;
  return 1.0 / (k * k);
}

half4 main(float2 xy) {
  float asp = resolution.x / resolution.y;
  float2 uv = float2(xy.x / resolution.x * asp, xy.y / resolution.y);

  float2 p0 = float2((0.22 + 0.16 * sin(time * 0.31)) * asp, 0.28 + 0.16 * cos(time * 0.27));
  float2 p1 = float2((0.78 + 0.14 * cos(time * 0.23)) * asp, 0.24 + 0.18 * sin(time * 0.35));
  float2 p2 = float2((0.30 + 0.18 * sin(time * 0.29 + 2.0)) * asp, 0.76 + 0.14 * cos(time * 0.33));
  float2 p3 = float2((0.74 + 0.16 * cos(time * 0.26 + 1.0)) * asp, 0.74 + 0.16 * sin(time * 0.3));

  float w0 = wgt(uv, p0);
  float w1 = wgt(uv, p1);
  float w2 = wgt(uv, p2);
  float w3 = wgt(uv, p3);
  float3 col = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / (w0 + w1 + w2 + w3);
  return half4(half3(clamp(col, 0.0, 1.0)), 1.0);
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] MeshGradient shader failed to compile");

function hexToRgb(hex: string): number[] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export type MeshGradientProps = {
  /** Four colors (hex). */
  colors?: [string, string, string, string];
  /** Drift speed multiplier. */
  speed?: number;
  /** Render scale, 0.2–1. */
  quality?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

export function MeshGradient({
  colors = ["#4b5b80", "#0a0f1e", "#2a2f4d", "#7083a8"],
  speed = 1,
  quality = 0.35,
  style,
  children,
}: MeshGradientProps) {
  const clock = useClock();
  const [box, setBox] = useState(() => {
    // Start from the window size so it draws on the first frame, then correct on layout.
    const win = Dimensions.get("window");
    return { w: win.width, h: win.height };
  });
  const q = Math.min(Math.max(quality, 0.2), 1);
  const cw = Math.max(box.w * q, 1);
  const ch = Math.max(box.h * q, 1);
  const rgb = useMemo(() => colors.map(hexToRgb), [colors]);

  const uniforms = useDerivedValue(() => ({
    resolution: vec(cw, ch),
    time: (clock.value / 1000) * speed,
    c0: rgb[0],
    c1: rgb[1],
    c2: rgb[2],
    c3: rgb[3],
  }));

  return (
    <View
      style={[styles.root, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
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
            transform: [{ translateX: (box.w - cw) / 2 }, { translateY: (box.h - ch) / 2 }, { scale: 1 / q }],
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

const styles = StyleSheet.create({ root: { overflow: "hidden", backgroundColor: "#0f172a" } });
