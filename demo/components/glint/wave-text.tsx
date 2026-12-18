import { memo, useEffect } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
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
 * WaveText — letters ride a continuous sine wave, each one a beat behind the
 * last. One shared phase value drives every letter on the UI thread.
 *
 * Dependencies: react-native-reanimated
 */

export type WaveTextProps = {
  text: string;
  /** Peak height of the wave in px. */
  amplitude?: number;
  /** Waves per second. */
  speed?: number;
  /** Phase gap between neighbouring letters (radians). Smaller = longer wave. */
  spread?: number;
  style?: StyleProp<TextStyle>;
};

type CharProps = {
  ch: string;
  index: number;
  phase: SharedValue<number>;
  amplitude: number;
  spread: number;
  style: StyleProp<TextStyle>;
};

const Char = memo(function Char({ ch, index, phase, amplitude, spread, style }: CharProps) {
  const anim = useAnimatedStyle(() => ({
    transform: [{ translateY: Math.sin(phase.value - index * spread) * amplitude }],
  }));
  return <Animated.Text style={[style, anim]}>{ch}</Animated.Text>;
});

export function WaveText({ text, amplitude = 10, speed = 0.8, spread = 0.45, style }: WaveTextProps) {
  const phase = useSharedValue(0);

  useEffect(() => {
    phase.value = 0;
    phase.value = withRepeat(
      withTiming(Math.PI * 2, { duration: 1000 / Math.max(speed, 0.05), easing: Easing.linear }),
      -1,
      false,
    );
    return () => cancelAnimation(phase);
  }, [speed, phase]);

  return (
    <View style={styles.row} accessibilityRole="text" accessibilityLabel={text}>
      {Array.from(text).map((ch, i) =>
        ch === " " ? (
          <Text key={i} style={style}>
            {" "}
          </Text>
        ) : (
          <Char key={i} ch={ch} index={i} phase={phase} amplitude={amplitude} spread={spread} style={style} />
        ),
      )}
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center" } });
