import { useEffect, useState } from "react";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * StarRating — tap a star and the stars up to it light up one after another,
 * each with a little pop.
 *
 * Works controlled (`value`) or uncontrolled (`defaultValue`).
 *
 * Dependencies: react-native-reanimated
 */

export type StarRatingProps = {
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  count?: number;
  size?: number;
  gap?: number;
  color?: string;
  emptyColor?: string;
  style?: StyleProp<ViewStyle>;
};

type StarProps = {
  index: number;
  lit: boolean;
  /** Bumps on every tap so a re-tap pops the stars again. */
  tap: number;
  size: number;
  color: string;
  emptyColor: string;
  onPress: () => void;
};

function Star({ index, lit, tap, size, color, emptyColor, onPress }: StarProps) {
  const fill = useSharedValue(lit ? 1 : 0);
  const scale = useSharedValue(1);

  useEffect(() => {
    const delay = lit ? index * 55 : 0;
    fill.value = withDelay(delay, withTiming(lit ? 1 : 0, { duration: 140 }));
    if (lit && tap > 0) {
      scale.value = withDelay(
        delay,
        withSequence(withTiming(1.4, { duration: 110 }), withSpring(1, { damping: 7, stiffness: 260 })),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lit, tap]);

  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const tint = useAnimatedStyle(() => ({ color: interpolateColor(fill.value, [0, 1], [emptyColor, color]) as string }));

  return (
    <Pressable onPress={onPress} hitSlop={4} accessibilityRole="button" accessibilityLabel={`${index + 1} stars`}>
      <Animated.View style={style}>
        <Animated.Text style={[{ fontSize: size, lineHeight: size * 1.15 }, tint]}>★</Animated.Text>
      </Animated.View>
    </Pressable>
  );
}

export function StarRating({
  value,
  defaultValue = 0,
  onChange,
  count = 5,
  size = 38,
  gap = 6,
  color = "#fbbf24",
  emptyColor = "#3f3f46",
  style,
}: StarRatingProps) {
  const [inner, setInner] = useState(defaultValue);
  const [tap, setTap] = useState(0);
  const current = value ?? inner;

  return (
    <View style={[{ flexDirection: "row", gap, alignItems: "center" }, style]} accessibilityRole="adjustable">
      {Array.from({ length: count }, (_, i) => (
        <Star
          key={i}
          index={i}
          lit={i < current}
          tap={tap}
          size={size}
          color={color}
          emptyColor={emptyColor}
          onPress={() => {
            // Tapping the star you already chose clears the rating.
            const next = current === i + 1 ? 0 : i + 1;
            if (value === undefined) setInner(next);
            setTap((t) => t + 1);
            onChange?.(next);
          }}
        />
      ))}
    </View>
  );
}
