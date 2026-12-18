import { useEffect, useMemo } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { Canvas, Group, Path, Skia, SweepGradient, vec } from "@shopify/react-native-skia";
import { Easing, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";

/**
 * ProgressRing — a circular progress arc with a gradient and rounded ends.
 * Change `value` and the arc glides to it. Anything you pass as children is
 * centered inside the ring.
 *
 * Dependencies: @shopify/react-native-skia, react-native-reanimated
 */

export type ProgressRingProps = {
  /** 0 to 1. */
  value: number;
  /** Outer diameter in px. */
  size?: number;
  strokeWidth?: number;
  /** Two or more colors along the arc. */
  colors?: string[];
  trackColor?: string;
  /** Animation time in ms. */
  duration?: number;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function ProgressRing({
  value,
  size = 180,
  strokeWidth = 14,
  colors = ["#a1a1aa", "#ffffff"],
  trackColor = "rgba(255,255,255,0.1)",
  duration = 900,
  children,
  style,
}: ProgressRingProps) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(Math.min(Math.max(value, 0), 1), {
      duration,
      easing: Easing.out(Easing.cubic),
    });
  }, [value, duration, progress]);

  const c = size / 2;
  const path = useMemo(() => {
    // A full circle as two arcs, starting at 3 o'clock and running clockwise.
    const r = (size - strokeWidth) / 2;
    const left = c - r;
    const right = c + r;
    return Skia.Path.MakeFromSVGString(
      `M ${right} ${c} A ${r} ${r} 0 1 1 ${left} ${c} A ${r} ${r} 0 1 1 ${right} ${c}`,
    )!;
  }, [c, size, strokeWidth]);

  // Hide the round-cap dot when empty.
  const arcOpacity = useDerivedValue(() => (progress.value > 0.002 ? 1 : 0));

  return (
    <View style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, style]}>
      <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
        {/* Rotate so the arc starts at 12 o'clock. */}
        <Group transform={[{ rotate: -Math.PI / 2 }]} origin={vec(c, c)}>
          <Path path={path} style="stroke" strokeWidth={strokeWidth} color={trackColor} />
          <Path
            path={path}
            style="stroke"
            strokeWidth={strokeWidth}
            strokeCap="round"
            start={0}
            end={progress}
            opacity={arcOpacity}
          >
            <SweepGradient c={vec(c, c)} colors={colors} />
          </Path>
        </Group>
      </Canvas>
      {children}
    </View>
  );
}
