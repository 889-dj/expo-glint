import { useMemo, useState } from "react";
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Canvas, Fill, Shader, Skia, vec } from "@shopify/react-native-skia";
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

/**
 * DotGrid — a field of dots that swell, glow and shove aside around your
 * finger, then settle back. A single cheap Skia shader draws every dot.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform float2 resolution;
uniform float spacing;
uniform float dotRadius;
uniform float2 touch;
uniform float strength;
uniform float influence;
uniform float3 color;
uniform float3 activeColor;

half4 main(float2 xy) {
  float2 cell = floor(xy / spacing);
  float2 c = (cell + 0.5) * spacing;
  float2 dv = c - touch;
  float d = length(dv);
  float f = exp(-(d * d) / (influence * influence)) * strength;

  // Push dots away from the finger, but keep each dot inside its own cell.
  float shift = 0.22 * spacing * f;
  float2 dir = d > 0.001 ? dv / d : float2(0.0);
  float2 pos = c + dir * shift;
  float r = dotRadius * (1.0 + 1.4 * f);
  r = min(r, 0.5 * spacing - shift - 0.5);

  float dist = distance(xy, pos);
  float a = smoothstep(r, r - 1.0, dist);
  float3 col = mix(color, activeColor, clamp(f * 1.3, 0.0, 1.0));
  return half4(half3(col * a), half(a));
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] DotGrid shader failed to compile");

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export type DotGridProps = {
  /** Distance between dot centers, in px. */
  spacing?: number;
  dotRadius?: number;
  color?: string;
  /** Color of dots near the finger. */
  activeColor?: string;
  /** Radius of the finger's influence, in px. */
  influence?: number;
  background?: string;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

export function DotGrid({
  spacing = 26,
  dotRadius = 2,
  color = "#3b3b52",
  activeColor = "#a78bfa",
  influence = 90,
  background = "#07070d",
  style,
  children,
}: DotGridProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const colorRgb = useMemo(() => hexToRgb(color), [color]);
  const activeRgb = useMemo(() => hexToRgb(activeColor), [activeColor]);
  const res = useSharedValue({ w: 1, h: 1 });
  res.value = { w: Math.max(box.w, 1), h: Math.max(box.h, 1) };

  const target = useSharedValue({ x: -1000, y: -1000 });
  const cur = useSharedValue({ x: -1000, y: -1000 });
  const strength = useSharedValue(0);

  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    const k = 1 - Math.exp(-dt * 16);
    cur.value = {
      x: cur.value.x + (target.value.x - cur.value.x) * k,
      y: cur.value.y + (target.value.y - cur.value.y) * k,
    };
  });

  const uniforms = useDerivedValue(() => ({
    resolution: vec(res.value.w, res.value.h),
    spacing,
    dotRadius,
    touch: vec(cur.value.x, cur.value.y),
    strength: strength.value,
    influence,
    color: colorRgb,
    activeColor: activeRgb,
  }));

  const down = (e: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = e.nativeEvent;
    target.value = { x, y };
    cur.value = { x, y };
    strength.value = withTiming(1, { duration: 220 });
  };
  const move = (e: GestureResponderEvent) => {
    target.value = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
  };
  const up = () => {
    strength.value = withTiming(0, { duration: 600 });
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
