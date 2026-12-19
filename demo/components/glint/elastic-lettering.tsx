import { useCallback, useMemo, useRef } from "react";
import { StyleSheet, View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

/**
 * ElasticLettering — a headline made of rubber bands.
 *  - Press a letter and drag: it stretches its neighbours along, tinting them
 *    with a tension color, then they spring back with an overshoot.
 *  - Tap a letter to send a ripple down the line.
 *
 * UI-thread animation only; the letters never re-render while you play.
 *
 * Dependencies: react-native-reanimated
 */

export type ElasticLetteringProps = {
  text: string;
  fontSize?: number;
  fontWeight?: "400" | "500" | "600" | "700" | "800" | "900";
  letterSpacing?: number;
  color?: string;
  /** Letters blend toward this color while they are stretched. */
  tensionColor?: string;
  /** 0..1 — how bouncy the snap-back is. */
  bounce?: number;
  /** How many letters away the pull is still felt. */
  reach?: number;
  /** 0..1 — how much letters squash and stretch while pulled. */
  squash?: number;
  /** Tapping a letter sends a ripple along the line. */
  pluckOnClick?: boolean;
  /** Ripple height in px. */
  pluckStrength?: number;
  style?: StyleProp<ViewStyle>;
};

export function ElasticLettering({
  text,
  fontSize = 56,
  fontWeight = "800",
  letterSpacing = 0,
  color = "#fafafa",
  tensionColor = "#fb7185",
  bounce = 0.8,
  reach = 2.6,
  squash = 0.6,
  pluckOnClick = true,
  pluckStrength = 18,
  style,
}: ElasticLetteringProps) {
  const dx = useSharedValue(0);
  const dy = useSharedValue(0);
  const grab = useSharedValue(-100);
  const ripple = useSharedValue(1);
  const rippleAt = useSharedValue(0);
  const start = useRef({ x: 0, y: 0, moved: 0, index: -1 });

  const words = useMemo(() => {
    let i = 0;
    return text
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => Array.from(w).map((ch) => ({ ch, i: i++ })));
  }, [text]);
  const count = words.reduce((n, w) => n + w.length, 0);

  const begin = (e: GestureResponderEvent) => {
    start.current.x = e.nativeEvent.pageX;
    start.current.y = e.nativeEvent.pageY;
    start.current.moved = 0;
    dx.value = 0;
    dy.value = 0;
  };
  const pick = useCallback(
    (i: number) => {
      start.current.index = i;
      grab.value = i;
    },
    [grab],
  );
  const move = (e: GestureResponderEvent) => {
    const x = e.nativeEvent.pageX - start.current.x;
    const y = e.nativeEvent.pageY - start.current.y;
    start.current.moved = Math.max(start.current.moved, Math.abs(x) + Math.abs(y));
    const lim = fontSize * 3;
    dx.value = Math.max(-lim, Math.min(lim, x));
    dy.value = Math.max(-lim, Math.min(lim, y));
  };
  const end = () => {
    const damping = 20 - 16 * Math.max(0, Math.min(1, bounce));
    dx.value = withSpring(0, { damping, stiffness: 170, mass: 0.9 });
    dy.value = withSpring(0, { damping, stiffness: 170, mass: 0.9 });
    if (pluckOnClick && start.current.moved < 8 && start.current.index >= 0) {
      rippleAt.value = start.current.index;
      ripple.value = 0;
      ripple.value = withTiming(1, { duration: 700 + count * 55, easing: Easing.linear });
    }
  };

  return (
    <View
      accessibilityRole="header"
      accessibilityLabel={text}
      style={[styles.row, { columnGap: fontSize * 0.28, rowGap: fontSize * 0.05 }, style]}
      onTouchStart={begin}
      onTouchMove={move}
      onTouchEnd={end}
      onTouchCancel={end}
    >
      {words.map((w, wi) => (
        <View key={wi} style={styles.word}>
          {w.map((l) => (
            <Letter
              key={l.i}
              i={l.i}
              ch={l.ch}
              count={count}
              dx={dx}
              dy={dy}
              grab={grab}
              ripple={ripple}
              rippleAt={rippleAt}
              onPick={pick}
              fontSize={fontSize}
              fontWeight={fontWeight}
              letterSpacing={letterSpacing}
              color={color}
              tensionColor={tensionColor}
              reach={reach}
              squash={squash}
              pluckStrength={pluckStrength}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

type LetterProps = {
  i: number;
  ch: string;
  count: number;
  dx: SharedValue<number>;
  dy: SharedValue<number>;
  grab: SharedValue<number>;
  ripple: SharedValue<number>;
  rippleAt: SharedValue<number>;
  onPick: (i: number) => void;
  fontSize: number;
  fontWeight: ElasticLetteringProps["fontWeight"];
  letterSpacing: number;
  color: string;
  tensionColor: string;
  reach: number;
  squash: number;
  pluckStrength: number;
};

function Letter({
  i,
  ch,
  count,
  dx,
  dy,
  grab,
  ripple,
  rippleAt,
  onPick,
  fontSize,
  fontWeight,
  letterSpacing,
  color,
  tensionColor,
  reach,
  squash,
  pluckStrength,
}: LetterProps) {
  const anim = useAnimatedStyle(() => {
    const w = Math.exp(-Math.abs(i - grab.value) / reach);
    const pull = Math.min(1, (Math.abs(dx.value) + Math.abs(dy.value)) / (fontSize * 2)) * w;
    // The wave front moves one letter per step and is 5 letters wide.
    const phase = ripple.value * (count + 8) - Math.abs(i - rippleAt.value);
    const env = phase > 0 && phase < 5 ? Math.sin((phase / 5) * Math.PI) : 0;
    const sy = 1 + pull * squash * 0.6;
    return {
      color: interpolateColor(Math.min(1, pull * 1.4), [0, 1], [color, tensionColor]),
      transform: [
        { translateX: dx.value * w },
        { translateY: dy.value * w - env * pluckStrength },
        { rotate: `${(dx.value * w * 0.06).toFixed(2)}deg` },
        { scaleY: sy },
        { scaleX: 1 / Math.sqrt(sy) },
      ],
    };
  });

  return (
    <View onTouchStart={() => onPick(i)}>
      <Animated.Text
        selectable={false}
        style={[{ fontSize, fontWeight, letterSpacing, lineHeight: fontSize * 1.15 }, anim]}
      >
        {ch}
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center" },
  word: { flexDirection: "row" },
});
