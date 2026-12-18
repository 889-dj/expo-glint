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
 * ShinyText — text with a soft highlight that sweeps across it, then rests
 * before the next pass. Drawn with Skia using a system font (no font file).
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type ShinyTextProps = {
  text: string;
  fontSize?: number;
  fontWeight?: "normal" | "bold" | "600" | "700";
  /** Resting text color. */
  color?: string;
  /** Color of the moving shine. */
  shineColor?: string;
  /** Time of one sweep, in ms. */
  duration?: number;
  /** Pause between sweeps, in ms. */
  delay?: number;
  /** Tilt of the shine band in degrees (0 = vertical band, 90 = horizontal). */
  angle?: number;
  /** Width of the shine band as a fraction of the text width. */
  spread?: number;
  /** Sweep right-to-left instead. */
  reverse?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function ShinyText({
  text,
  fontSize = 32,
  fontWeight = "bold",
  color = "#6b7280",
  shineColor = "#ffffff",
  duration = 1600,
  delay = 1200,
  angle = 20,
  spread = 0.35,
  reverse = false,
  style,
}: ShinyTextProps) {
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

  // Gradient axis is perpendicular to the band; tilt it by `angle`.
  const rad = (angle * Math.PI) / 180;
  const ax = Math.cos(rad);
  const ay = Math.sin(rad);
  const half = Math.max(spread * width, 8) / 2;

  const progress = useDerivedValue(() => {
    const cycle = duration + delay;
    const t = clock.value % cycle;
    if (t >= duration) return 1;
    const p = t / duration;
    const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; // easeInOutQuad
    return e;
  });

  const geo = useDerivedValue(() => {
    const p = reverse ? 1 - progress.value : progress.value;
    // Travel far enough that the band fully exits on both sides.
    const cx = -half - height + p * (width + 2 * half + 2 * height);
    const cy = height / 2;
    return { cx, cy };
  });
  const start = useDerivedValue(() => vec(geo.value.cx - ax * half, geo.value.cy - ay * half));
  const end = useDerivedValue(() => vec(geo.value.cx + ax * half, geo.value.cy + ay * half));

  return (
    <Canvas style={[{ width, height }, style]}>
      <SkText x={0} y={fontSize} text={text} font={font}>
        <LinearGradient
          start={start}
          end={end}
          colors={[color, shineColor, color]}
          positions={[0, 0.5, 1]}
        />
      </SkText>
    </Canvas>
  );
}
