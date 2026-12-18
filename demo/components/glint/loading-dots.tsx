import { useEffect } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * LoadingDots — a row of dots that swell and fade in a travelling wave.
 * One shared phase drives all of them.
 *
 * Dependencies: react-native-reanimated
 */

export type LoadingDotsProps = {
  count?: number;
  size?: number;
  gap?: number;
  color?: string;
  /** Seconds per wave. */
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

type DotProps = { phase: SharedValue<number>; i: number; size: number; color: string };

function Dot({ phase, i, size, color }: DotProps) {
  const anim = useAnimatedStyle(() => {
    const s = 0.5 + 0.5 * Math.sin(phase.value - i * 0.9);
    return { opacity: 0.3 + 0.7 * s, transform: [{ scale: 0.6 + 0.4 * s }, { translateY: -s * size * 0.5 }] };
  });
  return <Animated.View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }, anim]} />;
}

export function LoadingDots({ count = 3, size = 10, gap = 8, color = "#e4e4e7", duration = 1.2, style }: LoadingDotsProps) {
  const phase = useSharedValue(0);

  useEffect(() => {
    phase.value = 0;
    phase.value = withRepeat(withTiming(Math.PI * 2, { duration: duration * 1000, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(phase);
  }, [duration, phase]);

  return (
    <View style={[styles.row, { gap }, style]} accessibilityRole="progressbar">
      {Array.from({ length: count }, (_, i) => (
        <Dot key={i} phase={phase} i={i} size={size} color={color} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center" } });
