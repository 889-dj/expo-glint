import { useEffect, useState } from "react";
import { StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";

/**
 * TypeText — types out one or more strings character by character, with a
 * blinking cursor. Optionally deletes and moves on to the next string.
 *
 * Dependencies: react-native-reanimated
 */

export type TypeTextProps = {
  /** A single string, or a list to cycle through. */
  text: string | readonly string[];
  /** ms per typed character. */
  speed?: number;
  /** ms per deleted character. */
  deleteSpeed?: number;
  /** ms to hold a finished string before deleting. */
  pause?: number;
  /** Delete and cycle (needs more than one string, or loop on one). */
  loop?: boolean;
  cursor?: string;
  style?: StyleProp<TextStyle>;
};

export function TypeText({
  text,
  speed = 55,
  deleteSpeed = 28,
  pause = 1500,
  loop = false,
  cursor = "|",
  style,
}: TypeTextProps) {
  const list = typeof text === "string" ? [text] : text;
  const key = list.join("\u0000");
  const [shown, setShown] = useState("");
  const blink = useSharedValue(1);

  useEffect(() => {
    blink.value = withRepeat(
      withSequence(withTiming(0, { duration: 450, easing: Easing.linear }), withTiming(1, { duration: 450, easing: Easing.linear })),
      -1,
      false,
    );
    return () => cancelAnimation(blink);
  }, [blink]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let word = 0;
    let n = 0;
    let deleting = false;

    const tick = () => {
      if (!alive) return;
      const full = list[word];
      if (!deleting) {
        n++;
        setShown(full.slice(0, n));
        if (n >= full.length) {
          if (!loop && word === list.length - 1) return; // finished
          deleting = true;
          timer = setTimeout(tick, pause);
          return;
        }
        timer = setTimeout(tick, speed);
      } else {
        n--;
        setShown(full.slice(0, n));
        if (n <= 0) {
          deleting = false;
          word = (word + 1) % list.length;
          timer = setTimeout(tick, speed * 4);
          return;
        }
        timer = setTimeout(tick, deleteSpeed);
      }
    };

    setShown("");
    timer = setTimeout(tick, speed * 6);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, speed, deleteSpeed, pause, loop]);

  const cursorStyle = useAnimatedStyle(() => ({ opacity: blink.value }));

  return (
    <View style={styles.row} accessibilityRole="text" accessibilityLabel={list.join(", ")}>
      <Text style={style}>{shown}</Text>
      <Animated.Text style={[style, cursorStyle]}>{cursor}</Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end" } });
