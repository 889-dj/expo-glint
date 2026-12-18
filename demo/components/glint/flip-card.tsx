import { useEffect, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

/**
 * FlipCard — tap to turn a card over in 3D. Works uncontrolled (tap toggles)
 * or controlled via `flipped`.
 *
 * Dependencies: react-native-reanimated
 */

export type FlipCardProps = {
  front: ReactNode;
  back: ReactNode;
  width?: number;
  height?: number;
  /** Controlled state. Leave undefined for tap-to-flip. */
  flipped?: boolean;
  onFlip?: (flipped: boolean) => void;
  /** Flip around the vertical ("y") or horizontal ("x") axis. */
  axis?: "x" | "y";
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

export function FlipCard({
  front,
  back,
  width = 260,
  height = 340,
  flipped,
  onFlip,
  axis = "y",
  duration = 650,
  style,
}: FlipCardProps) {
  const [inner, setInner] = useState(false);
  const isOn = flipped ?? inner;
  const p = useSharedValue(isOn ? 1 : 0);

  useEffect(() => {
    p.value = withTiming(isOn ? 1 : 0, { duration, easing: Easing.inOut(Easing.cubic) });
  }, [isOn, duration, p]);

  // Everything the style worklets use is inlined: a plain helper function
  // can't be called from the UI thread.
  const vertical = axis === "y";
  const frontStyle = useAnimatedStyle(() => {
    const deg = `${p.value * 180}deg`;
    return { transform: [{ perspective: 1200 }, vertical ? { rotateY: deg } : { rotateX: deg }] };
  });
  const backStyle = useAnimatedStyle(() => {
    const deg = `${p.value * 180 + 180}deg`;
    return { transform: [{ perspective: 1200 }, vertical ? { rotateY: deg } : { rotateX: deg }] };
  });

  return (
    <Pressable
      onPress={() => {
        const next = !isOn;
        if (flipped === undefined) setInner(next);
        onFlip?.(next);
      }}
      style={[{ width, height }, style]}
      accessibilityRole="button"
      accessibilityHint="Flips the card"
    >
      <Animated.View style={[styles.face, frontStyle]}>{front}</Animated.View>
      <Animated.View style={[styles.face, backStyle]}>{back}</Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  face: { ...StyleSheet.absoluteFill, backfaceVisibility: "hidden" },
});
