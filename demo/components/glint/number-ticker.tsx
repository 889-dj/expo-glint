import { memo, useEffect, useMemo } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

/**
 * NumberTicker — an odometer. Change `value` and each digit rolls to its new
 * position, like a mechanical counter. Digits keep their column from the right,
 * so 999 -> 1,000 rolls naturally.
 *
 * Dependencies: react-native-reanimated
 */

export type NumberTickerProps = {
  value: number;
  decimals?: number;
  /** Thousands separator; "" to disable. */
  separator?: string;
  prefix?: string;
  suffix?: string;
  /** Roll time in ms. */
  duration?: number;
  /** Give `fontSize` (and optionally `lineHeight`) in the style. */
  style?: StyleProp<TextStyle>;
};

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

type ColumnProps = {
  digit: number;
  lineHeight: number;
  duration: number;
  style: StyleProp<TextStyle>;
};

const Column = memo(function Column({ digit, lineHeight, duration, style }: ColumnProps) {
  const y = useSharedValue(-digit * lineHeight);

  useEffect(() => {
    y.value = withTiming(-digit * lineHeight, { duration, easing: Easing.out(Easing.cubic) });
  }, [digit, lineHeight, duration, y]);

  const roll = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));

  return (
    <View style={{ height: lineHeight, overflow: "hidden" }}>
      {/* Invisible glyph keeps the column as wide as a digit. */}
      <Text style={[style, styles.tabular, { lineHeight, opacity: 0 }]}>0</Text>
      <Animated.View style={[styles.reel, roll]}>
        {DIGITS.map((d) => (
          <Text key={d} style={[style, styles.tabular, { lineHeight, height: lineHeight, textAlign: "center" }]}>
            {d}
          </Text>
        ))}
      </Animated.View>
    </View>
  );
});

function format(value: number, decimals: number, separator: string) {
  const [int, frac] = Math.abs(value).toFixed(decimals).split(".");
  const grouped = separator ? int.replace(/\B(?=(\d{3})+(?!\d))/g, separator) : int;
  return `${value < 0 ? "-" : ""}${grouped}${frac ? "." + frac : ""}`;
}

export function NumberTicker({
  value,
  decimals = 0,
  separator = ",",
  prefix = "",
  suffix = "",
  duration = 800,
  style,
}: NumberTickerProps) {
  const flat = StyleSheet.flatten(style) ?? {};
  const fontSize = flat.fontSize ?? 40;
  const lineHeight = flat.lineHeight ?? Math.round(fontSize * 1.25);

  const chars = useMemo(() => Array.from(prefix + format(value, decimals, separator) + suffix), [value, decimals, separator, prefix, suffix]);

  return (
    <View style={styles.row} accessibilityRole="text" accessibilityLabel={`${prefix}${format(value, decimals, separator)}${suffix}`}>
      {chars.map((ch, i) => {
        const fromRight = chars.length - i; // stable key: a digit keeps its column
        return /\d/.test(ch) ? (
          <Column key={fromRight} digit={Number(ch)} lineHeight={lineHeight} duration={duration} style={style} />
        ) : (
          <Text key={`s${fromRight}`} style={[style, { lineHeight }]}>
            {ch}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start" },
  reel: { position: "absolute", top: 0, left: 0, right: 0 },
  tabular: { fontVariant: ["tabular-nums"] },
});
