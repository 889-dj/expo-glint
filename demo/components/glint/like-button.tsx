import { useState } from "react";
import { Pressable, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * LikeButton — a heart that pops and throws a ring of sparks when you like it.
 *
 * Works controlled (`liked`) or uncontrolled (`defaultLiked`).
 *
 * Dependencies: react-native-reanimated
 */

export type LikeButtonProps = {
  liked?: boolean;
  defaultLiked?: boolean;
  onChange?: (liked: boolean) => void;
  size?: number;
  color?: string;
  idleColor?: string;
  /** Number of sparks in the burst. */
  sparks?: number;
  style?: StyleProp<ViewStyle>;
};

type SparkProps = { burst: SharedValue<number>; angle: number; radius: number; size: number; color: string };

function Spark({ burst, angle, radius, size, color }: SparkProps) {
  const style = useAnimatedStyle(() => {
    const t = burst.value;
    const dist = radius * (0.45 + 0.55 * t);
    return {
      opacity: t > 0 && t < 1 ? 1 - t : 0,
      transform: [
        { translateX: Math.cos(angle) * dist },
        { translateY: Math.sin(angle) * dist },
        { scale: 1 - t * 0.7 },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", width: size, height: size, borderRadius: size / 2, backgroundColor: color }, style]}
    />
  );
}

export function LikeButton({
  liked,
  defaultLiked = false,
  onChange,
  size = 44,
  color = "#fb7185",
  idleColor = "#52525b",
  sparks = 8,
  style,
}: LikeButtonProps) {
  const [inner, setInner] = useState(defaultLiked);
  const on = liked ?? inner;
  const fill = useSharedValue(on ? 1 : 0);
  const pop = useSharedValue(1);
  const burst = useSharedValue(0);

  const heart = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const tint = useAnimatedStyle(() => ({ color: interpolateColor(fill.value, [0, 1], [idleColor, color]) as string }));

  const press = () => {
    const next = !on;
    if (liked === undefined) setInner(next);
    onChange?.(next);
    fill.value = withTiming(next ? 1 : 0, { duration: 160 });
    if (next) {
      pop.value = withSequence(withTiming(0.7, { duration: 90 }), withSpring(1, { damping: 7, stiffness: 240 }));
      burst.value = 0;
      burst.value = withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) });
    } else {
      pop.value = withSequence(withTiming(0.85, { duration: 80 }), withSpring(1, { damping: 12, stiffness: 260 }));
    }
  };

  return (
    <Pressable
      onPress={press}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={on ? "Unlike" : "Like"}
      style={[{ width: size * 1.6, height: size * 1.6, alignItems: "center", justifyContent: "center" }, style]}
    >
      <View pointerEvents="none" style={{ position: "absolute", alignItems: "center", justifyContent: "center" }}>
        {Array.from({ length: sparks }, (_, i) => (
          <Spark key={i} burst={burst} angle={(i / sparks) * Math.PI * 2} radius={size * 0.95} size={size * 0.16} color={color} />
        ))}
      </View>
      <Animated.View style={heart}>
        <Animated.Text style={[{ fontSize: size, lineHeight: size * 1.15 }, tint]}>♥</Animated.Text>
      </Animated.View>
    </Pressable>
  );
}
