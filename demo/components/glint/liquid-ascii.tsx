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
import { useDerivedValue, useSharedValue, withSpring } from "react-native-reanimated";

/**
 * LiquidAscii — a tank of water that sloshes from side to side, drawn entirely
 * in text characters. Press to drop a ripple; drag to stir the surface.
 *
 * The characters are drawn by the shader itself (. : - = + * # @ from light to
 * dense), so no font is needed and it looks the same everywhere, browsers
 * included. Rendered at reduced resolution (`quality`) and scaled up.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform float2 resolution;
uniform float2 cell;
uniform float time;
uniform float2 touch;
uniform float touchAmt;
uniform float rippleAge;
uniform float2 ripple;
uniform float level;
uniform float3 deep;
uniform float3 light;

// Height of the water surface (0 = top, 1 = bottom) above this point.
float surface(float2 q, float asp) {
  float t = time;
  // The whole tank sways: one big standing wave that swaps sides.
  float slosh = sin(q.x / asp * 3.14159 + t * 1.1) * cos(t * 0.55) * 0.06;
  float chop = sin(q.x * 9.0 + t * 1.6) * 0.012
             + sin(q.x * 17.0 - t * 2.1 + q.y * 5.0) * 0.006
             + sin(q.x * 5.0 + q.y * 3.0 + t * 0.8) * 0.01;
  // A tap sends rings outward and they die away.
  float2 dr = q - ripple;
  float dist = length(dr);
  float ring = sin(dist * 36.0 - rippleAge * 9.0) * exp(-rippleAge * 1.3) * exp(-dist * 2.2) * 0.06;
  ring *= step(0.0, rippleAge) * step(rippleAge, 5.0);
  // A finger pushes the water up under it.
  float2 dt = q - touch;
  float bump = exp(-dot(dt, dt) * 42.0) * touchAmt * 0.09;
  return level + slosh + chop + ring - bump;
}

float hash(float2 p) {
  return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453);
}

float sdBox(float2 p, float2 b) {
  float2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float sdSeg(float2 p, float2 a, float2 b) {
  float2 pa = p - a;
  float2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

// Distance to the shape of one character, in a cell that runs -1..1 on both axes.
float glyph(int lv, float2 p) {
  if (lv <= 0) return 9.0;
  if (lv == 1) return length(p - float2(0.0, 0.55)) - 0.17;
  if (lv == 2) return min(length(p - float2(0.0, -0.05)) - 0.16, length(p - float2(0.0, 0.55)) - 0.16);
  if (lv == 3) return sdBox(p, float2(0.55, 0.11));
  if (lv == 4) return min(sdBox(p - float2(0.0, -0.3), float2(0.55, 0.1)), sdBox(p - float2(0.0, 0.3), float2(0.55, 0.1)));
  if (lv == 5) return min(sdBox(p, float2(0.58, 0.11)), sdBox(p, float2(0.11, 0.7)));
  if (lv == 6) {
    float s = min(sdSeg(p, float2(-0.5, -0.55), float2(0.5, 0.55)), sdSeg(p, float2(0.5, -0.55), float2(-0.5, 0.55)));
    return min(s - 0.09, sdBox(p, float2(0.0, 0.7)) - 0.09);
  }
  if (lv == 7) {
    float v = min(sdBox(p - float2(-0.34, 0.0), float2(0.09, 0.75)), sdBox(p - float2(0.34, 0.0), float2(0.09, 0.75)));
    float h = min(sdBox(p - float2(0.0, -0.3), float2(0.7, 0.09)), sdBox(p - float2(0.0, 0.3), float2(0.7, 0.09)));
    return min(v, h);
  }
  float ring = abs(length(p * float2(1.0, 0.8)) - 0.62) - 0.11;
  return min(ring, length(p * float2(1.0, 0.8)) - 0.3);
}

half4 main(float2 xy) {
  float asp = resolution.x / resolution.y;
  float2 id = floor(xy / cell);
  float2 local = (xy / cell - id) * 2.0 - 1.0;
  // Look the water up at the centre of this cell, so each cell is one character.
  float2 cuv = (id + 0.5) * cell / resolution;
  float2 q = float2(cuv.x * asp, cuv.y);

  float top = surface(q, asp);
  float e = 0.01;
  float slope = (surface(q + float2(e, 0.0), asp) - surface(q - float2(e, 0.0), asp)) / (2.0 * e);

  float depth = cuv.y - top;
  float L = 0.0;
  if (depth >= 0.0) {
    float glow = exp(-depth * 9.0);
    // Tilted patches of the surface catch more light.
    float lit = clamp(0.5 - slope * 3.2, 0.0, 1.0);
    float caustic = 0.5 + 0.5 * sin(q.x * 26.0 + time * 2.0 + sin(q.y * 18.0 + time) * 2.2);
    L = 0.16 + 0.46 * glow + 0.3 * lit * exp(-depth * 3.0) + 0.1 * caustic * exp(-depth * 2.0);
    L += (hash(id + floor(time * 5.0)) - 0.5) * 0.07;
    // A bright foam line right at the surface.
    L = mix(L, 1.0, smoothstep(0.03, 0.0, depth));
  }
  L = clamp(L, 0.0, 1.0);

  int lv = int(L * 8.0 + 0.5);
  float sd = glyph(lv, local);
  float cov = 1.0 - smoothstep(0.0, 0.16, sd);
  float3 col = mix(deep, light, clamp(L * 1.15, 0.0, 1.0));
  return half4(half3(col * cov), half(cov));
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] LiquidAscii shader failed to compile");

function hexToRgb(hex: string): number[] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export type LiquidAsciiProps = {
  /** Character color in the shallows (hex). */
  color?: string;
  /** Character color in the depths (hex). */
  deepColor?: string;
  background?: string;
  /** Character height in px. Width is 60% of it. */
  cellSize?: number;
  /** Where the surface sits, 0 (top) to 1 (bottom). */
  level?: number;
  /** Sloshing speed multiplier. */
  speed?: number;
  /** Let touches make ripples and push the water. */
  interactive?: boolean;
  /** Render scale, 0.4–1. Lower is lighter on weak devices. */
  quality?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

