import { useEffect } from "react";
import { StyleSheet, TextInput, type StyleProp, type TextStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedProps,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

/**
 * CountUp — a number that counts up (or down) smoothly. The text updates on
 * the UI thread, so there are no React re-renders while it runs.
 *
 * Dependencies: react-native-reanimated
 */

const AnimatedInput = Animated.createAnimatedComponent(TextInput);

export type CountUpProps = {
  to: number;
  from?: number;
  /** Duration in ms. */
  duration?: number;
  /** Delay before starting, in ms. */
  delay?: number;
  decimals?: number;
  /** Thousands separator; "" to disable. */
  separator?: string;
  prefix?: string;
  suffix?: string;
  style?: StyleProp<TextStyle>;
};

function format(v: number, decimals: number, separator: string, prefix: string, suffix: string) {
  "worklet";
  const fixed = Math.abs(v).toFixed(decimals);
  const [int, frac] = fixed.split(".");
  const grouped = separator ? int.replace(/\B(?=(\d{3})+(?!\d))/g, separator) : int;
  return `${v < 0 ? "-" : ""}${prefix}${grouped}${frac ? "." + frac : ""}${suffix}`;
}

export function CountUp({
  to,
  from = 0,
  duration = 1800,
  delay = 0,
  decimals = 0,
  separator = ",",
  prefix = "",
  suffix = "",
  style,
}: CountUpProps) {
  const value = useSharedValue(from);

  useEffect(() => {
    value.value = from;
    value.value = withDelay(
      delay,
      withTiming(to, { duration, easing: Easing.out(Easing.cubic) }),
    );
  }, [to, from, duration, delay, value]);

  const animatedProps = useAnimatedProps(() => {
    const text = format(value.value, decimals, separator, prefix, suffix);
    return { text, defaultValue: text };
  });

  return (
    <AnimatedInput
      editable={false}
      pointerEvents="none"
      underlineColorAndroid="transparent"
      defaultValue={format(from, decimals, separator, prefix, suffix)}
      style={[styles.input, style]}
      // `text` isn't in TextInput's public prop types, but is how Reanimated drives it.
      animatedProps={animatedProps as never}
    />
  );
}

const styles = StyleSheet.create({
  input: { padding: 0, margin: 0, color: "white", fontSize: 40, fontWeight: "700" },
});
