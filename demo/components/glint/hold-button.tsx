import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

/**
 * HoldButton — press and hold to confirm. A fill sweeps across while you
 * hold; let go early and it drains back. Good for destructive actions.
 *
 * Dependencies: react-native-reanimated
 */

export type HoldButtonProps = {
  label?: string;
  doneLabel?: string;
  /** How long to hold, in ms. */
  holdMs?: number;
  onConfirm?: () => void;
  fillColor?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

export function HoldButton({
  label = "Hold to confirm",
  doneLabel = "Confirmed",
  holdMs = 1200,
  onConfirm,
  fillColor = "rgba(255,255,255,0.22)",
  style,
  textStyle,
}: HoldButtonProps) {
  const p = useSharedValue(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reset = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [done, setDone] = useState(false);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (reset.current) clearTimeout(reset.current);
    },
    [],
  );

  const start = () => {
    if (done) return;
    p.value = withTiming(1, { duration: holdMs, easing: Easing.linear });
    timer.current = setTimeout(() => {
      setDone(true);
      onConfirm?.();
      reset.current = setTimeout(() => {
        setDone(false);
        p.value = withTiming(0, { duration: 300 });
      }, 1400);
    }, holdMs);
  };

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!done) {
      cancelAnimation(p);
      p.value = withTiming(0, { duration: 280, easing: Easing.out(Easing.cubic) });
    }
  };

  const fill = useAnimatedStyle(() => ({ width: `${p.value * 100}%` }));

  return (
    <Pressable onPressIn={start} onPressOut={stop} style={[styles.root, style]} accessibilityRole="button">
      <Animated.View pointerEvents="none" style={[styles.fill, { backgroundColor: fillColor }, fill]} />
      <Text style={[styles.text, textStyle]}>{done ? doneLabel : label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    height: 58,
    minWidth: 220,
    borderRadius: 999,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#18181b",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.22)",
  },
  fill: { position: "absolute", left: 0, top: 0, bottom: 0 },
  text: { color: "#fafafa", fontSize: 16, fontWeight: "600" },
});
