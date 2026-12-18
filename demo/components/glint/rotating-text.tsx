import { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

/**
 * RotatingText — cycles through a list of words; the old word slides up and
 * out while the next slides in from below. Drop it inline next to other text.
 *
 * Dependencies: react-native-reanimated
 */

export type RotatingTextProps = {
  words: readonly string[];
  /** Time each word stays, in ms. */
  interval?: number;
  /** Transition time, in ms. */
  duration?: number;
  /** Give `fontSize` (and optionally `lineHeight`) in the style. */
  style?: StyleProp<TextStyle>;
};

export function RotatingText({ words, interval = 2200, duration = 520, style }: RotatingTextProps) {
  const [current, setCurrent] = useState(0);
  const [next, setNext] = useState(0);
  const p = useSharedValue(1);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const flat = StyleSheet.flatten(style) ?? {};
  const fontSize = flat.fontSize ?? 24;
  const lineHeight = flat.lineHeight ?? Math.round(fontSize * 1.3);

  useEffect(() => {
    if (words.length < 2) return;
    let i = 0;
    const cycle = () => {
      const n = (i + 1) % words.length;
      setNext(n);
      p.value = 0;
      p.value = withTiming(1, { duration, easing: Easing.inOut(Easing.cubic) });
      timers.current.push(
        setTimeout(() => {
          i = n;
          setCurrent(n);
          timers.current.push(setTimeout(cycle, interval));
        }, duration + 20),
      );
    };
    timers.current.push(setTimeout(cycle, interval));
    return () => {
      timers.current.forEach(clearTimeout);
      timers.current = [];
    };
  }, [words, interval, duration, p]);

  const out = useAnimatedStyle(() => ({
    opacity: 1 - p.value,
    transform: [{ translateY: -p.value * lineHeight * 0.9 }],
  }));
  const inn = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ translateY: (1 - p.value) * lineHeight * 0.9 }],
  }));

  const showing = words[current] ?? "";
  return (
    <View style={{ height: lineHeight, overflow: "hidden" }}>
      {/* Invisible copy keeps the width of the settled word. */}
      <Text style={[style, { lineHeight, opacity: 0 }]}>{showing}</Text>
      <Animated.Text style={[style, styles.layer, { lineHeight }, out]}>{showing}</Animated.Text>
      <Animated.Text style={[style, styles.layer, { lineHeight }, inn]}>{words[next] ?? ""}</Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({ layer: { position: "absolute", left: 0, top: 0 } });
