import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Fill, Image as SkImage, ImageShader, Shader, Skia, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue, useSharedValue, withSpring } from "react-native-reanimated";
import { useSkImage, type ImageSource } from "./use-skia-images";

/**
 * ChromaticImage — an image whose red, green and blue channels split apart
 * around your finger, with the picture bulging slightly under it, like looking
 * through a cheap lens. A point drifts around on its own until you touch it.
 *
 * Runs on a phone. In a browser the Skia build can't run shaders over images,
 * so it shows the plain picture.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

const SKSL = `
uniform shader image;
uniform float2 center;
uniform float amt;
uniform float radius;
uniform float split;

half4 main(float2 xy) {
  float2 d = xy - center;
  float dist = length(d);
  float f = exp(-(dist * dist) / (radius * radius)) * amt;
  float2 dir = d / max(dist, 1.0);
  // Bulge: pull the picture outward from the touch point.
  float2 base = xy - dir * f * radius * 0.12;
  float2 off = dir * f * split;
  half r = image.eval(base + off).r;
  half4 g = image.eval(base);
  half b = image.eval(base - off).b;
  return half4(r, g.g, b, g.a);
}
`;

const effect = Skia.RuntimeEffect.Make(SKSL);
if (!effect && __DEV__) console.warn("[expo-glint] ChromaticImage shader failed to compile");

export type ChromaticImageProps = {
  /** Remote url (string) or a `require()`d asset (number). */
  source: ImageSource;
  width?: number;
  height?: number;
  borderRadius?: number;
  /** How far the colors separate at the peak, in px. */
  split?: number;
  /** Size of the affected area, in px. */
  radius?: number;
  /** Drift around on its own when not touched. */
  idle?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function ChromaticImage({
  source,
  width = 320,
  height = 400,
  borderRadius = 24,
  split = 34,
  radius = 120,
  idle = true,
  style,
}: ChromaticImageProps) {
  const image = useSkImage(source);
  const clock = useClock();
  const finger = useSharedValue({ x: width / 2, y: height / 2 });
  const press = useSharedValue(0);

  const set = (e: GestureResponderEvent) => {
    finger.value = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
  };
  const down = (e: GestureResponderEvent) => {
    set(e);
    press.value = withSpring(1, { damping: 14, stiffness: 160 });
  };
  const up = () => {
    press.value = withSpring(0, { damping: 18, stiffness: 120 });
  };

  const uniforms = useDerivedValue(() => {
    const t = clock.value / 1000;
    const orbit = { x: width * (0.5 + 0.32 * Math.sin(t * 0.7)), y: height * (0.5 + 0.28 * Math.cos(t * 0.53)) };
    const p = press.value;
    return {
      center: vec(orbit.x + (finger.value.x - orbit.x) * p, orbit.y + (finger.value.y - orbit.y) * p),
      amt: (idle ? 0.35 : 0) * (1 - p) + p,
      radius,
      split,
    };
  });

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
