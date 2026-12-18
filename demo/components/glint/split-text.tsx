import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

/**
 * SplitText — letters (or words) rise, fade and settle in one after another.
 * Wraps across lines, runs on the UI thread. Tap to replay.
 *
 * Dependencies: react-native-reanimated
 */

export type SplitTextProps = {
  text: string;
  /** Animate each "char" or each "word". */
  by?: "char" | "word";
  /** Delay between units, in ms. */
  stagger?: number;
  /** Time each unit takes, in ms. */
  duration?: number;
  /** Delay before the first unit, in ms. */
  delay?: number;
  /** Distance each unit rises from, in px. */
  distance?: number;
  align?: "left" | "center" | "right";
  autoPlay?: boolean;
  replayOnPress?: boolean;
  style?: StyleProp<TextStyle>;
};

type UnitProps = {
  label: string;
  order: number;
  playKey: number;
  stagger: number;
  duration: number;
  delay: number;
  distance: number;
  style: StyleProp<TextStyle>;
};

const Unit = memo(function Unit({
  label, order, playKey, stagger, duration, delay, distance, style,
}: UnitProps) {
  const p = useSharedValue(0);

  useEffect(() => {
    p.value = 0;
    p.value = withDelay(
      delay + order * stagger,
      withTiming(1, { duration, easing: Easing.out(Easing.exp) }),
    );
  }, [playKey, order, stagger, duration, delay, p]);

  const anim = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ translateY: (1 - p.value) * distance }, { scale: 0.9 + 0.1 * p.value }],
  }));

  return <Animated.Text style={[style, anim]}>{label}</Animated.Text>;
});

export function SplitText({
  text,
  by = "char",
  stagger = 28,
  duration = 900,
  delay = 0,
  distance = 28,
  align = "left",
  autoPlay = true,
  replayOnPress = true,
  style,
}: SplitTextProps) {
  const [playKey, setPlayKey] = useState(0);
  const replay = useCallback(() => setPlayKey((k) => k + 1), []);
  useEffect(() => {
    if (autoPlay) replay();
  }, [autoPlay, text, replay]);

  const fontSize = StyleSheet.flatten(style)?.fontSize ?? 24;

  // Words stay together (never break mid-word); chars animate inside each word.
  const words = useMemo(() => {
    let order = 0;
    return text.split(" ").map((w) => {
      const units = (by === "char" ? Array.from(w) : [w]).map((label) => ({ label, order: order++ }));
      return units;
    });
  }, [text, by]);

  const justify = align === "center" ? "center" : align === "right" ? "flex-end" : "flex-start";

  return (
    <Pressable
      onPress={replayOnPress ? replay : undefined}
      accessibilityRole="text"
      accessibilityLabel={text}
    >
      <View style={[styles.wrap, { justifyContent: justify }]}>
        {words.map((units, wi) => (
          <View key={wi} style={[styles.word, { marginRight: fontSize * 0.28 }]}>
            {units.map((u) => (
              <Unit
                key={u.order}
                label={u.label}
                order={u.order}
                playKey={playKey}
                stagger={stagger}
                duration={duration}
                delay={delay}
                distance={distance}
                style={style}
              />
            ))}
          </View>
        ))}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  word: { flexDirection: "row" },
});
