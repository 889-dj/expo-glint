import { useRef, type ComponentRef, type ReactNode } from "react";
import { Pressable, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

/**
 * RippleButton — an ink ripple spreads from exactly where you touch, then
 * fades. Wrap any content; give it a borderRadius through `style`.
 *
 * Dependencies: react-native-reanimated
 */

export type RippleButtonProps = {
  children: ReactNode;
  onPress?: () => void;
  rippleColor?: string;
  /** Peak opacity of the ripple. */
  intensity?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
};

export function RippleButton({
  children,
  onPress,
  rippleColor = "#ffffff",
  intensity = 0.28,
  duration = 600,
  style,
}: RippleButtonProps) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const d = useSharedValue(0);
  const p = useSharedValue(1);

  const onStart = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    ref.current?.measureInWindow((ox, oy, w, h) => {
      x.value = pageX - ox;
      y.value = pageY - oy;
      d.value = Math.hypot(w, h) * 2;
      p.value = 0;
      p.value = withTiming(1, { duration, easing: Easing.out(Easing.cubic) });
    });
  };

  const anim = useAnimatedStyle(() => ({
    width: d.value,
    height: d.value,
    borderRadius: d.value / 2,
    left: x.value - d.value / 2,
    top: y.value - d.value / 2,
    opacity: intensity * (1 - p.value * p.value),
    transform: [{ scale: 0.05 + p.value * 0.95 }],
  }));

  return (
    <View ref={ref} style={[style, { overflow: "hidden" }]} onTouchStart={onStart}>
      <Pressable onPress={onPress}>{children}</Pressable>
      <Animated.View pointerEvents="none" style={[{ position: "absolute", backgroundColor: rippleColor }, anim]} />
    </View>
  );
}
