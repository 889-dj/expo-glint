import { useState } from "react";
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Fill, LinearGradient, useClock, vec } from "@shopify/react-native-skia";
import { useDerivedValue } from "react-native-reanimated";

/**
 * Shimmer — a loading placeholder block with a soft highlight sweeping across.
 * Compose several (circle, lines, image) to sketch a skeleton screen.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type ShimmerProps = {
  width?: DimensionValue;
  height?: DimensionValue;
  /** Use a large radius (or height / 2) for a circle or pill. */
  borderRadius?: number;
  baseColor?: string;
  /** Color of the moving highlight (6-digit hex). */
  highlightColor?: string;
  /** Time of one sweep, in ms. */
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

function rgba(hex: string, a: number) {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

export function Shimmer({
  width = "100%",
  height = 16,
  borderRadius = 10,
  baseColor = "#1a1a24",
  highlightColor = "#3a3a4d",
  duration = 1500,
  style,
}: ShimmerProps) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const clock = useClock();

  const band = Math.max(box.w * 0.7, 60);
  const x0 = useDerivedValue(() => -band + ((clock.value % duration) / duration) * (box.w + band * 2));
  const start = useDerivedValue(() => vec(x0.value, 0));
  const end = useDerivedValue(() => vec(x0.value + band, box.h * 0.4));

  return (
    <View
      style={[{ width, height, borderRadius, backgroundColor: baseColor, overflow: "hidden" }, style]}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {box.w > 0 ? (
        <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
          <Fill>
            <LinearGradient
              start={start}
              end={end}
              colors={[rgba(highlightColor, 0), highlightColor, rgba(highlightColor, 0)]}
            />
          </Fill>
        </Canvas>
      ) : null}
    </View>
  );
}
