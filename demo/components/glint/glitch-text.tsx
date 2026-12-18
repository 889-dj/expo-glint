import { useEffect } from "react";
import { StyleSheet, View, type StyleProp, type TextStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

/**
 * GlitchText — mostly calm, then every few seconds the text splits into
 * red / cyan ghosts that jitter and snap back. UI-thread only.
 *
 * Dependencies: react-native-reanimated
 */

export type GlitchTextProps = {
  text: string;
  /** Ghost offset in px at the peak of a glitch. */
  intensity?: number;
  /** Pause between glitches, in ms. */
  interval?: number;
  colorA?: string;
  colorB?: string;
  /** Give `fontSize` and `color` in the style. */
  style?: StyleProp<TextStyle>;
};

export function GlitchText({
  text,
  intensity = 5,
  interval = 2400,
  colorA = "#ff2d55",
  colorB = "#00e5ff",
  style,
}: GlitchTextProps) {
  const g = useSharedValue(0);

  useEffect(() => {
    const step = (v: number) => withTiming(v, { duration: 55 });
    g.value = withRepeat(
      withDelay(
        interval,
        withSequence(step(1), step(-0.8), step(0.6), step(-1), step(0.35), step(-0.2), step(0)),
      ),
      -1,
      false,
    );
  }, [interval, g]);

  const base = useAnimatedStyle(() => ({
    transform: [{ translateX: g.value * intensity * 0.15 }, { skewX: `${g.value * 5}deg` }],
  }));
  const ghostA = useAnimatedStyle(() => ({
    opacity: Math.min(Math.abs(g.value) * 2, 0.9),
    transform: [{ translateX: -g.value * intensity }, { translateY: g.value * intensity * 0.2 }],
  }));
  const ghostB = useAnimatedStyle(() => ({
    opacity: Math.min(Math.abs(g.value) * 2, 0.9),
    transform: [{ translateX: g.value * intensity }, { translateY: -g.value * intensity * 0.2 }],
  }));

  return (
    <View accessibilityRole="text" accessibilityLabel={text}>
      <Animated.Text style={[style, base]}>{text}</Animated.Text>
      <Animated.Text
        pointerEvents="none"
        style={[style, styles.ghost, { color: colorA, mixBlendMode: "screen" }, ghostA]}
      >
        {text}
      </Animated.Text>
      <Animated.Text
        pointerEvents="none"
        style={[style, styles.ghost, { color: colorB, mixBlendMode: "screen" }, ghostB]}
      >
        {text}
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({ ghost: { position: "absolute", left: 0, top: 0 } });
