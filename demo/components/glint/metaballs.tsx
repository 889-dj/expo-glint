import { useMemo, useState } from "react";
import {
  Dimensions,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, Fill, Shader, Skia, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue, withSpring } from "react-native-reanimated";

/**
 * Metaballs — blobs that drift, pull toward each other and fuse into one body
 * of liquid. Press and drag to add your own blob and merge things with it.
 *
 * One shader sums a "field" around every ball, then draws wherever the field
 * is strong enough, which is what makes the edges melt together.
 * Rendered at reduced resolution (`quality`) and scaled up.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform float2 resolution;
uniform float time;
uniform float2 touch;
uniform float touchAmt;
uniform float count;
uniform float threshold;
uniform float3 c0;
uniform float3 c1;
uniform float3 bg;

half4 main(float2 xy) {
  float m = min(resolution.x, resolution.y);
  float2 uv = (xy - resolution * 0.5) / m;
  float2 span = resolution * 0.5 / m * 0.78;

  float f = 0.0;
  for (int i = 0; i < 10; i++) {
    float fi = float(i);
    float on = step(fi + 0.5, count);
    float2 c = float2(
      sin(time * (0.35 + 0.11 * fi) + fi * 2.3) * span.x,
      cos(time * (0.29 + 0.09 * fi) + fi * 1.7) * span.y
    );
    float r = 0.115 + 0.06 * fract(fi * 0.37);
    float2 d = uv - c;
    f += on * r * r / (dot(d, d) + 0.0001);
  }
  float2 tc = (touch - resolution * 0.5) / m;
  float rt = 0.16 * touchAmt;
  float2 dt = uv - tc;
  f += rt * rt / (dot(dt, dt) + 0.0001);

  float edge = smoothstep(threshold - 0.05, threshold + 0.05, f);
  float t = clamp(xy.y / resolution.y * 0.8 + xy.x / resolution.x * 0.4, 0.0, 1.0);
  float3 body = mix(c0, c1, t);
  // Brighter toward the middle of a blob, so each one looks rounded.
  body += 0.22 * smoothstep(threshold, threshold * 4.0, f);
  float halo = smoothstep(threshold * 0.25, threshold, f) * (1.0 - edge);
  float3 col = bg + (body - bg) * edge + body * halo * 0.22;
  return half4(half3(clamp(col, 0.0, 1.0)), 1.0);
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] Metaballs shader failed to compile");

function hexToRgb(hex: string): number[] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export type MetaballsProps = {
  /** Two gradient colors for the liquid (hex). */
  colors?: [string, string];
  background?: string;
  /** Number of drifting balls, 1–10. */
  count?: number;
  /** Drift speed multiplier. */
  speed?: number;
  /** Field level where the surface appears. Lower = fatter, gooier. */
  threshold?: number;
  /** Let a press add a blob under your finger. */
  interactive?: boolean;
  /** Render scale, 0.25–1. */
  quality?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

export function Metaballs({
  colors = ["#a78bfa", "#38bdf8"],
  background = "#07070d",
  count = 7,
  speed = 1,
  threshold = 1,
  interactive = true,
  quality = 0.5,
  style,
  children,
}: MetaballsProps) {
  const clock = useClock();
  const [box, setBox] = useState(() => {
    const win = Dimensions.get("window");
    return { w: win.width, h: win.height };
  });
  const q = Math.min(Math.max(quality, 0.25), 1);
  const cw = Math.max(box.w * q, 1);
  const ch = Math.max(box.h * q, 1);
  const rgb = useMemo(() => [...colors, background].map(hexToRgb), [colors, background]);
  const n = Math.min(Math.max(Math.round(count), 1), 10);

  const target = useSharedValue({ x: cw / 2, y: ch / 2 });
  const pos = useSharedValue({ x: cw / 2, y: ch / 2 });
  const amt = useSharedValue(0);

  // Ease the blob toward the finger so it trails like it has weight.
  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    const k = 1 - Math.exp(-dt * 14);
    pos.value = { x: pos.value.x + (target.value.x - pos.value.x) * k, y: pos.value.y + (target.value.y - pos.value.y) * k };
  });

  const uniforms = useDerivedValue(() => ({
    resolution: vec(cw, ch),
    time: (clock.value / 1000) * speed,
    touch: vec(pos.value.x, pos.value.y),
    touchAmt: amt.value,
    count: n,
    threshold,
    c0: rgb[0],
    c1: rgb[1],
    bg: rgb[2],
  }));

  const down = (e: GestureResponderEvent) => {
    if (!interactive) return;
    const p = { x: e.nativeEvent.locationX * q, y: e.nativeEvent.locationY * q };
    target.value = p;
    pos.value = p;
    amt.value = withSpring(1, { damping: 12, stiffness: 160 });
  };
  const move = (e: GestureResponderEvent) => {
    if (!interactive) return;
    target.value = { x: e.nativeEvent.locationX * q, y: e.nativeEvent.locationY * q };
  };
  const up = () => {
    amt.value = withSpring(0, { damping: 16, stiffness: 120 });
  };

  return (
    <View
      style={[styles.root, { backgroundColor: background }, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onTouchStart={down}
      onTouchMove={move}
      onTouchEnd={up}
      onTouchCancel={up}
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

const styles = StyleSheet.create({ root: { overflow: "hidden" } });