export function LiquidAscii({
  color = "#9be7ff",
  deepColor = "#1d6fa5",
  background = "#04070d",
  cellSize = 12,
  level = 0.42,
  speed = 1,
  interactive = true,
  quality = 0.85,
  style,
  children,
}: LiquidAsciiProps) {
  const clock = useClock();
  const [box, setBox] = useState(() => {
    const win = Dimensions.get("window");
    return { w: win.width, h: win.height };
  });
  const q = Math.min(Math.max(quality, 0.4), 1);
  const cw = Math.max(box.w * q, 1);
  const ch = Math.max(box.h * q, 1);
  const rgb = useMemo(() => [deepColor, color].map(hexToRgb), [deepColor, color]);

  const touch = useSharedValue({ x: -9, y: -9 });
  const touchAmt = useSharedValue(0);
  const ripple = useSharedValue({ x: -9, y: -9, t0: 0 });

  const uniforms = useDerivedValue(() => {
    const asp = cw / ch;
    return {
      resolution: vec(cw, ch),
      cell: vec(cellSize * 0.6 * q, cellSize * q),
      time: (clock.value / 1000) * speed,
      touch: vec(touch.value.x * asp, touch.value.y),
      touchAmt: touchAmt.value,
      rippleAge: ripple.value.t0 === 0 ? -1 : (Date.now() - ripple.value.t0) / 1000,
      ripple: vec(ripple.value.x * asp, ripple.value.y),
      level,
      deep: rgb[0],
      light: rgb[1],
    };
  });

  // Touch positions are stored 0–1 so they don't depend on the render scale.
  const norm = (e: GestureResponderEvent) => ({
    x: Math.min(Math.max(e.nativeEvent.locationX / box.w, 0), 1),
    y: Math.min(Math.max(e.nativeEvent.locationY / box.h, 0), 1),
  });
  const down = (e: GestureResponderEvent) => {
    if (!interactive) return;
    const p = norm(e);
    touch.value = p;
    ripple.value = { x: p.x, y: p.y, t0: Date.now() };
    touchAmt.value = withSpring(1, { damping: 14, stiffness: 140 });
  };
  const move = (e: GestureResponderEvent) => {
    if (!interactive) return;
    touch.value = norm(e);
  };
  const up = () => {
    touchAmt.value = withSpring(0, { damping: 16, stiffness: 100 });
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
