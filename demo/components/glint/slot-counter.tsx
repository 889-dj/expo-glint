import { memo, useEffect, useMemo } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * SlotCounter — digits spin like mechanical slot reels and lock in one after
 * another, left to right. Each reel decelerates onto its digit and settles with
 * a tiny squash (no overshoot). Change `value` and every reel spins again.
 *
 * Dependencies: react-native-reanimated
 */

export type SlotCounterProps = {
  value?: number | string;
  prefix?: string;
  suffix?: string;
  /** Spin time of the first reel, in ms. */
  duration?: number;
  /** Extra delay between reels, in ms. Each later reel also spins a bit longer. */
  stagger?: number;
  fontSize?: number;
  color?: string;
  fontWeight?: "400" | "500" | "600" | "700" | "800" | "900";
  style?: StyleProp<ViewStyle>;
};

// 0-9 plus a trailing 0, so the 9 -> 0 wrap has no visible jump.
const STRIP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

type ReelProps = {
  digit: number;
  spinKey: string;
  index: number;
  lineHeight: number;
  duration: number;
  stagger: number;
  fontSize: number;
  color: string;
  fontWeight: string;
};

const Reel = memo(function Reel({
  digit,
  spinKey,
  index,
  lineHeight,
  duration,
  stagger,
  fontSize,
  color,
  fontWeight,
}: ReelProps) {
  // Reel position in digit units. It only ever grows, so it always spins forward.
  const pos = useSharedValue(0);
  const squash = useSharedValue(1);

  useEffect(() => {
    const current = pos.value;
    const delta = (digit - (current % 10) + 10) % 10;
    const turns = 2 + index; // later reels spin more turns, so they land last
    const target = current + turns * 10 + delta;
    squash.value = 1;
    pos.value = withDelay(
      index * stagger,
      withTiming(target, { duration: duration + index * stagger * 0.6, easing: Easing.bezier(0.2, 0.7, 0.2, 1) }, (finished) => {
        if (finished) {
          squash.value = withSequence(withTiming(0.9, { duration: 60 }), withSpring(1, { damping: 18, stiffness: 400, overshootClamping: true }));
        }
      }),
    );
    // Only re-spin when the displayed value changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinKey]);

  const reel = useAnimatedStyle(() => ({ transform: [{ translateY: -(pos.value % 10) * lineHeight }] }), [lineHeight]);
  const box = useAnimatedStyle(() => ({ transform: [{ scaleY: squash.value }] }));

  const textStyle = { fontSize, color, fontWeight: fontWeight as "700", lineHeight, height: lineHeight, textAlign: "center" as const };
  return (
    <Animated.View style={[{ height: lineHeight, overflow: "hidden" }, box]}>
      {/* Invisible glyph keeps the reel as wide as a digit. */}
      <Text style={[textStyle, styles.tabular, { opacity: 0 }]}>0</Text>
      <Animated.View style={[styles.reel, reel]}>
        {STRIP.map((d, i) => (
          <Text key={i} style={[textStyle, styles.tabular]}>
            {d}
          </Text>
        ))}
      </Animated.View>
    </Animated.View>
  );
});

export function SlotCounter({
  value = 1284,
  prefix = "",
  suffix = "",
  duration = 1100,
  stagger = 140,
  fontSize = 56,
  color = "#fafafa",
  fontWeight = "800",
  style,
}: SlotCounterProps) {
  const lineHeight = Math.round(fontSize * 1.25);
  const text = `${prefix}${value}${suffix}`;
  const chars = useMemo(() => Array.from(text), [text]);

  return (
    <View style={[styles.row, style]} accessibilityRole="text" accessibilityLabel={text}>
      {chars.map((ch, i) => {
        const fromRight = chars.length - i; // stable key: a reel keeps its column
        return /\d/.test(ch) ? (
          <Reel
            key={fromRight}
            digit={Number(ch)}
            spinKey={text}
            index={i}
            lineHeight={lineHeight}
            duration={duration}
            stagger={stagger}
            fontSize={fontSize}
            color={color}
            fontWeight={fontWeight}
          />
        ) : (
          <Text key={`s${fromRight}`} style={{ fontSize, color, fontWeight, lineHeight }}>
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
