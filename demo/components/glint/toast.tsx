import { useEffect, useRef } from "react";
import { Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

/**
 * Toast — a message that springs in from the edge, counts down with a thin
 * bar, and slips away. Place it inside a full-screen parent; it ignores touches.
 *
 * Dependencies: react-native-reanimated
 */

export type ToastProps = {
  visible: boolean;
  message: string;
  /** Called when the time is up. Set `visible` to false here. */
  onHide?: () => void;
  /** Milliseconds on screen. 0 keeps it until you hide it. */
  duration?: number;
  position?: "top" | "bottom";
  /** A short leading symbol, e.g. "✓". */
  icon?: string;
  accent?: string;
  backgroundColor?: string;
  textColor?: string;
  /** Extra space from the screen edge, e.g. a safe-area inset. */
  offset?: number;
  style?: StyleProp<ViewStyle>;
};

export function Toast({
  visible,
  message,
  onHide,
  duration = 2800,
  position = "bottom",
  icon = "✓",
  accent = "#4ade80",
  backgroundColor = "#18181b",
  textColor = "#fafafa",
  offset = 24,
  style,
}: ToastProps) {
  const shown = useSharedValue(0);
  const bar = useSharedValue(1);
  const hide = useRef(onHide);
  hide.current = onHide;
  const dir = position === "top" ? -1 : 1;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (visible) {
      shown.value = withSpring(1, { damping: 14, stiffness: 190, mass: 0.8 });
      bar.value = 1;
      if (duration > 0) {
        bar.value = withTiming(0, { duration, easing: Easing.linear });
        timer = setTimeout(() => hide.current?.(), duration);
      }
    } else {
      cancelAnimation(bar);
      shown.value = withTiming(0, { duration: 220, easing: Easing.in(Easing.cubic) });
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [visible, message, duration, shown, bar]);

  const wrap = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, shown.value)),
    transform: [{ translateY: (1 - shown.value) * 70 * dir }, { scale: 0.92 + 0.08 * Math.min(1, shown.value) }],
  }));
  const barStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: bar.value }] }));

  return (
    <View
      pointerEvents="none"
      style={[styles.host, position === "top" ? { top: offset } : { bottom: offset }, Platform.OS === "web" ? { zIndex: 50 } : null]}
    >
      <Animated.View style={[styles.toast, { backgroundColor }, wrap, style]}>
        <View style={[styles.icon, { backgroundColor: accent }]}>
          <Text style={styles.iconText}>{icon}</Text>
        </View>
        <Text style={[styles.message, { color: textColor }]} numberOfLines={2}>
          {message}
        </Text>
        {duration > 0 ? <Animated.View style={[styles.bar, { backgroundColor: accent }, barStyle]} /> : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 16,
    maxWidth: 360,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.12)",
  },
  icon: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  iconText: { color: "#09090b", fontSize: 13, fontWeight: "800" },
  message: { fontSize: 14.5, fontWeight: "600", flexShrink: 1 },
  bar: { position: "absolute", left: 0, right: 0, bottom: 0, height: 2, transformOrigin: "0% 50%" },
});
