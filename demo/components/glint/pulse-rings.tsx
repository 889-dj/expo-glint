import { useEffect, type ReactNode } from "react";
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
 * PulseRings — rings expand from the center and fade, like a radar ping or a
 * "live" indicator. One shared clock drives every ring.
 *
 * Dependencies: react-native-reanimated
 */

export type PulseRingsProps = {
  size?: number;
  rings?: number;
  color?: string;
  /** Seconds for one ring to travel out and fade. */
  duration?: number;
  /** Ring stroke width. */
  thickness?: number;
  /** Filled dot in the middle; its size as a fraction of `size`. 0 hides it. */
  core?: number;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

type RingProps = {
  phase: SharedValue<number>;
  i: number;
  rings: number;
  size: number;
  color: string;
  thickness: number;
};

function Ring({ phase, i, rings, size, color, thickness }: RingProps) {
  const anim = useAnimatedStyle(() => {
    const p = (phase.value + i / rings) % 1;
    return { opacity: (1 - p) * 0.9, transform: [{ scale: 0.15 + p * 0.85 }] };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: "absolute",
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: thickness,
          borderColor: color,
        },
        anim,
      ]}
    />
  );
}

export function PulseRings({
  size = 220,
  rings = 3,
  color = "#e4e4e7",
  duration = 2.6,
  thickness = 1.5,
  core = 0.1,
  style,
  children,
}: PulseRingsProps) {
  const phase = useSharedValue(0);

  useEffect(() => {
    phase.value = 0;
    phase.value = withRepeat(withTiming(1, { duration: duration * 1000, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(phase);
  }, [duration, phase]);

  return (
    <View style={[styles.root, { width: size, height: size }, style]}>
      {Array.from({ length: rings }, (_, i) => (
        <Ring key={i} phase={phase} i={i} rings={rings} size={size} color={color} thickness={thickness} />
      ))}
      {core > 0 ? (
        <View
          style={{
            width: size * core,
            height: size * core,
            borderRadius: size,
            backgroundColor: color,
          }}
        />
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ root: { alignItems: "center", justifyContent: "center" } });
