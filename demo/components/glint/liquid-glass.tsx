import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Fill, Image as SkImage, ImageShader, Shader, Skia, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue, withSpring } from "react-native-reanimated";
import { useSkImage, type ImageSource } from "./use-skia-images";

/**
 * LiquidGlass — a pane of glass floats over a picture. Light bends at its
 * edges, the colors split a little, the middle magnifies, and a bright rim
 * catches the light. Press and drag to move the glass; it drifts on its own
 * otherwise.
 *
 * Runs on a phone. In a browser the Skia build can't run shaders over images,
 * so it shows the plain picture.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform shader image;
uniform float2 center;
uniform float2 halfSize;
uniform float corner;
uniform float strength;
uniform float lift;

float sdRoundBox(float2 p, float2 b, float r) {
  float2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

half4 main(float2 xy) {
  float2 p = xy - center;
  float d = sdRoundBox(p, halfSize, corner);
  half4 base = image.eval(xy);

  if (d > 0.0) {
    // Soft shadow under the glass, a little heavier when it is lifted.
    float shadow = exp(-d * 0.045) * 0.34 * (0.6 + 0.4 * lift);
    return half4(base.rgb * half(1.0 - shadow), base.a);
  }

  float minHalf = min(halfSize.x, halfSize.y);
  float depth = clamp(-d / minHalf, 0.0, 1.0);

  // Surface direction (points out of the glass), from the slope of the distance field.
  float e = 1.0;
  float2 grad = normalize(float2(
    sdRoundBox(p + float2(e, 0.0), halfSize, corner) - sdRoundBox(p - float2(e, 0.0), halfSize, corner),
    sdRoundBox(p + float2(0.0, e), halfSize, corner) - sdRoundBox(p - float2(0.0, e), halfSize, corner)
  ) + 0.0001);

  // Only a band near the edge bends light; the middle magnifies gently.
  float edgeW = minHalf * 0.55;
  float rimT = 1.0 - clamp(-d / edgeW, 0.0, 1.0);
  float bend = rimT * rimT * strength * edgeW * 0.7;
  float2 q = center + p * (1.0 - 0.10 * depth) + grad * bend;

  half r = image.eval(q + grad * bend * 0.12).r;
  half3 g = image.eval(q).rgb;
  half b = image.eval(q - grad * bend * 0.12).b;
  half3 col = half3(r, g.g, b);

  col = mix(col, half3(1.0), half(0.06 + 0.05 * lift));
  // Bright rim: strongest on the upper-left edge, a faint echo on the opposite side.
  float rim = smoothstep(-3.5, -0.5, d);
  float facing = dot(grad, normalize(float2(-0.7, -0.9)));
  col += half3(rim * (0.16 + 0.55 * max(facing, 0.0) + 0.14 * max(-facing, 0.0)));
  return half4(clamp(col, 0.0, 1.0), 1.0);
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] LiquidGlass shader failed to compile");

export type LiquidGlassProps = {
  /** Remote url (string) or a `require()`d asset (number). */
  source: ImageSource;
  width?: number;
  height?: number;
  borderRadius?: number;
  /** Size of the glass pane, in px. */
  lensWidth?: number;
  lensHeight?: number;
  /** Corner radius of the pane, in px. Half the height makes a pill. */
  lensRadius?: number;
  /** How hard the edges bend light, 0–1.5. */
  strength?: number;
  /** Drift around on its own when not touched. */
  idle?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function LiquidGlass({
  source,
  width = 320,
  height = 400,
  borderRadius = 24,
  lensWidth = 210,
  lensHeight = 110,
  lensRadius = 55,
  strength = 1,
  idle = true,
  style,
}: LiquidGlassProps) {
  const image = useSkImage(source);
  const target = useSharedValue({ x: width / 2, y: height / 2 });
  const pos = useSharedValue({ x: width / 2, y: height / 2 });
  const held = useSharedValue(0);
  const lift = useSharedValue(0);

  // The glass chases its target with a little weight. Idle: the target glides along a slow loop.
  useFrameCallback((info) => {
    const dt = Math.min((info.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (held.value === 0 && idle) {
      const t = info.timeSinceFirstFrame / 1000;
      target.value = { x: width * (0.5 + 0.2 * Math.sin(t * 0.6)), y: height * (0.5 + 0.18 * Math.sin(t * 0.43 + 1.3)) };
    }
    const k = 1 - Math.exp(-dt * 16);
    pos.value = { x: pos.value.x + (target.value.x - pos.value.x) * k, y: pos.value.y + (target.value.y - pos.value.y) * k };
  });

  const set = (e: GestureResponderEvent) => {
    target.value = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
  };
  const down = (e: GestureResponderEvent) => {
    set(e);
    held.value = 1;
    lift.value = withSpring(1, { damping: 14, stiffness: 160 });
  };
  const up = () => {
    held.value = 0;
    lift.value = withSpring(0, { damping: 16, stiffness: 120 });
  };

  const uniforms = useDerivedValue(() => ({
    center: vec(pos.value.x, pos.value.y),
    halfSize: vec((lensWidth / 2) * (1 + 0.04 * lift.value), (lensHeight / 2) * (1 + 0.04 * lift.value)),
    corner: lensRadius,
    strength,
    lift: lift.value,
  }));

  return (
    <View
      style={[{ width, height, borderRadius, overflow: "hidden", backgroundColor: "#18181b" }, style]}
      onTouchStart={down}
      onTouchMove={set}
      onTouchEnd={up}
      onTouchCancel={up}
    >
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {image && effect ? (
          <Fill>
            <Shader source={effect} uniforms={uniforms}>
              <ImageShader image={image} fit="cover" tx="clamp" ty="clamp" rect={{ x: 0, y: 0, width, height }} />
            </Shader>
          </Fill>
        ) : image ? (
          <SkImage image={image} x={0} y={0} width={width} height={height} fit="cover" />
        ) : null}
      </Canvas>
    </View>
  );
}
