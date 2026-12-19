import { useState } from "react";
import {
  Dimensions,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, Fill, Shader, Skia, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue, withTiming } from "react-native-reanimated";

/**
 * FluidCursor — a ribbon of glowing, color-shifting smoke that follows your
 * finger and swirls as it fades. Drag anywhere.
 *
 * A chain of points chases the finger; one shader adds a soft glow around each
 * and warps the result so it reads as liquid rather than dots.
 * Rendered at reduced resolution (`quality`) and scaled up.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const POINTS = 24;

const SKSL = `
uniform float2 resolution;
uniform float time;
uniform float2 pts[${POINTS}];
uniform float radius;
uniform float fade;
uniform float hueShift;

float3 hue(float h) {
  return 0.5 + 0.5 * cos(6.2831853 * (h + float3(0.0, 0.33, 0.67)));
}

half4 main(float2 xy) {
  // Warp the lookup a little so the glow ripples like smoke.
  float2 p = xy + radius * 0.35 * float2(
    sin(xy.y * 0.045 + time * 2.0),
    cos(xy.x * 0.045 + time * 1.7)
  );
  float3 acc = float3(0.0);
  for (int i = 0; i < ${POINTS}; i++) {
    float k = float(i) / ${POINTS}.0;
    float r = radius * (1.0 - 0.7 * k);
    float2 d = p - pts[i];
    float w = exp(-dot(d, d) / (r * r)) * (1.0 - k) * fade;
    acc += hue(hueShift + k * 0.55) * w;
  }
  float3 col = 1.0 - exp(-acc * 1.3);
  float a = max(col.r, max(col.g, col.b));
  return half4(half3(col), half(a));
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] FluidCursor shader failed to compile");

export type FluidCursorProps = {
  /** Glow radius of the head, in px. */
  size?: number;
  /** 0–1: how tightly the ribbon follows. Lower = longer, lazier tail. */
  tightness?: number;
  /** How fast the colors cycle. */
  colorSpeed?: number;
  /** Render scale, 0.25–1. */
  quality?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

export function FluidCursor({
  size = 70,
  tightness = 0.5,
  colorSpeed = 0.08,
  quality = 0.4,
  style,
  children,
}: FluidCursorProps) {
  const clock = useClock();
  const [box, setBox] = useState(() => {
    const win = Dimensions.get("window");
    return { w: win.width, h: win.height };
  });
  const q = Math.min(Math.max(quality, 0.25), 1);
  const cw = Math.max(box.w * q, 1);
  const ch = Math.max(box.h * q, 1);

  const target = useSharedValue({ x: -999, y: -999 });
  const chain = useSharedValue<number[]>(new Array(POINTS * 2).fill(-999));
  const fade = useSharedValue(0);

  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    const head = 1 - Math.exp(-dt * 26);
    const tail = 1 - Math.exp(-dt * (8 + tightness * 26));
    const prev = chain.value;
    const next = new Array(POINTS * 2);
    for (let i = 0; i < POINTS; i++) {
      const gx = i === 0 ? target.value.x : next[(i - 1) * 2];
      const gy = i === 0 ? target.value.y : next[(i - 1) * 2 + 1];
      const k = i === 0 ? head : tail;
      next[i * 2] = prev[i * 2] + (gx - prev[i * 2]) * k;
      next[i * 2 + 1] = prev[i * 2 + 1] + (gy - prev[i * 2 + 1]) * k;
    }
    chain.value = next;
  });

  const uniforms = useDerivedValue(() => ({
    resolution: vec(cw, ch),
    time: clock.value / 1000,
    pts: chain.value,
    radius: size * q,
    fade: fade.value,
    hueShift: (clock.value / 1000) * colorSpeed,
  }));

  const down = (e: GestureResponderEvent) => {
    const x = e.nativeEvent.locationX * q;
    const y = e.nativeEvent.locationY * q;
    target.value = { x, y };
    // Start the whole ribbon at the finger so it doesn't fly in from the corner.
    const next = new Array(POINTS * 2);
    for (let i = 0; i < POINTS; i++) {
      next[i * 2] = x;
      next[i * 2 + 1] = y;
    }
    chain.value = next;
    fade.value = withTiming(1, { duration: 180 });
  };
  const move = (e: GestureResponderEvent) => {
    target.value = { x: e.nativeEvent.locationX * q, y: e.nativeEvent.locationY * q };
  };
  const up = () => {
    fade.value = withTiming(0, { duration: 900 });
  };

  return (
    <View
      style={[styles.root, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onTouchStart={down}
      onTouchMove={move}
      onTouchEnd={up}
      onTouchCancel={up}
    >
      {children}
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
    </View>
  );
}

const styles = StyleSheet.create({ root: { overflow: "hidden" } });
