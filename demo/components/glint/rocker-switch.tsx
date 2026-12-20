import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * RockerSwitch — a chunky physical rocker. Press it and it dips toward your
 * finger, then clacks over with a short rebound, the lit half sinks, the other
 * half catches the light and the shadow slides across. No haptics needed.
 *
 * Dependencies: react-native-reanimated
 */

export type RockerSwitchProps = {
  /** Controlled value. */
  value?: boolean;
  defaultValue?: boolean;
  onChange?: (value: boolean) => void;
  /** Colour of the face when on. */
  onColor?: string;
  /** Colour of the face when off. */
  offColor?: string;
  housingColor?: string;
  /** Width in px; the switch is 1.5x as tall. */
  size?: number;
  disabled?: boolean;
  /** Print the I / O marks. */
  showLabels?: boolean;
  style?: StyleProp<ViewStyle>;
};

const SNAP = { damping: 19, stiffness: 520, mass: 0.6 } as const;
const MAX_TILT = 16; // degrees
const PRESS_TILT = 5;

export function RockerSwitch({
  value,
  defaultValue = false,
  onChange,
  onColor = "#22c55e",
  offColor = "#3f3f46",
  housingColor = "#18181b",
  size = 88,
  disabled = false,
  showLabels = true,
  style,
}: RockerSwitchProps) {
  const [inner, setInner] = useState(defaultValue);
  const on = value ?? inner;
  const t = useSharedValue(on ? 1 : -1);
  const press = useSharedValue(0);
  const flash = useSharedValue(0);
  const touching = useRef(false);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    t.value = withSpring(on ? 1 : -1, SNAP);
    flash.value = withSequence(withTiming(1, { duration: 40 }), withTiming(0, { duration: 220 }));
  }, [on, t, flash]);

  const toggle = useCallback(() => {
    const next = !on;
    if (value === undefined) setInner(next);
    onChange?.(next);
  }, [on, value, onChange]);

  const onStart = () => {
    if (disabled) return;
    touching.current = true;
    press.value = withSpring(1, { damping: 22, stiffness: 600, overshootClamping: true });
  };
  const onEnd = () => {
    if (!touching.current) return;
    touching.current = false;
    press.value = withSpring(0, { damping: 22, stiffness: 600, overshootClamping: true });
    toggle();
  };
  const onCancel = () => {
    touching.current = false;
    press.value = withSpring(0, { damping: 22, stiffness: 600, overshootClamping: true });
  };

  const w = size;
  const h = Math.round(size * 1.5);
  const pad = Math.round(size * 0.09);
  const faceW = w - pad * 2;
  const faceH = h - pad * 2;
  const labelSize = Math.round(size * 0.24);

  const face = useAnimatedStyle(() => {
    const deg = t.value * MAX_TILT - t.value * press.value * PRESS_TILT;
    return {
      backgroundColor: interpolateColor(t.value, [-1, 1], [offColor, onColor]),
      transform: [{ perspective: 420 }, { rotateX: `${deg}deg` }, { scale: 1 - press.value * 0.02 }],
    };
  }, [offColor, onColor]);

  // Half sunk into the housing is darker, the half sticking out catches light.
  const topDark = useAnimatedStyle(() => ({ opacity: Math.min(Math.max(t.value, 0), 1) * 0.38 }));
  const topLight = useAnimatedStyle(() => ({ opacity: Math.min(Math.max(-t.value, 0), 1) * 0.2 }));
  const botDark = useAnimatedStyle(() => ({ opacity: Math.min(Math.max(-t.value, 0), 1) * 0.38 }));
  const botLight = useAnimatedStyle(() => ({ opacity: Math.min(Math.max(t.value, 0), 1) * 0.2 }));
  const ridge = useAnimatedStyle(() => ({ opacity: 0.25 + flash.value * 0.6 }));
  const shadow = useAnimatedStyle(() => ({
    opacity: 0.45 + Math.abs(t.value) * 0.15,
    transform: [{ translateY: t.value * faceH * 0.07 }, { scaleY: 0.9 + Math.abs(t.value) * 0.1 }],
  }), [faceH]);
  const markOn = useAnimatedStyle(() => ({ opacity: 0.35 + Math.min(Math.max(t.value, 0), 1) * 0.65 }));
  const markOff = useAnimatedStyle(() => ({ opacity: 0.35 + Math.min(Math.max(-t.value, 0), 1) * 0.4 }));

  return (
    <View
      style={[
        styles.housing,
        { width: w, height: h, borderRadius: Math.round(size * 0.2), padding: pad, backgroundColor: housingColor, opacity: disabled ? 0.5 : 1 },
        style,
      ]}
      onTouchStart={onStart}
      onTouchEnd={onEnd}
      onTouchCancel={onCancel}
      accessible
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled }}
      onAccessibilityTap={disabled ? undefined : toggle}
    >
      {/* Shadow cast onto the recess, slides with the tilt. */}
      <Animated.View
        pointerEvents="none"
        style={[styles.shadow, { left: pad * 1.3, right: pad * 1.3, top: pad + faceH * 0.2, height: faceH * 0.6, borderRadius: size * 0.15 }, shadow]}
      />
      <Animated.View
        pointerEvents="none"
        style={[styles.face, { width: faceW, height: faceH, borderRadius: Math.round(size * 0.14) }, face]}
      >
        <Animated.View style={[styles.half, styles.top, styles.black, topDark]} />
        <Animated.View style={[styles.half, styles.top, styles.white, topLight]} />
        <Animated.View style={[styles.half, styles.bottom, styles.black, botDark]} />
        <Animated.View style={[styles.half, styles.bottom, styles.white, botLight]} />
        <Animated.View style={[styles.ridge, ridge]} />
        {showLabels ? (
          <>
            <Animated.Text style={[styles.mark, styles.markTop, { fontSize: labelSize }, markOn]}>I</Animated.Text>
            <Animated.Text style={[styles.mark, styles.markBottom, { fontSize: labelSize }, markOff]}>O</Animated.Text>
          </>
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  housing: {
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    shadowColor: "#000",
    shadowOpacity: 0.5,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  shadow: { position: "absolute", backgroundColor: "#000" },
  face: { overflow: "hidden", alignItems: "center", justifyContent: "center" },
  half: { position: "absolute", left: 0, right: 0, height: "50%" },
  top: { top: 0 },
  bottom: { bottom: 0 },
  black: { backgroundColor: "#000" },
  white: { backgroundColor: "#fff" },
  ridge: { position: "absolute", left: 0, right: 0, top: "50%", height: 2, marginTop: -1, backgroundColor: "#fff" },
  mark: { position: "absolute", alignSelf: "center", color: "#fff", fontWeight: "800" },
  markTop: { top: "17%" },
  markBottom: { bottom: "17%" },
});
