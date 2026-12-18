import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dimensions,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, Fill, Shader, Skia, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useSharedValue } from "react-native-reanimated";

/**
 * RippleWater — a calm gradient surface. Touch it and rings spread out and
 * fade, overlapping like water. Optionally drops an occasional ripple on its
 * own so it's alive before anyone touches it.
 *
 * Rendered at reduced resolution (`quality`) and scaled up; ripples are soft,
 * so it looks the same and costs a fraction as much.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform float2 resolution;
uniform float time;
uniform float3 colorA;
uniform float3 colorB;
uniform float3 r0;
uniform float3 r1;
uniform float3 r2;
uniform float3 r3;
uniform float3 r4;
uniform float3 r5;

float ring(float2 xy, float3 r) {
  if (r.z < 0.0) return 0.0;
  float d = distance(xy, r.xy) / resolution.y;
  float x = d - r.z * 0.5;
  float env = exp(-abs(x) * 10.0) * exp(-r.z * 1.3);
  return sin(x * 60.0) * env;
}

half4 main(float2 xy) {
  float2 uv = xy / resolution;
  float t = clamp(uv.y + 0.1 * sin(uv.x * 3.5 + time * 0.35), 0.0, 1.0);
  float3 base = mix(colorA, colorB, t);

  float w = ring(xy, r0) + ring(xy, r1) + ring(xy, r2) + ring(xy, r3) + ring(xy, r4) + ring(xy, r5);
  float3 col = base + w * float3(0.20, 0.26, 0.34);
  return half4(half3(clamp(col, 0.0, 1.0)), 1.0);
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] RippleWater shader failed to compile");

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const SLOTS = 6;
const LIFETIME = 3.4; // seconds

export type RippleWaterProps = {
  /** Top and bottom colors of the water (hex). */
  colors?: [string, string];
  /** Drop an occasional ripple by itself. */
  idle?: boolean;
  /** Render scale, 0.25–1. */
  quality?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

type Ripple = { x: number; y: number; t0: number };

export function RippleWater({
  colors = ["#0b1220", "#1e3a5f"],
  idle = true,
  quality = 0.5,
  style,
  children,
}: RippleWaterProps) {
  const clock = useClock();
  const [a, b] = useMemo(() => colors.map(hexToRgb), [colors]);
  const [box, setBox] = useState(() => {
    // Start from the window size so it draws on the first frame, then correct on layout.
    const win = Dimensions.get("window");
    return { w: win.width, h: win.height };
  });
  const q = Math.min(Math.max(quality, 0.25), 1);
  const cw = box.w * q;
  const ch = box.h * q;
  const res = useSharedValue({ w: 1, h: 1 });
  res.value = { w: Math.max(cw, 1), h: Math.max(ch, 1) };

  const ripples = useSharedValue<Ripple[]>(Array.from({ length: SLOTS }, () => ({ x: 0, y: 0, t0: -1e9 })));
  const next = useRef(0);
  const last = useRef({ x: -999, y: -999, t: 0 });

  const spawn = (x: number, y: number) => {
    const list = ripples.value.slice();
    list[next.current % SLOTS] = { x: x * q, y: y * q, t0: Date.now() };
    next.current++;
    ripples.value = list;
  };

  useEffect(() => {
    if (!idle || box.w === 0) return;
    const id = setInterval(() => spawn(Math.random() * box.w, Math.random() * box.h), 2600);
    spawn(box.w * 0.5, box.h * 0.4);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idle, box.w, box.h]);

  const uniforms = useDerivedValue(() => {
    // Reading `clock` here also makes this re-run every frame. Ripples are
    // timed with Date.now() because the JS thread can't read the clock reliably.
    const frame = clock.value;
    const now = Date.now();
    const out: Record<string, number | number[] | ReturnType<typeof vec>> = {
      resolution: vec(res.value.w, res.value.h),
      time: frame / 1000,
      colorA: a,
      colorB: b,
    };
    for (let i = 0; i < SLOTS; i++) {
      const r = ripples.value[i];
      const age = (now - r.t0) / 1000;
      out[`r${i}`] = age > LIFETIME || age < 0 ? [0, 0, -1] : [r.x, r.y, age];
    }
    return out as never;
  });

  const onStart = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    last.current = { x, y, t: Date.now() };
    spawn(x, y);
  };
  const onMove = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    const l = last.current;
    if (Math.hypot(x - l.x, y - l.y) > 56 && Date.now() - l.t > 110) {
      last.current = { x, y, t: Date.now() };
      spawn(x, y);
    }
  };

  return (
    <View
      style={[styles.root, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onTouchStart={onStart}
      onTouchMove={onMove}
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

const styles = StyleSheet.create({ root: { flex: 1, overflow: "hidden", backgroundColor: "#0b1220" } });
