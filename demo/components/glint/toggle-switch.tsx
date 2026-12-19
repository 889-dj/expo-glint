import { useEffect, useState } from "react";
import { Pressable, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * ToggleSwitch — a springy on/off switch. The knob stretches while you press it
 * and the track blends between the two colors.
 *
 * Works controlled (`value`) or uncontrolled (`defaultValue`).
 *
 * Dependencies: react-native-reanimated
 */

export type ToggleSwitchProps = {
  value?: boolean;
  defaultValue?: boolean;
  onValueChange?: (value: boolean) => void;
  width?: number;
  height?: number;
  onColor?: string;
  offColor?: string;
  knobColor?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function ToggleSwitch({
  value,
  defaultValue = false,
  onValueChange,
  width = 64,
  height = 36,
  onColor = "#4ade80",
  offColor = "#3f3f46",
  knobColor = "#fafafa",
  disabled = false,
  style,
}: ToggleSwitchProps) {
  const [inner, setInner] = useState(defaultValue);
  const on = value ?? inner;
  const pad = 4;
  const knob = height - pad * 2;
  const travel = width - knob - pad * 2;

  const progress = useSharedValue(on ? 1 : 0);
  const pressed = useSharedValue(0);

  useEffect(() => {
    progress.value = withSpring(on ? 1 : 0, { damping: 14, stiffness: 190, mass: 0.7 });
  }, [on, progress]);

  const track = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [offColor, onColor]),
  }));
  const knobStyle = useAnimatedStyle(() => {
    // The knob grows toward the side it is travelling to, so it never leaves the track.
    const stretch = pressed.value * knob * 0.28;
    return {
      width: knob + stretch,
      transform: [{ translateX: progress.value * (travel - stretch) }],
    };
  });

  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled }}
      onPressIn={() => (pressed.value = withTiming(1, { duration: 120 }))}
      onPressOut={() => (pressed.value = withTiming(0, { duration: 180 }))}
      onPress={() => {
        const next = !on;
        if (value === undefined) setInner(next);
        onValueChange?.(next);
      }}
      style={[{ opacity: disabled ? 0.5 : 1 }, style]}
    >
      <Animated.View style={[{ width, height, borderRadius: height / 2, padding: pad, justifyContent: "center" }, track]}>
        <Animated.View style={[{ height: knob, borderRadius: knob / 2, backgroundColor: knobColor }, knobStyle]} />
      </Animated.View>
    </Pressable>
  );
}
