import { useMemo, useState } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, Fill, Shader, Skia, useClock, vec } from "@shopify/react-native-skia";
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useDragScrub } from "./use-drag-scrub";

/**
 * PlasmaBackground — domain-warped plasma rendered with a Skia shader.
 * Touch it and the plasma bends around your finger.
 *
 * `quality` renders at a lower resolution and scales up (plasma is smooth, so
 * 0.5 looks the same at ~4x less GPU cost).
 *
 * Drag and the plasma flows with your finger (and coasts back to idle).
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 * Also copy: use-drag-scrub.ts
 */

const SKSL = `
uniform float2 resolution;
uniform float time;
uniform float scale;
uniform float2 touch;
uniform float touchStrength;
uniform float3 colorA;
uniform float3 colorB;
uniform float3 colorC;

float hash(float2 p) {
  p = fract(p * float2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + float2(1.0, 0.0)), u.x),
             mix(hash(i + float2(0.0, 1.0)), hash(i + float2(1.0, 1.0)), u.x), u.y);
}

float fbm(float2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = p * 2.02 + float2(7.1, 3.7);
    a *= 0.5;
  }
  return v;
}

half4 main(float2 xy) {
  float2 p = (xy - 0.5 * resolution) / resolution.y * scale;
  float t = time * 0.35;

  // Bend the field around the touch point.
  float2 tp = (touch - 0.5 * resolution) / resolution.y * scale;
  float2 dp = p - tp;
  float falloff = exp(-dot(dp, dp) * 0.9) * touchStrength;
  p += dp * falloff * 0.9;

  float2 q = float2(fbm(p + t * 0.6), fbm(p + float2(5.2, 1.3) - t * 0.5));
  float2 r = float2(fbm(p + 2.6 * q + float2(1.7, 9.2) + t * 0.7),
                    fbm(p + 2.6 * q + float2(8.3, 2.8) - t * 0.6));
  float v = fbm(p + 2.6 * r);

  float3 col = mix(colorA, colorB, clamp(v * 1.6, 0.0, 1.0));
  col = mix(col, colorC, clamp(length(r) * 0.9 - 0.2, 0.0, 1.0));
  col *= 0.35 + 1.05 * v;
  col += pow(v, 3.0) * 0.25;
  col += falloff * 0.12;
  return half4(half3(clamp(col, 0.0, 1.0)), 1.0);
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] PlasmaBackground shader failed to compile");

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export type PlasmaBackgroundProps = {
  /** Three palette colors (hex). */
  colors?: [string, string, string];
  speed?: number;
  /** Zoom: higher = smaller, busier patterns. */
  scale?: number;
  /** Bend the plasma around touches. */
  interactive?: boolean;
  /** Render scale, 0.25–1. Lower is cheaper. */
  quality?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

export function PlasmaBackground({
  colors = ["#1e1b4b", "#ec4899", "#38bdf8"],
  speed = 1,
  scale = 3,
  interactive = true,
  quality = 0.5,
  style,
  children,
}: PlasmaBackgroundProps) {
  const clock = useClock();
  const drag = useDragScrub({ axis: "y", enabled: interactive });
  const [a, b, c] = useMemo(() => colors.map(hexToRgb), [colors]);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const q = Math.min(Math.max(quality, 0.25), 1);
  const cw = box.w * q;
  const ch = box.h * q;

  const res = useSharedValue({ w: 1, h: 1 });
  res.value = { w: Math.max(cw, 1), h: Math.max(ch, 1) };

  const target = useSharedValue({ x: 0, y: 0 });
  const cur = useSharedValue({ x: 0, y: 0 });
  const strength = useSharedValue(0);

  // Ease the touch point so the bend glides instead of snapping.
  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    const k = 1 - Math.exp(-dt * 14);
    cur.value = {
      x: cur.value.x + (target.value.x - cur.value.x) * k,
      y: cur.value.y + (target.value.y - cur.value.y) * k,
    };
  });

  const uniforms = useDerivedValue(() => ({
    resolution: vec(res.value.w, res.value.h),
    time: (clock.value / 1000) * speed + drag.offset.value * 0.006,
    scale,
    touch: vec(cur.value.x * q, cur.value.y * q),
    touchStrength: strength.value,
    colorA: a,
    colorB: b,
    colorC: c,
  }));

  const down = (e: GestureResponderEvent) => {
    drag.handlers.onTouchStart?.(e);
    const { locationX: x, locationY: y } = e.nativeEvent;
    target.value = { x, y };
    cur.value = { x, y };
    strength.value = withTiming(1, { duration: 300 });
  };
  const move = (e: GestureResponderEvent) => {
    drag.handlers.onTouchMove?.(e);
    target.value = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
  };
  const up = () => {
    drag.handlers.onTouchEnd?.();
    strength.value = withTiming(0, { duration: 700 });
  };

  return (
    <View
      style={[styles.root, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onTouchStart={interactive ? down : undefined}
      onTouchMove={interactive ? move : undefined}
      onTouchEnd={interactive ? up : undefined}
      onTouchCancel={interactive ? up : undefined}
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

const styles = StyleSheet.create({ root: { flex: 1, overflow: "hidden", backgroundColor: "#050510" } });
