import { useEffect, useRef, useState } from "react";
import {
  Dimensions,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * SlideConfirm — drag the knob all the way across to confirm. Stop short and
 * it eases back. The label fades as you slide.
 *
 * Dependencies: react-native-reanimated, expo-haptics
 */

export type SlideConfirmProps = {
  label?: string;
  doneLabel?: string;
  onConfirm?: () => void;
  knobSize?: number;
  style?: StyleProp<ViewStyle>;
  /** Set to false to turn haptic feedback off. */
  haptics?: boolean;
};

export function SlideConfirm({
  label = "Slide to confirm",
  doneLabel = "Confirmed",
  onConfirm,
  knobSize = 54,
  style,
  haptics = true,
}: SlideConfirmProps) {
  const [width, setWidth] = useState(() => Dimensions.get("window").width - 48);
  const buzz = useHaptics(haptics);
  const [done, setDone] = useState(false);
  const armed = useRef(false); // past the point where letting go confirms
  const x = useSharedValue(0);
  const startX = useRef(0);
  const max = Math.max(width - knobSize - 8, 1);
  const reset = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (reset.current) clearTimeout(reset.current);
    },
    [],
  );

  const onStart = (e: GestureResponderEvent) => {
    if (done) return;
    startX.current = e.nativeEvent.pageX - x.value;
    armed.current = false;
  };
  const onMove = (e: GestureResponderEvent) => {
    if (done) return;
    x.value = Math.min(Math.max(e.nativeEvent.pageX - startX.current, 0), max);
    if (!armed.current && x.value >= max * 0.9) {
      armed.current = true;
      buzz("tick");
    } else if (armed.current && x.value < max * 0.85) {
      armed.current = false;
    }
  };
  const onEnd = () => {
    if (done) return;
    if (x.value >= max * 0.9) {
      x.value = withTiming(max, { duration: 120 });
      setDone(true);
      buzz("success");
      onConfirm?.();
      reset.current = setTimeout(() => {
        setDone(false);
        x.value = withTiming(0, { duration: 350, easing: Easing.out(Easing.cubic) });
      }, 1400);
    } else {
      x.value = withTiming(0, { duration: 300, easing: Easing.out(Easing.cubic) });
    }
  };

  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const fill = useAnimatedStyle(() => ({ width: x.value + knobSize + 4 }));
  const text = useAnimatedStyle(() => ({ opacity: Math.max(1 - (x.value / max) * 1.6, 0) }));

  return (
    <View
      style={[styles.track, { height: knobSize + 8 }, style]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      <Animated.View pointerEvents="none" style={[styles.fill, fill]} />
      <Animated.Text pointerEvents="none" style={[styles.label, text]}>
        {label}
      </Animated.Text>
      {done ? (
        <Text style={[styles.label, styles.doneLabel]} pointerEvents="none">
          {doneLabel}
        </Text>
      ) : null}
      <Animated.View
        style={[styles.knob, { width: knobSize, height: knobSize, borderRadius: knobSize / 2 }, knob]}
        onTouchStart={onStart}
        onTouchMove={onMove}
        onTouchEnd={onEnd}
        onTouchCancel={onEnd}
      >
        <Text style={styles.arrow}>{done ? "✓" : "→"}</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    minWidth: 240,
    borderRadius: 999,
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: "#18181b",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.22)",
  },
  fill: { position: "absolute", left: 0, top: 0, bottom: 0, backgroundColor: "rgba(255,255,255,0.14)", borderRadius: 999 },
  label: { position: "absolute", alignSelf: "center", color: "#a1a1aa", fontSize: 16, fontWeight: "600" },
  doneLabel: { color: "#fafafa" },
  knob: { position: "absolute", left: 4, alignItems: "center", justifyContent: "center", backgroundColor: "#fafafa" },
  arrow: { color: "#09090b", fontSize: 22, fontWeight: "700", marginTop: -2 },
});
