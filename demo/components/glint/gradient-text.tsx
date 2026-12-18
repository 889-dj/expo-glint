import { useMemo } from "react";
import { Platform, type StyleProp, type ViewStyle } from "react-native";
import {
  Canvas,
  LinearGradient,
  Text as SkText,
  matchFont,
  useClock,
  vec,
} from "@shopify/react-native-skia";
import { useDerivedValue } from "react-native-reanimated";

/**
 * GradientText — text filled with a gradient that flows continuously and
 * loops seamlessly. Drawn with Skia using a system font (no font file).
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type GradientTextProps = {
  text: string;
  fontSize?: number;
  fontWeight?: "normal" | "bold" | "600" | "700";
  /** Two or more hex colors. */
  colors?: string[];
  /** Time for the gradient to flow one full cycle, in ms. */
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

export function GradientText({
  text,
  fontSize = 40,
  fontWeight = "bold",
  colors = ["#f472b6", "#a78bfa", "#38bdf8", "#34d399"],
  duration = 5000,
  style,
}: GradientTextProps) {
  const font = useMemo(
    () =>
      matchFont({
        fontFamily: Platform.select({ ios: "Helvetica", default: "sans-serif" }),
        fontSize,
        fontWeight,
      }),
    [fontSize, fontWeight],
  );

  const width = Math.ceil(font.measureText(text).width) + 4;
  const height = Math.ceil(fontSize * 1.4);
  const clock = useClock();

  // With "mirror" tiling the pattern repeats every 2 * width, so sliding by
  // exactly that distance loops with no visible seam.
  const start = useDerivedValue(() => vec(((clock.value % duration) / duration) * 2 * width, 0));
  const end = useDerivedValue(() => vec(((clock.value % duration) / duration) * 2 * width + width, 0));

  return (
    <Canvas style={[{ width, height }, style]}>
      <SkText x={0} y={fontSize} text={text} font={font}>
        <LinearGradient start={start} end={end} colors={colors} mode="mirror" />
      </SkText>
    </Canvas>
  );
}
