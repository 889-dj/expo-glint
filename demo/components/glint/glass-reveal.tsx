import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Fill, Image as SkImage, ImageShader, Shader, Skia } from "@shopify/react-native-skia";
import { useDerivedValue, useFrameCallback, useSharedValue } from "react-native-reanimated";
import { useSkImage, type ImageSource } from "./use-skia-images";

/**
 * GlassReveal — a picture seen through ribbed, frosted glass, with a clear
 * window that follows your finger. Outside the window the picture is bent,
 * split and softened by the flutes; inside it is sharp.
 *
 * Runs on a phone. In a browser the Skia build can't run shaders over images,
 * so it shows the plain picture.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform shader image;
uniform float2 size;
uniform float2 center;
uniform float radius;
uniform float soft;
uniform float pitch;
uniform float distort;
uniform float aberr;
uniform float grain;
uniform float shape;
uniform float time;
uniform half3 tint;

float hash(float2 p) {
  return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453);
}

half4 frosted(float2 xy) {
  // Reeded glass: every flute is a thin cylindrical lens, so it shows a
  // squeezed slice of the picture around its own middle.
  float cell = floor(xy.x / pitch);
  float mid = (cell + 0.5) * pitch;
  float fr = (xy.x - mid) / pitch;              // -0.5 .. 0.5 across the flute
  float sway = sin(xy.y * 0.015 + time * 0.5 + cell * 1.3) * pitch * 0.12;
  float2 p = float2(mid + fr * pitch * (1.0 - distort) * 2.4 + sway, xy.y);
  float s = aberr * (0.4 + abs(fr) * 1.6);
  half r = image.eval(p + float2(s, 0.0)).r;
  half g = image.eval(p).g;
  half b = image.eval(p - float2(s, 0.0)).b;
  half3 c = half3(r, g, b);
  // A touch of vertical smear, so it reads as glass and not a mosaic.
  c = (c * 2.0 + image.eval(p + float2(0.0, 5.0)).rgb + image.eval(p - float2(0.0, 5.0)).rgb) * 0.25;
  c = mix(c, tint, 0.07);
  // Ribbing: dark seam between flutes, soft highlight along one side.
  float a = abs(fr) * 2.0;
  c *= half(1.0 - smoothstep(0.82, 1.0, a) * 0.35);
  c += half(smoothstep(0.0, 0.5, -fr) * smoothstep(0.5, 0.0, -fr - 0.2) * 0.05);
  c += half(smoothstep(0.55, 0.9, 1.0 - a) * 0.04);
  float n = hash(floor(xy) + floor(time * 24.0));
  c += half((n - 0.5) * grain);
  return half4(c, 1.0);
}

half4 main(float2 xy) {
  float2 d = xy - center;
  float dist = shape < 0.5 ? length(d) : max(abs(d.x), abs(d.y));
  float m = 1.0 - smoothstep(radius - soft, radius + soft, dist);
  half4 clear = image.eval(xy);
  half4 glass = frosted(xy);
  half4 o = mix(glass, clear, half(m));
  // Thin bright rim where the window meets the glass.
  float rim = smoothstep(radius - soft, radius, dist) * (1.0 - smoothstep(radius, radius + soft * 0.6, dist));
  o.rgb += half(rim * 0.16);
  // Soft shadow just outside the window, which lifts it off the glass.
  o.rgb *= half(1.0 - 0.18 * smoothstep(radius + soft * 2.5, radius, dist) * (1.0 - m));
  return o;
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] GlassReveal shader failed to compile");

export type GlassRevealProps = {
  /** Remote url (string) or a `require()`d asset (number). */
  source: ImageSource;
  width?: number;
  height?: number;
  borderRadius?: number;
  /** Radius of the clear window in px. */
  size?: number;
  shape?: "circle" | "square";
  /** Width of each glass flute in px. */
  pitch?: number;
  /** 0..1 — how strongly the flutes bend the picture. */
  distortion?: number;
  /** Color split in px. */
  aberration?: number;
  /** Film grain, 0..1. */
  grain?: number;
  /** Glass tint. */
  tint?: string;
  /** 0..1 — how softly the window fades into the glass. */
  softness?: number;
  /** Return the window to the centre when you let go. */
  returnToCenter?: boolean;
  style?: StyleProp<ViewStyle>;
};

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const v = h.length === 3 ? h.replace(/./g, (c) => c + c) : h;
  const n = parseInt(v, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function GlassReveal({
  source,
  width = 320,
  height = 400,
  borderRadius = 24,
  size = 90,
  shape = "circle",
  pitch = 18,
  distortion = 0.55,
  aberration = 2.5,
  grain = 0.045,
  tint = "#dbeafe",
  softness = 0.25,
  returnToCenter = true,
  style,
}: GlassRevealProps) {
  const image = useSkImage(source);
  const target = useSharedValue({ x: width / 2, y: height / 2 });
  const pos = useSharedValue({ x: width / 2, y: height / 2 });
  const t = useSharedValue(0);
  const rgb = hexToRgb(tint);

  useFrameCallback((f) => {
    const dt = Math.min((f.timeSincePreviousFrame ?? 16) / 1000, 0.05);
    t.value += dt;
    const k = Math.min(1, dt * 9);
    pos.value = { x: pos.value.x + (target.value.x - pos.value.x) * k, y: pos.value.y + (target.value.y - pos.value.y) * k };
  });

  const set = (e: GestureResponderEvent) => {
    target.value = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
  };
  const up = () => {
    if (returnToCenter) target.value = { x: width / 2, y: height / 2 };
  };

  const uniforms = useDerivedValue(() => ({
    size: [width, height],
    center: [pos.value.x, pos.value.y],
    radius: size * (1 + 0.03 * Math.sin(t.value * 1.6)),
    soft: Math.max(1, size * softness),
    pitch,
    distort: distortion,
    aberr: aberration,
    grain,
    shape: shape === "square" ? 1 : 0,
    time: t.value,
    tint: rgb,
  }));

  return (
    <View
      style={[{ width, height, borderRadius, overflow: "hidden", backgroundColor: "#18181b" }, style]}
      onTouchStart={set}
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
