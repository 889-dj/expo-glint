import { useRef, type ComponentRef, type ReactNode } from "react";
import { Pressable, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

/**
 * MagneticButton — the button leans toward your finger while you hold it and
 * eases back when you let go. Wrap anything.
 *
 * Dependencies: react-native-reanimated
 */

export type MagneticButtonProps = {
  children: ReactNode;
  onPress?: () => void;
  /** How far it follows the finger, 0–1 of the offset from center. */
  strength?: number;
  /** Max travel in px. */
  maxShift?: number;
  /** Scale while held. */
  pressScale?: number;
  style?: StyleProp<ViewStyle>;
};

export function MagneticButton({
  children,
  onPress,
  strength = 0.35,
  maxShift = 16,
  pressScale = 1.04,
  style,
}: MagneticButtonProps) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const origin = useRef({ cx: 0, cy: 0 });
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const s = useSharedValue(1);

  const follow = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    const clamp = (v: number) => Math.max(-maxShift, Math.min(maxShift, v));
    x.value = withTiming(clamp((pageX - origin.current.cx) * strength), { duration: 90 });
    y.value = withTiming(clamp((pageY - origin.current.cy) * strength), { duration: 90 });
  };

  const onStart = (e: GestureResponderEvent) => {
    ref.current?.measureInWindow((ox, oy, w, h) => {
      origin.current = { cx: ox + w / 2, cy: oy + h / 2 };
    });
    s.value = withTiming(pressScale, { duration: 160 });
    follow(e);
  };

  const release = () => {
    x.value = withTiming(0, { duration: 320, easing: Easing.out(Easing.cubic) });
    y.value = withTiming(0, { duration: 320, easing: Easing.out(Easing.cubic) });
    s.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) });
  };

  const anim = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: s.value }],
  }));

  return (
    <View
      ref={ref}
      style={style}
      onTouchStart={onStart}
      onTouchMove={follow}
      onTouchEnd={release}
      onTouchCancel={release}
    >
      <Animated.View style={anim}>
        <Pressable onPress={onPress}>{children}</Pressable>
      </Animated.View>
    </View>
  );
}
