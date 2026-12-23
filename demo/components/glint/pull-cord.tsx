import { useEffect, useRef, useState } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  interpolateColor,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useHaptics } from "./use-haptics";

/**
 * PullCord — a pull-chain with a knob that hangs from the top of the screen.
 * Stretch it down and it clicks between light and dark; let go and it snaps
 * back and swings. The knob morphs between a sun and a moon.
 *
 * It only draws the cord. Read the mode from `onChange`, or pass a Reanimated
 * `progress` shared value (0 = light … 1 = dark) and use `interpolateColor`
 * to fade your own screen between the two themes.
 *
 * Dependencies: react-native-reanimated, expo-haptics
 */

export type CordMode = "light" | "dark";

export type PullCordProps = {
  /** Controlled mode. */
  mode?: CordMode;
  defaultMode?: CordMode;
  onChange?: (mode: CordMode) => void;
  /** Driven 0 (light) … 1 (dark), animated. Use it to fade your own colours. */
  progress?: SharedValue<number>;
  /** Resting length of the string in px. */
  length?: number;
  /** How far (px) you have to pull before it clicks. */
  threshold?: number;
  /** The most the string can stretch, in px. */
  maxStretch?: number;
  style?: StyleProp<ViewStyle>;
  /** Set to false to turn haptic feedback off. */
  haptics?: boolean;
};

const KNOB = 30;
const HIT = 52;
const WIDTH = 84;
const MOUNT = 10;

export function PullCord({
  mode,
  defaultMode = "light",
  onChange,
  progress: progressProp,
  length = 110,
  threshold = 48,
  maxStretch = 120,
  style,
  haptics = true,
}: PullCordProps) {
  const buzz = useHaptics(haptics);
  const [internal, setInternal] = useState<CordMode>(defaultMode);
  const cur = mode ?? internal;
  const curRef = useRef(cur);
  curRef.current = cur;

  const own = useSharedValue(cur === "dark" ? 1 : 0);
  const progress = progressProp ?? own;
  const pull = useSharedValue(0); // raw finger pull, px
  const fx = useSharedValue(0); // finger sideways offset
  const swing = useSharedValue(0); // pendulum kick, deg
  const g = useRef({ x: 0, y: 0, fired: false, dir: 1 });

  useEffect(() => {
    progress.value = withTiming(cur === "dark" ? 1 : 0, { duration: 480, easing: Easing.inOut(Easing.cubic) });
  }, [cur, progress]);

  const toggle = () => {
    const next: CordMode = curRef.current === "dark" ? "light" : "dark";
    curRef.current = next;
    setInternal(next);
    onChange?.(next);
  };

  const down = (e: GestureResponderEvent) => {
    cancelAnimation(pull);
    cancelAnimation(fx);
    cancelAnimation(swing);
    pull.value = 0;
    fx.value = 0;
    swing.value = 0;
    g.current.x = e.nativeEvent.pageX;
    g.current.y = e.nativeEvent.pageY;
    g.current.fired = false;
  };
  const move = (e: GestureResponderEvent) => {
    const d = g.current;
    const raw = e.nativeEvent.pageY - d.y;
    pull.value = raw;
    const sx = e.nativeEvent.pageX - d.x;
    fx.value = Math.max(-46, Math.min(46, sx));
    if (!d.fired && raw >= threshold) {
      d.fired = true;
      buzz("medium"); // the switch clicks
      toggle();
    }
  };
  const up = () => {
    const d = g.current;
    pull.value = withSpring(0, { damping: 6, stiffness: 240, mass: 0.7 });
    fx.value = withSpring(0, { damping: 7, stiffness: 140 });
    d.dir = -d.dir;
    const kick = d.fired ? 12 * d.dir : 4 * d.dir;
    swing.value = withSequence(withTiming(kick, { duration: 0 }), withSpring(0, { damping: 3.2, stiffness: 55, mass: 0.8 }));
  };

  // Rubber-band: it resists the harder you pull.
  const stretch = useDerivedValue(() => {
    const r = pull.value;
    return r >= 0 ? maxStretch * (1 - Math.exp(-r / (maxStretch * 0.8))) : r * 0.4;
  });

  const box = useAnimatedStyle(() => {
    const L = length + stretch.value;
    const deg = (Math.atan2(fx.value, Math.max(20, L)) * 180) / Math.PI + swing.value;
    return { transform: [{ rotate: `${deg}deg` }] };
  });
  const stringStyle = useAnimatedStyle(() => ({
    height: Math.max(8, length + stretch.value),
    width: 2.6 - 1 * Math.min(1, Math.max(0, stretch.value) / maxStretch),
    backgroundColor: interpolateColor(progress.value, [0, 1], ["#71717a", "#a1a1aa"]),
  }));
  const knobStyle = useAnimatedStyle(() => {
    const bg = interpolateColor(progress.value, [0, 1], ["#18181b", "#27272a"]);
    return { backgroundColor: bg, borderColor: interpolateColor(progress.value, [0, 1], ["#3f3f46", "#52525b"]) };
  });
  const plateStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], ["#a1a1aa", "#52525b"]),
  }));
  const orb = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], ["#fbbf24", "#e2e8f0"]),
    transform: [{ scale: 1 + 0.12 * progress.value }],
  }));
  const bite = useAnimatedStyle(() => {
    const p = progress.value;
    return {
      backgroundColor: interpolateColor(p, [0, 1], ["#18181b", "#27272a"]),
      transform: [{ translateX: 5 * p }, { translateY: -4 * p }, { scale: p }],
    };
  });
  const rays = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
    transform: [{ rotate: `${progress.value * 90}deg` }, { scale: 1 - progress.value * 0.5 }],
  }));

  const height = MOUNT + length + maxStretch + HIT + 12;

  return (
    <View style={[{ width: WIDTH, height, zIndex: 50 }, style]}>
      <Animated.View style={[styles.plate, plateStyle]} />
      <Animated.View style={[styles.box, box]}>
        <Animated.View style={stringStyle} />
        <View
          style={styles.hit}
          onTouchStart={down}
          onTouchMove={move}
          onTouchEnd={up}
          onTouchCancel={up}
        >
          <Animated.View style={[styles.knob, knobStyle]}>
            <Animated.View style={[StyleSheet.absoluteFill, rays]}>
              {Array.from({ length: 8 }, (_, i) => (
                <View key={i} style={[StyleSheet.absoluteFill, { alignItems: "center", transform: [{ rotate: `${i * 45}deg` }] }]}>
                  <View style={styles.ray} />
                </View>
              ))}
            </Animated.View>
            <Animated.View style={[styles.orb, orb]} />
            <Animated.View style={[styles.bite, bite]} />
          </Animated.View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  plate: { position: "absolute", top: 0, alignSelf: "center", width: 30, height: MOUNT, borderBottomLeftRadius: 6, borderBottomRightRadius: 6 },
  box: { position: "absolute", top: MOUNT - 2, left: 0, right: 0, alignItems: "center", transformOrigin: "50% 0%" },
  hit: { width: HIT, height: HIT, alignItems: "center", justifyContent: "center", marginTop: -(HIT - KNOB) / 2 + 2 },
  knob: { width: KNOB, height: KNOB, borderRadius: KNOB / 2, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  ray: { marginTop: 2, width: 2, height: 4, borderRadius: 1, backgroundColor: "#fbbf24" },
  orb: { width: 13, height: 13, borderRadius: 7 },
  bite: { position: "absolute", width: 11, height: 11, borderRadius: 6 },
});
